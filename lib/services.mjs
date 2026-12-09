import { buildXlsxFromRows } from "./xlsx_writer.mjs";
import { intArrayLiteral, resolveScope, scopeLabel } from "./scope.mjs";
import {
  consumeQrScan,
  issueDynamicQrToken,
  releaseQrScan,
  revokeAttendanceQrTokens,
  validateQrToken,
} from "./security.mjs";

export async function logAudit(sql, actorUserId, actorRole, actionType, entityType, entityId, details = {}, ipAddress = "") {
  const detailsStr = JSON.stringify(details || {});
  await sql`
    INSERT INTO audit_logs (actor_user_id, actor_role, action_type, entity_type, entity_id, details_json, ip_address)
    VALUES (${actorUserId || null}, ${actorRole}, ${actionType}, ${entityType}, ${String(entityId || "")}, ${detailsStr}::jsonb, ${ipAddress || ""})
  `;
}

export async function verifySeniorRoomAccess(sql, user, sessionId, roomId) {
  if (user.role === "ADMIN") {
    const sp = await sql`SELECT senior_proctor_id FROM senior_room_assignments WHERE session_id = ${sessionId} AND room_id = ${roomId} AND is_active = TRUE LIMIT 1`;
    return sp.length > 0 ? sp[0].senior_proctor_id : null;
  }
  if (user.role !== "SENIOR") { const err = new Error("Unauthorized role"); err.statusCode = 403; throw err; }
  const scope = await resolveScope(sql, user, sessionId);
  if (scope.kind === "UNLINKED") {
    const err = new Error("Senior Proctor profile not linked");
    err.statusCode = 403;
    throw err;
  }
  const allowed = scope.canManageAll || (scope.manageRoomIds || []).includes(Number(roomId));
  if (!allowed) { const err = new Error("Access denied for this room"); err.statusCode = 403; throw err; }
  return scope.seniorProctorId;
}

export async function startRoomAttendance(sql, env, user, sessionId, roomId, rotationSeconds = 45, ipAddress = "") {
  let seniorProctorId = await verifySeniorRoomAccess(sql, user, sessionId, roomId);
  const roomRows = await sql`SELECT id, building_id, room_number FROM rooms WHERE id = ${roomId} LIMIT 1`;
  if (roomRows.length === 0) throw new Error("Room not found");
  if (!seniorProctorId) {
    // Prefer the senior assigned to this room, then the head of the building.
    // Never fall back to an arbitrary senior: that recorded the wrong person on
    // the attendance session.
    const assigned = await sql`SELECT senior_proctor_id FROM senior_room_assignments WHERE session_id = ${sessionId} AND room_id = ${roomId} AND is_active = TRUE LIMIT 1`;
    seniorProctorId = assigned.length > 0 ? assigned[0].senior_proctor_id : null;
  }
  if (!seniorProctorId) {
    const head = await sql`SELECT head_senior_proctor_id FROM buildings WHERE id = ${roomRows[0].building_id} LIMIT 1`;
    seniorProctorId = head.length > 0 ? head[0].head_senior_proctor_id : null;
  }
  if (!seniorProctorId) {
    const err = new Error("No senior is assigned to this room yet. Assign a senior or a building head before starting attendance.");
    err.statusCode = 400;
    throw err;
  }
  const existing = await sql`SELECT * FROM attendance_sessions WHERE session_id = ${sessionId} AND room_id = ${roomId} LIMIT 1`;
  let attSessionId;
  if (existing.length > 0) {
    if (existing[0].status === "CLOSED") throw new Error("Attendance session is already CLOSED.");
    attSessionId = existing[0].id;
    await revokeAttendanceQrTokens(sql, attSessionId);
  } else {
    const ins = await sql`
      INSERT INTO attendance_sessions (session_id, building_id, room_id, senior_proctor_id, status, qr_rotation_seconds, opened_by_user_id)
      VALUES (${sessionId}, ${roomRows[0].building_id}, ${roomId}, ${seniorProctorId}, 'OPEN', ${rotationSeconds}, ${user.id}) RETURNING id
    `;
    attSessionId = ins[0].id;
    await logAudit(sql, user.id, user.role, "START_ATTENDANCE", "ATTENDANCE_SESSION", attSessionId, { session_id: sessionId, room_id: roomId }, ipAddress);
  }
  const qr = await issueDynamicQrToken(sql, env, attSessionId, user.id, rotationSeconds);
  return { attendance_session_id: attSessionId, status: "OPEN", qr };
}

export async function refreshRoomQr(sql, env, user, attendanceSessionId) {
  const rows = await sql`SELECT * FROM attendance_sessions WHERE id = ${attendanceSessionId} LIMIT 1`;
  if (rows.length === 0) throw new Error("Attendance session not found");
  const att = rows[0];
  await verifySeniorRoomAccess(sql, user, att.session_id, att.room_id);
  if (att.status !== "OPEN") throw new Error("Attendance session is CLOSED");
  await revokeAttendanceQrTokens(sql, attendanceSessionId);
  return await issueDynamicQrToken(sql, env, attendanceSessionId, user.id, att.qr_rotation_seconds);
}

export async function getProctorCheckinContext(sql, env, token) {
  const check = await validateQrToken(sql, env, token, false);
  if (!check.valid) return { valid: false, error_code: check.errorCode };
  const { session_id, room_id, attendance_session_id } = check.info;
  const metaRows = await sql`
    SELECT es.id AS session_id, es.session_code, es.session_name, es.exam_date::text AS exam_date, es.est_type,
           ex.name AS examination_name, b.id AS building_id, b.name AS building_name,
           r.id AS room_id, r.room_number, r.floor_label, sp.full_name AS senior_name
    FROM attendance_sessions a
    JOIN examination_sessions es ON es.id = a.session_id
    JOIN examinations ex ON ex.id = es.examination_id
    JOIN buildings b ON b.id = a.building_id
    JOIN rooms r ON r.id = a.room_id
    LEFT JOIN senior_proctors sp ON sp.id = a.senior_proctor_id
    WHERE a.id = ${attendance_session_id} LIMIT 1
  `;
  const proctors = await sql`
    SELECT pa.id AS assignment_id, p.id AS proctor_id, p.full_name, p.employee_id,
           p.mobile_normalized, pa.role_in_room,
           ar.status AS attendance_status, ar.request_timestamp, ar.approval_timestamp, ar.rejection_reason
    FROM proctor_assignments pa
    JOIN proctors p ON p.id = pa.proctor_id
    LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
    WHERE pa.session_id = ${session_id} AND pa.room_id = ${room_id} AND pa.status = 'ACTIVE'
    ORDER BY p.full_name ASC
  `;
  return { valid: true, attendance_session_id, context: metaRows[0], assigned_proctors: proctors };
}

export async function submitProctorCheckinRequest(sql, env, token, proctorId, idempotencyKey = null, ipAddress = "", userAgent = "") {
  if (idempotencyKey) {
    const existingIdem = await sql`SELECT * FROM attendance_records WHERE idempotency_key = ${idempotencyKey} LIMIT 1`;
    if (existingIdem.length > 0) return { ok: true, idempotent: true, record: existingIdem[0] };
  }

  const check = await validateQrToken(sql, env, token, false);
  if (!check.valid) {
    const err = new Error(`QR_VALIDATION_FAILED:${check.errorCode}`);
    err.statusCode = 400;
    err.code = check.errorCode;
    throw err;
  }
  const { session_id, room_id, attendance_session_id, jti } = check.info;

  const assignRows = await sql`
    SELECT id, building_id, room_id
    FROM proctor_assignments
    WHERE session_id = ${session_id} AND proctor_id = ${proctorId} AND status = 'ACTIVE'
    LIMIT 1
  `;
  if (assignRows.length === 0 || assignRows[0].room_id !== room_id) {
    const err = new Error("You are not currently assigned to this room. Please contact the administration.");
    err.statusCode = 403;
    throw err;
  }

  const existingRec = await sql`
    SELECT * FROM attendance_records
    WHERE session_id = ${session_id} AND proctor_id = ${proctorId}
    LIMIT 1
  `;
  if (existingRec.length > 0) {
    const rec = existingRec[0];
    if (rec.status === "PRESENT_APPROVED" || rec.status === "MANUALLY_ADDED_APPROVED") {
      const err = new Error("DUPLICATE_ATTENDANCE: Already approved.");
      err.statusCode = 409;
      throw err;
    }
    if (rec.status === "PENDING_APPROVAL") return { ok: true, already_pending: true, record: rec };
    if (rec.status === "REJECTED") {
      const err = new Error("REQUEST_PREVIOUSLY_REJECTED");
      err.statusCode = 409;
      throw err;
    }
  }

  // Replay protection is per (QR token, proctor): the same rotating room token
  // may be scanned by many proctors, but the same proctor cannot submit twice.
  const consumed = await consumeQrScan(sql, jti, proctorId);
  if (!consumed) {
    const err = new Error("QR_TOKEN_REPLAY_DETECTED");
    err.statusCode = 409;
    err.code = "QR_TOKEN_REPLAY_DETECTED";
    throw err;
  }

  try {
    const ins = await sql`
      INSERT INTO attendance_records (
        attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id,
        status, approval_method, qr_jti_used, request_timestamp, request_ip, request_user_agent, idempotency_key
      ) VALUES (
        ${attendance_session_id}, ${session_id}, ${assignRows[0].building_id}, ${room_id}, ${proctorId}, ${assignRows[0].id},
        'PENDING_APPROVAL', 'QR_SELF_CHECKIN', ${jti}, NOW(), ${ipAddress}, ${String(userAgent || "").slice(0, 250)}, ${idempotencyKey}
      ) RETURNING *
    `;
    await logAudit(
      sql,
      null,
      "PROCTOR",
      "PROCTOR_CHECKIN_REQUESTED",
      "ATTENDANCE_RECORD",
      ins[0].id,
      { proctor_id: proctorId, session_id, room_id, jti },
      ipAddress,
    );
    return { ok: true, record: ins[0] };
  } catch (err) {
    await releaseQrScan(sql, jti, proctorId);
    if (err.code === "23505") {
      const again = await sql`
        SELECT * FROM attendance_records
        WHERE session_id = ${session_id} AND proctor_id = ${proctorId}
        LIMIT 1
      `;
      if (again.length > 0) {
        if (again[0].status === "PENDING_APPROVAL") {
          return { ok: true, already_pending: true, record: again[0] };
        }
        const conflict = new Error("DUPLICATE_ATTENDANCE: Already recorded.");
        conflict.statusCode = 409;
        throw conflict;
      }
    }
    throw err;
  }
}

export async function reviewAttendanceRequest(sql, user, recordId, decision, reason = "", notes = "", ipAddress = "") {
  if (!["APPROVE", "REJECT"].includes(decision)) throw new Error("Decision must be APPROVE or REJECT");
  const rows = await sql`SELECT * FROM attendance_records WHERE id = ${recordId} LIMIT 1`;
  if (rows.length === 0) throw new Error("Attendance record not found");
  const rec = rows[0];
  const seniorProctorId = await verifySeniorRoomAccess(sql, user, rec.session_id, rec.room_id);
  const attRows = await sql`SELECT status FROM attendance_sessions WHERE id = ${rec.attendance_session_id} LIMIT 1`;
  const isClosed = attRows.length > 0 && attRows[0].status === "CLOSED";
  if ((isClosed || rec.is_locked) && user.role !== "ADMIN") {
    const err = new Error("Attendance session is CLOSED and locked."); err.statusCode = 403; throw err;
  }
  const newStatus = decision === "APPROVE" ? "PRESENT_APPROVED" : "REJECTED";
  const upd = await sql`
    UPDATE attendance_records
    SET status = ${newStatus}, approved_by_user_id = ${user.id}, approving_senior_id = ${seniorProctorId},
        approval_timestamp = NOW(), rejection_reason = ${decision === "REJECT" ? (reason.trim() || null) : null},
        senior_notes = COALESCE(${notes.trim() || null}, senior_notes), updated_at = NOW()
    WHERE id = ${recordId} RETURNING *
  `;
  await logAudit(sql, user.id, user.role, `ATTENDANCE_${decision}D`, "ATTENDANCE_RECORD", recordId, { previous_status: rec.status, new_status: newStatus, reason, notes, post_close_override: isClosed }, ipAddress);
  return upd[0];
}

export async function recordManualAttendance(sql, user, sessionId, roomId, proctorId, reason, notes = "", ipAddress = "") {
  if (!reason || reason.trim().length < 3) throw new Error("Mandatory reason is required for manual attendance entry.");
  const seniorProctorId = await verifySeniorRoomAccess(sql, user, sessionId, roomId);
  const attRows = await sql`SELECT * FROM attendance_sessions WHERE session_id = ${sessionId} AND room_id = ${roomId} LIMIT 1`;
  if (attRows.length === 0) throw new Error("Attendance session must be started first.");
  if (attRows[0].status === "CLOSED" && user.role !== "ADMIN") { const err = new Error("Session is CLOSED."); err.statusCode = 403; throw err; }
  const assignRows = await sql`SELECT id, building_id FROM proctor_assignments WHERE session_id = ${sessionId} AND room_id = ${roomId} AND proctor_id = ${proctorId} AND status = 'ACTIVE' LIMIT 1`;
  if (assignRows.length === 0) { const err = new Error("Proctor not assigned to this room."); err.statusCode = 403; throw err; }

  const existing = await sql`SELECT id FROM attendance_records WHERE session_id = ${sessionId} AND proctor_id = ${proctorId} LIMIT 1`;
  let rec;
  if (existing.length > 0) {
    const upd = await sql`
      UPDATE attendance_records
      SET status = 'MANUALLY_ADDED_APPROVED', approval_method = 'MANUAL_SENIOR_ENTRY',
          approved_by_user_id = ${user.id}, approving_senior_id = ${seniorProctorId}, approval_timestamp = NOW(),
          manual_entry_reason = ${reason.trim()}, senior_notes = COALESCE(${notes.trim() || null}, senior_notes), updated_at = NOW()
      WHERE id = ${existing[0].id} RETURNING *
    `;
    rec = upd[0];
  } else {
    const ins = await sql`
      INSERT INTO attendance_records (
        attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id,
        status, approval_method, request_timestamp, approved_by_user_id, approving_senior_id,
        approval_timestamp, manual_entry_reason, senior_notes
      ) VALUES (
        ${attRows[0].id}, ${sessionId}, ${assignRows[0].building_id}, ${roomId}, ${proctorId}, ${assignRows[0].id},
        'MANUALLY_ADDED_APPROVED', 'MANUAL_SENIOR_ENTRY', NOW(), ${user.id}, ${seniorProctorId},
        NOW(), ${reason.trim()}, ${notes.trim() || null}
      ) RETURNING *
    `;
    rec = ins[0];
  }
  await logAudit(sql, user.id, user.role, "MANUAL_ATTENDANCE_RECORDED", "ATTENDANCE_RECORD", rec.id, { proctor_id: proctorId, reason: reason.trim() }, ipAddress);
  return rec;
}

export async function closeRoomAttendance(sql, user, attendanceSessionId, closingNotes = "", ipAddress = "") {
  const rows = await sql`SELECT * FROM attendance_sessions WHERE id = ${attendanceSessionId} LIMIT 1`;
  if (rows.length === 0) throw new Error("Attendance session not found");
  const att = rows[0];
  await verifySeniorRoomAccess(sql, user, att.session_id, att.room_id);
  if (att.status === "CLOSED") throw new Error("Already closed");

  await sql`UPDATE qr_tokens SET is_revoked = TRUE WHERE attendance_session_id = ${attendanceSessionId}`;
  const missingAssigns = await sql`
    SELECT pa.id AS assignment_id, pa.proctor_id, pa.building_id, pa.room_id
    FROM proctor_assignments pa
    LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
    WHERE pa.session_id = ${att.session_id} AND pa.room_id = ${att.room_id} AND pa.status = 'ACTIVE' AND ar.id IS NULL
  `;
  for (const ma of missingAssigns) {
    await sql`
      INSERT INTO attendance_records (attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id, status, approval_method, is_locked)
      VALUES (${attendanceSessionId}, ${att.session_id}, ${ma.building_id}, ${ma.room_id}, ${ma.proctor_id}, ${ma.assignment_id}, 'ABSENT', 'AUTO_ABSENT', TRUE)
      ON CONFLICT (session_id, proctor_id) DO NOTHING
    `;
  }
  await sql`UPDATE attendance_records SET is_locked = TRUE, updated_at = NOW() WHERE attendance_session_id = ${attendanceSessionId}`;
  await sql`UPDATE attendance_sessions SET status = 'CLOSED', closed_by_user_id = ${user.id}, closed_at = NOW(), closing_notes = ${closingNotes.trim() || null} WHERE id = ${attendanceSessionId}`;
  await logAudit(sql, user.id, user.role, "CLOSE_ATTENDANCE_SESSION", "ATTENDANCE_SESSION", attendanceSessionId, { auto_marked_absent: missingAssigns.length }, ipAddress);
  return await getRoomDashboardState(sql, att.session_id, att.room_id);
}

export async function getRoomDashboardState(sql, sessionId, roomId) {
  const metaRows = await sql`
    SELECT es.id AS session_id, es.session_code, es.session_name, es.exam_date::text AS exam_date, es.est_type,
           ex.id AS examination_id, ex.name AS examination_name, b.id AS building_id, b.name AS building_name, b.head_of_building_name,
           r.id AS room_id, r.room_number, r.floor_label, r.room_category
    FROM examination_sessions es JOIN examinations ex ON ex.id = es.examination_id
    JOIN rooms r ON r.id = ${roomId} JOIN buildings b ON b.id = r.building_id WHERE es.id = ${sessionId} LIMIT 1
  `;
  if (metaRows.length === 0) throw new Error("Session or Room not found");
  const seniorRows = await sql`SELECT sp.id, sp.full_name, sp.mobile_normalized FROM senior_room_assignments sra JOIN senior_proctors sp ON sp.id = sra.senior_proctor_id WHERE sra.session_id = ${sessionId} AND sra.room_id = ${roomId} AND sra.is_active = TRUE LIMIT 1`;
  const attRows = await sql`SELECT * FROM attendance_sessions WHERE session_id = ${sessionId} AND room_id = ${roomId} LIMIT 1`;
  // REPLACED rows stay in the room's record so an excused proctor is not erased
  // from the history. Only ACTIVE rows count as assigned and carry actions.
  const roster = await sql`
    SELECT pa.id AS assignment_id, pa.role_in_room, pa.affiliation_type, pa.created_at AS assigned_at,
           pa.status AS assignment_status, pa.change_reason, pa.ended_at::text AS ended_at,
           rp.full_name AS replaced_by_name,
           p.id AS proctor_id, p.employee_id, p.full_name, p.mobile_normalized, p.mobile_status,
           ar.id AS record_id, COALESCE(ar.status, 'NOT_REQUESTED') AS attendance_status,
           ar.approval_method, ar.request_timestamp, ar.approval_timestamp, ar.rejection_reason,
           ar.manual_entry_reason, ar.senior_notes, ar.is_locked,
           COALESCE(ar.departure_status, 'NOT_DEPARTED') AS departure_status,
           ar.departure_timestamp
    FROM proctor_assignments pa JOIN proctors p ON p.id = pa.proctor_id
    LEFT JOIN proctors rp ON rp.id = pa.replaced_by_proctor_id
    LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
    WHERE pa.session_id = ${sessionId} AND pa.room_id = ${roomId} AND pa.status IN ('ACTIVE', 'REPLACED')
    ORDER BY (pa.status = 'REPLACED') ASC, p.full_name ASC
  `;
  const active = roster.filter((r) => r.assignment_status === "ACTIVE");
  const stats = {
    total_assigned: active.length,
    approved: active.filter((r) => ["PRESENT_APPROVED", "MANUALLY_ADDED_APPROVED"].includes(r.attendance_status)).length,
    pending_approval: active.filter((r) => r.attendance_status === "PENDING_APPROVAL").length,
    rejected: active.filter((r) => r.attendance_status === "REJECTED").length,
    missing: active.filter((r) => ["NOT_REQUESTED", "ABSENT"].includes(r.attendance_status)).length,
    departed: active.filter((r) => r.departure_status === "DEPARTED").length,
    manually_added: active.filter((r) => r.attendance_status === "MANUALLY_ADDED_APPROVED").length,
    excused: roster.filter((r) => r.assignment_status === "REPLACED").length,
  };
  return { meta: metaRows[0], senior: seniorRows[0] || null, attendance_session: attRows[0] || null, stats, roster };
}

export async function getMyBoardState(sql, user, sessionId) {
  const scope = await resolveScope(sql, user, sessionId);
  const sessionRows = await sql`
    SELECT es.id, es.session_code, es.session_name, es.exam_date::text AS exam_date, es.est_type, es.status,
           ex.name AS examination_name, ex.round_label
    FROM examination_sessions es
    JOIN examinations ex ON ex.id = es.examination_id
    WHERE es.id = ${sessionId}
    LIMIT 1
  `;
  if (sessionRows.length === 0) {
    const err = new Error("Session not found");
    err.statusCode = 404;
    throw err;
  }

  const rows = scope.canManageAll
    ? await sql`
        SELECT r.id AS room_id, r.room_number, r.floor_label, r.room_category,
               b.id AS building_id, b.name AS building_name,
               sp.full_name AS senior_name,
               sp.mobile_normalized AS senior_mobile,
               COALESCE(sph.full_name, b.head_of_building_name) AS head_name,
               COALESCE(sph.mobile_normalized, b.head_of_building_mobile) AS head_mobile,
               a.id AS attendance_session_id, a.status AS attendance_status,
               q.token_text AS qr_token, q.expires_at::text AS qr_expires_at,
               COALESCE(st.assigned, 0)::int AS assigned,
               COALESCE(st.approved, 0)::int AS approved,
               COALESCE(st.absent, 0)::int AS absent,
               COALESCE(st.departed, 0)::int AS departed,
               COALESCE(st.pending, 0)::int AS pending,
               COALESCE(st.rejected, 0)::int AS rejected
        FROM rooms r
        JOIN buildings b ON b.id = r.building_id
        LEFT JOIN LATERAL (
          SELECT s2.senior_proctor_id FROM senior_room_assignments s2
          WHERE s2.session_id = ${sessionId} AND s2.room_id = r.id AND s2.is_active = TRUE
          LIMIT 1
        ) sa ON TRUE
        LEFT JOIN senior_proctors sp ON sp.id = sa.senior_proctor_id
        LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
        LEFT JOIN attendance_sessions a ON a.session_id = ${sessionId} AND a.room_id = r.id
        LEFT JOIN LATERAL (
          SELECT q1.token_text, q1.expires_at FROM qr_tokens q1
          WHERE q1.attendance_session_id = a.id AND q1.is_revoked = FALSE AND q1.expires_at > NOW()
          ORDER BY q1.issued_at DESC LIMIT 1
        ) q ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) FILTER (WHERE pa.status = 'ACTIVE') AS assigned,
                 COUNT(*) FILTER (WHERE ar.status IN ('PRESENT_APPROVED', 'MANUALLY_ADDED_APPROVED')) AS approved,
                 COUNT(*) FILTER (WHERE ar.status = 'ABSENT') AS absent,
                 COUNT(*) FILTER (WHERE ar.departure_status = 'DEPARTED') AS departed,
                 COUNT(*) FILTER (WHERE ar.status = 'PENDING_APPROVAL') AS pending,
                 COUNT(*) FILTER (WHERE ar.status = 'REJECTED') AS rejected
          FROM proctor_assignments pa
          LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
          WHERE pa.session_id = ${sessionId} AND pa.room_id = r.id
        ) st ON TRUE
        WHERE r.is_active = TRUE AND b.is_active = TRUE
          AND COALESCE(st.assigned, 0) > 0
        ORDER BY b.name ASC, r.floor_label ASC, r.room_number ASC
      `
    : await sql`
        SELECT r.id AS room_id, r.room_number, r.floor_label, r.room_category,
               b.id AS building_id, b.name AS building_name,
               sp.full_name AS senior_name,
               sp.mobile_normalized AS senior_mobile,
               COALESCE(sph.full_name, b.head_of_building_name) AS head_name,
               COALESCE(sph.mobile_normalized, b.head_of_building_mobile) AS head_mobile,
               a.id AS attendance_session_id, a.status AS attendance_status,
               q.token_text AS qr_token, q.expires_at::text AS qr_expires_at,
               COALESCE(st.assigned, 0)::int AS assigned,
               COALESCE(st.approved, 0)::int AS approved,
               COALESCE(st.absent, 0)::int AS absent,
               COALESCE(st.departed, 0)::int AS departed,
               COALESCE(st.pending, 0)::int AS pending,
               COALESCE(st.rejected, 0)::int AS rejected
        FROM rooms r
        JOIN buildings b ON b.id = r.building_id
        LEFT JOIN LATERAL (
          SELECT s2.senior_proctor_id FROM senior_room_assignments s2
          WHERE s2.session_id = ${sessionId} AND s2.room_id = r.id AND s2.is_active = TRUE
          LIMIT 1
        ) sa ON TRUE
        LEFT JOIN senior_proctors sp ON sp.id = sa.senior_proctor_id
        LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
        LEFT JOIN attendance_sessions a ON a.session_id = ${sessionId} AND a.room_id = r.id
        LEFT JOIN LATERAL (
          SELECT q1.token_text, q1.expires_at FROM qr_tokens q1
          WHERE q1.attendance_session_id = a.id AND q1.is_revoked = FALSE AND q1.expires_at > NOW()
          ORDER BY q1.issued_at DESC LIMIT 1
        ) q ON TRUE
        LEFT JOIN LATERAL (
          SELECT COUNT(*) FILTER (WHERE pa.status = 'ACTIVE') AS assigned,
                 COUNT(*) FILTER (WHERE ar.status IN ('PRESENT_APPROVED', 'MANUALLY_ADDED_APPROVED')) AS approved,
                 COUNT(*) FILTER (WHERE ar.status = 'ABSENT') AS absent,
                 COUNT(*) FILTER (WHERE ar.departure_status = 'DEPARTED') AS departed,
                 COUNT(*) FILTER (WHERE ar.status = 'PENDING_APPROVAL') AS pending,
                 COUNT(*) FILTER (WHERE ar.status = 'REJECTED') AS rejected
          FROM proctor_assignments pa
          LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
          WHERE pa.session_id = ${sessionId} AND pa.room_id = r.id
        ) st ON TRUE
        WHERE r.is_active = TRUE AND b.is_active = TRUE
          AND r.id = ANY(${intArrayLiteral(scope.roomIds)}::int[])
          AND COALESCE(st.assigned, 0) > 0
        ORDER BY b.name ASC, r.floor_label ASC, r.room_number ASC
      `;

  const manageSet = scope.canManageAll ? null : new Set(scope.manageRoomIds || []);
  const rooms = rows.map((row) => ({
    ...row,
    can_manage: scope.canManageAll || (manageSet ? manageSet.has(row.room_id) : false),
    qr_open: row.attendance_status === "OPEN",
  }));

  const totals = {
    rooms: rooms.length,
    open: rooms.filter((room) => room.attendance_status === "OPEN").length,
    closed: rooms.filter((room) => room.attendance_status === "CLOSED").length,
    not_started: rooms.filter((room) => !room.attendance_status).length,
    assigned: rooms.reduce((sum, room) => sum + room.assigned, 0),
    approved: rooms.reduce((sum, room) => sum + room.approved, 0),
    absent: rooms.reduce((sum, room) => sum + (room.absent || 0), 0),
    departed: rooms.reduce((sum, room) => sum + (room.departed || 0), 0),
    pending: rooms.reduce((sum, room) => sum + room.pending, 0),
    rejected: rooms.reduce((sum, room) => sum + room.rejected, 0),
  };

  return {
    scope: {
      kind: scope.kind,
      label: scopeLabel(scope),
      is_head: scope.isHead,
      is_co_senior: scope.isCoSenior,
      building_count: scope.buildingIds.length,
      room_count: rooms.length,
    },
    session: sessionRows[0],
    totals,
    rooms,
  };
}

export async function dynamicReassignProctor(sql, actorUser, sessionId, proctorId, newRoomId, roleInRoom = "Proctor", reason = "Dynamic adjustment", ipAddress = "") {
  if (actorUser.role !== "ADMIN") { const err = new Error("Admin only"); err.statusCode = 403; throw err; }
  const roomRows = await sql`SELECT id, building_id FROM rooms WHERE id = ${newRoomId} LIMIT 1`;
  if (roomRows.length === 0) throw new Error("Target room not found");
  const attendanceRows = await sql`
    SELECT id FROM attendance_records
    WHERE session_id = ${sessionId} AND proctor_id = ${proctorId}
    LIMIT 1
  `;
  if (attendanceRows.length > 0) {
    const err = new Error("Cannot reassign a proctor after attendance has been recorded for this session");
    err.statusCode = 409;
    throw err;
  }
  const srRows = await sql`SELECT senior_proctor_id FROM senior_room_assignments WHERE session_id = ${sessionId} AND room_id = ${newRoomId} AND is_active = TRUE LIMIT 1`;
  const prevRows = await sql`SELECT * FROM proctor_assignments WHERE session_id = ${sessionId} AND proctor_id = ${proctorId} AND status = 'ACTIVE' LIMIT 1`;
  if (prevRows.length > 0) {
    await sql`UPDATE proctor_assignments SET status = 'REASSIGNED', ended_at = NOW(), change_reason = ${reason} WHERE id = ${prevRows[0].id}`;
  }
  const ins = await sql`
    INSERT INTO proctor_assignments (session_id, building_id, room_id, proctor_id, senior_proctor_id, role_in_room, status, change_reason, created_by_user_id)
    VALUES (${sessionId}, ${roomRows[0].building_id}, ${newRoomId}, ${proctorId}, ${srRows[0]?.senior_proctor_id || null}, ${roleInRoom}, 'ACTIVE', ${reason}, ${actorUser.id}) RETURNING id
  `;
  await logAudit(sql, actorUser.id, actorUser.role, "DYNAMIC_PROCTOR_REASSIGNMENT", "PROCTOR_ASSIGNMENT", ins[0].id, { session_id: sessionId, proctor_id: proctorId, new_room_id: newRoomId, reason }, ipAddress);
  return { assignment_id: ins[0].id };
}

export async function requestReplacement(sql, seniorUser, sessionId, roomId, missingProctorId, reason, ipAddress = "") {
  const seniorProctorId = await verifySeniorRoomAccess(sql, seniorUser, sessionId, roomId);
  const assignRows = await sql`SELECT id, building_id FROM proctor_assignments WHERE session_id = ${sessionId} AND room_id = ${roomId} AND proctor_id = ${missingProctorId} AND status = 'ACTIVE' LIMIT 1`;
  if (assignRows.length === 0) throw new Error("Active assignment not found");

  const pendingRows = await sql`
    SELECT id FROM replacement_requests
    WHERE session_id = ${sessionId} AND missing_proctor_id = ${missingProctorId} AND status = 'PENDING'
    LIMIT 1
  `;
  if (pendingRows.length > 0) {
    const err = new Error("A pending replacement request already exists for this proctor");
    err.statusCode = 409;
    err.code = "REPLACEMENT_ALREADY_PENDING";
    throw err;
  }

  const attRows = await sql`
    SELECT status FROM attendance_sessions
    WHERE session_id = ${sessionId} AND room_id = ${roomId}
    LIMIT 1
  `;
  if (attRows.length > 0 && attRows[0].status === "CLOSED") {
    const err = new Error("Cannot request a replacement after attendance is closed");
    err.statusCode = 409;
    throw err;
  }

  const recordRows = await sql`
    SELECT status FROM attendance_records
    WHERE session_id = ${sessionId} AND proctor_id = ${missingProctorId}
    LIMIT 1
  `;
  if (
    recordRows.length > 0 &&
    ["PENDING_APPROVAL", "PRESENT_APPROVED", "MANUALLY_ADDED_APPROVED", "ABSENT"].includes(recordRows[0].status)
  ) {
    const err = new Error("Replacement cannot be requested after attendance has been recorded for this proctor");
    err.statusCode = 409;
    throw err;
  }

  const ins = await sql`
    INSERT INTO replacement_requests (session_id, building_id, room_id, missing_proctor_id, missing_assignment_id, requested_by_user_id, requested_by_senior_id, reason, status)
    VALUES (${sessionId}, ${assignRows[0].building_id}, ${roomId}, ${missingProctorId}, ${assignRows[0].id}, ${seniorUser.id}, ${seniorProctorId}, ${reason.trim() || "Absent"}, 'PENDING') RETURNING id
  `;
  await logAudit(sql, seniorUser.id, seniorUser.role, "REPLACEMENT_REQUESTED", "REPLACEMENT_REQUEST", ins[0].id, { session_id: sessionId, room_id: roomId, missing_proctor_id: missingProctorId }, ipAddress);
  return { replacement_request_id: ins[0].id, status: "PENDING" };
}

export async function approveReplacementRequest(sql, adminUser, replacementRequestId, replacementProctorId, resolutionNotes = "", ipAddress = "") {
  if (adminUser.role !== "ADMIN") { const err = new Error("Admin only"); err.statusCode = 403; throw err; }
  const reqRows = await sql`SELECT * FROM replacement_requests WHERE id = ${replacementRequestId} LIMIT 1`;
  if (reqRows.length === 0) throw new Error("Replacement request not found");
  const req = reqRows[0];
  if (req.status !== "PENDING") {
    const err = new Error(`Replacement request is already ${req.status}`);
    err.statusCode = 409;
    throw err;
  }
  if (Number(replacementProctorId) === Number(req.missing_proctor_id)) {
    const err = new Error("Replacement proctor must be different from the missing proctor");
    err.statusCode = 400;
    throw err;
  }
  const repl = await sql`
    SELECT id FROM proctors WHERE id = ${replacementProctorId} AND is_active = TRUE LIMIT 1
  `;
  if (repl.length === 0) throw new Error("Replacement proctor not found");

  const attRows = await sql`
    SELECT status FROM attendance_sessions
    WHERE session_id = ${req.session_id} AND room_id = ${req.room_id}
    LIMIT 1
  `;
  if (attRows.length > 0 && attRows[0].status === "CLOSED") {
    const err = new Error("Cannot approve a replacement after attendance is closed");
    err.statusCode = 409;
    throw err;
  }
  const missingAssignment = await sql`
    SELECT status FROM proctor_assignments WHERE id = ${req.missing_assignment_id} LIMIT 1
  `;
  if (missingAssignment.length === 0 || missingAssignment[0].status !== "ACTIVE") {
    const err = new Error("The missing proctor's assignment is no longer active");
    err.statusCode = 409;
    throw err;
  }
  const existingAssignment = await sql`
    SELECT id FROM proctor_assignments
    WHERE session_id = ${req.session_id} AND room_id = ${req.room_id}
      AND proctor_id = ${replacementProctorId} AND status = 'ACTIVE'
    LIMIT 1
  `;
  if (existingAssignment.length > 0) {
    const err = new Error("Replacement proctor is already assigned to this room");
    err.statusCode = 409;
    throw err;
  }
  const existingRecord = await sql`
    SELECT status FROM attendance_records
    WHERE session_id = ${req.session_id} AND proctor_id = ${replacementProctorId}
    LIMIT 1
  `;
  if (
    existingRecord.length > 0 &&
    ["PENDING_APPROVAL", "PRESENT_APPROVED", "MANUALLY_ADDED_APPROVED", "ABSENT"].includes(existingRecord[0].status)
  ) {
    const err = new Error("Replacement proctor already has attendance recorded for this session");
    err.statusCode = 409;
    throw err;
  }
  const missingRecord = await sql`
    SELECT status FROM attendance_records
    WHERE session_id = ${req.session_id} AND proctor_id = ${req.missing_proctor_id}
    LIMIT 1
  `;
  if (
    missingRecord.length > 0 &&
    ["PENDING_APPROVAL", "PRESENT_APPROVED", "MANUALLY_ADDED_APPROVED", "ABSENT"].includes(missingRecord[0].status)
  ) {
    const err = new Error("The missing proctor now has attendance recorded for this session");
    err.statusCode = 409;
    throw err;
  }

  await sql`UPDATE proctor_assignments SET status = 'REPLACED', ended_at = NOW(), replaced_by_proctor_id = ${replacementProctorId} WHERE id = ${req.missing_assignment_id}`;
  await sql`UPDATE proctor_assignments SET status = 'REASSIGNED', ended_at = NOW() WHERE session_id = ${req.session_id} AND proctor_id = ${replacementProctorId} AND status = 'ACTIVE'`;
  const srRows = await sql`SELECT senior_proctor_id FROM senior_room_assignments WHERE session_id = ${req.session_id} AND room_id = ${req.room_id} AND is_active = TRUE LIMIT 1`;
  const ins = await sql`
    INSERT INTO proctor_assignments (session_id, building_id, room_id, proctor_id, senior_proctor_id, role_in_room, status, change_reason, created_by_user_id)
    VALUES (${req.session_id}, ${req.building_id}, ${req.room_id}, ${replacementProctorId}, ${srRows[0]?.senior_proctor_id || null}, 'Proctor', 'ACTIVE', ${`Replacement for #${req.missing_proctor_id}`}, ${adminUser.id}) RETURNING id
  `;
  await sql`
    UPDATE replacement_requests SET status = 'APPROVED_ASSIGNED', replacement_proctor_id = ${replacementProctorId}, new_assignment_id = ${ins[0].id},
    resolved_by_user_id = ${adminUser.id}, resolution_notes = ${resolutionNotes.trim() || null}, resolved_at = NOW() WHERE id = ${replacementRequestId}
  `;
  await logAudit(sql, adminUser.id, adminUser.role, "REPLACEMENT_APPROVED", "REPLACEMENT_REQUEST", replacementRequestId, { missing_proctor_id: req.missing_proctor_id, replacement_proctor_id: replacementProctorId }, ipAddress);
  return { replacement_request_id: replacementRequestId, status: "APPROVED_ASSIGNED", new_assignment_id: ins[0].id };
}

export const REPORT_TYPES = {
  FULL_EXAM: "Full Examination Attendance Report",
  BUILDING: "Building Attendance Report",
  ROOM: "Room Attendance Report",
  SENIOR: "Senior Proctor Attendance Report",
  MISSING: "Missing Proctors Report",
  PENDING: "Pending Approval Report",
  REJECTED: "Rejected Requests Report",
  REPLACEMENTS: "Replacement History Report",
  MANUAL: "Manual Attendance Report",
  AUDIT: "Attendance Audit Report",
};

export async function buildReportPayload(sql, reportType, filters = {}) {
  const rtype = String(reportType || "FULL_EXAM").toUpperCase();
  const title = REPORT_TYPES[rtype] || REPORT_TYPES.FULL_EXAM;
  const examinationId = filters.examination_id ? Number(filters.examination_id) : null;
  const sessionId = filters.session_id ? Number(filters.session_id) : null;
  const buildingId = filters.building_id ? Number(filters.building_id) : null;
  const roomId = filters.room_id ? Number(filters.room_id) : null;
  const seniorId = filters.senior_id ? Number(filters.senior_id) : null;

  if (rtype === "AUDIT") {
    const rows = await sql`
      SELECT al.created_at::text AS "Timestamp", al.actor_role AS "Actor Role",
             COALESCE(u.username, 'system') AS "Actor", al.action_type AS "Action",
             al.entity_type AS "Entity", COALESCE(al.entity_id, '-') AS "Entity ID",
             COALESCE(al.ip_address, '-') AS "IP Address", COALESCE(al.details_json::text, '-') AS "Details"
      FROM audit_logs al
      LEFT JOIN users u ON u.id = al.actor_user_id
      ORDER BY al.created_at DESC
      LIMIT 5000
    `;
    return { title, rows };
  }

  if (rtype === "REPLACEMENTS") {
    const rows = await sql`
      SELECT es.exam_date::text AS "Date", es.session_name AS "Session",
             b.name AS "Building", r.room_number AS "Room",
             mp.full_name AS "Missing Proctor", COALESCE(rp.full_name, '-') AS "Replacement Proctor",
             rr.reason AS "Reason", rr.status AS "Status",
             rr.created_at::text AS "Requested At", COALESCE(rr.resolved_at::text, '-') AS "Resolved At",
             COALESCE(rr.resolution_notes, '-') AS "Resolution Notes"
      FROM replacement_requests rr
      JOIN examination_sessions es ON es.id = rr.session_id
      JOIN buildings b ON b.id = rr.building_id
      JOIN rooms r ON r.id = rr.room_id
      JOIN proctors mp ON mp.id = rr.missing_proctor_id
      LEFT JOIN proctors rp ON rp.id = rr.replacement_proctor_id
      WHERE (${examinationId}::int IS NULL OR es.examination_id = ${examinationId}::int)
        AND (${sessionId}::int IS NULL OR rr.session_id = ${sessionId}::int)
      ORDER BY rr.created_at DESC
      LIMIT 5000
    `;
    return { title, rows };
  }

  const allRows = await sql`
    SELECT ex.name AS "Examination", es.exam_date::text AS "Date", es.session_name AS "Session",
           b.name AS "Building", r.room_number AS "Room",
           COALESCE(sp.full_name, b.head_of_building_name, '-') AS "Senior Proctor",
           p.full_name AS "Proctor Name", COALESCE(p.employee_id, '-') AS "Employee ID",
           COALESCE(ar.status, 'NOT_REQUESTED') AS "Attendance Status",
           COALESCE(ar.request_timestamp::text, '-') AS "Request Timestamp",
           COALESCE(ar.approval_timestamp::text, '-') AS "Approval Timestamp",
           COALESCE(ar.departure_status, 'NOT_DEPARTED') AS "Departure Status",
           COALESCE(ar.departure_timestamp::text, '-') AS "Departure Timestamp",
           COALESCE(ar.approval_method, '-') AS "Approval Method",
           COALESCE(ar.rejection_reason, ar.manual_entry_reason, '-') AS "Notes"
    FROM proctor_assignments pa
    JOIN examination_sessions es ON es.id = pa.session_id
    JOIN examinations ex ON ex.id = es.examination_id
    JOIN buildings b ON b.id = pa.building_id
    JOIN rooms r ON r.id = pa.room_id
    JOIN proctors p ON p.id = pa.proctor_id
    LEFT JOIN senior_proctors sp ON sp.id = pa.senior_proctor_id
    LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
    WHERE pa.status = 'ACTIVE'
      AND (${examinationId}::int IS NULL OR es.examination_id = ${examinationId}::int)
      AND (${sessionId}::int IS NULL OR pa.session_id = ${sessionId}::int)
      AND (${buildingId}::int IS NULL OR pa.building_id = ${buildingId}::int)
      AND (${roomId}::int IS NULL OR pa.room_id = ${roomId}::int)
      AND (${seniorId}::int IS NULL OR pa.senior_proctor_id = ${seniorId}::int)
    ORDER BY es.exam_date, b.name, r.room_number, p.full_name
  `;

  let filtered = allRows;
  if (rtype === "MISSING") {
    filtered = allRows.filter((r) => ["NOT_REQUESTED", "ABSENT"].includes(r["Attendance Status"]));
  } else if (rtype === "PENDING") {
    filtered = allRows.filter((r) => r["Attendance Status"] === "PENDING_APPROVAL");
  } else if (rtype === "REJECTED") {
    filtered = allRows.filter((r) => r["Attendance Status"] === "REJECTED");
  } else if (rtype === "MANUAL") {
    filtered = allRows.filter(
      (r) =>
        r["Attendance Status"] === "MANUALLY_ADDED_APPROVED" ||
        r["Approval Method"] === "MANUAL_SENIOR_ENTRY",
    );
  }
  return { title, rows: filtered };
}

export function generateExcelBufferFromRows(title, rows) {
  return buildXlsxFromRows(title, rows);
}

// Admin-only: find someone to take the room, by name or by number.
export async function searchReplacementCandidates(sql, adminUser, sessionId, roomId, query) {
  if (adminUser.role !== "ADMIN") {
    const err = new Error("Admin only");
    err.statusCode = 403;
    throw err;
  }
  const text = String(query || "").trim().slice(0, 60);
  const digits = text.replace(/\D/g, "");
  const rows = await sql`
    SELECT p.id AS proctor_id, p.full_name, p.mobile_normalized, p.employee_id,
           cur.room_id AS current_room_id, cur.room_number AS current_room, cur.building_name AS current_building,
           ar.status AS attendance_status
    FROM proctors p
    LEFT JOIN LATERAL (
      SELECT pa.room_id, r.room_number, b.name AS building_name
      FROM proctor_assignments pa
      JOIN rooms r ON r.id = pa.room_id
      JOIN buildings b ON b.id = pa.building_id
      WHERE pa.session_id = ${sessionId} AND pa.proctor_id = p.id AND pa.status = 'ACTIVE'
      LIMIT 1
    ) cur ON TRUE
    LEFT JOIN attendance_records ar ON ar.session_id = ${sessionId} AND ar.proctor_id = p.id
    WHERE p.is_active = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM proctor_assignments pa2
        WHERE pa2.session_id = ${sessionId} AND pa2.room_id = ${roomId}
          AND pa2.proctor_id = p.id AND pa2.status = 'ACTIVE'
      )
      AND (
        ${text} = ''
        OR p.full_name ILIKE ${`%${text}%`}
        OR (${digits} <> '' AND p.mobile_normalized LIKE ${`%${digits}%`})
      )
    ORDER BY (cur.room_id IS NULL) DESC, p.full_name ASC
    LIMIT 20
  `;
  return rows;
}

// Admin-only: the proctor excused himself. Keep his assignment in the record,
// marked replaced, and put the replacement in the same room under the same senior.
export async function excuseAndReplaceProctor(sql, adminUser, assignmentId, replacementProctorId, reason = "", ipAddress = "") {
  if (adminUser.role !== "ADMIN") {
    const err = new Error("Admin only");
    err.statusCode = 403;
    throw err;
  }
  const rows = await sql`
    SELECT id, session_id, building_id, room_id, proctor_id, role_in_room, status
    FROM proctor_assignments WHERE id = ${assignmentId} LIMIT 1
  `;
  if (rows.length === 0) {
    const err = new Error("Assignment not found");
    err.statusCode = 404;
    throw err;
  }
  const assignment = rows[0];
  if (assignment.status !== "ACTIVE") {
    const err = new Error("This proctor is not active in the room any more");
    err.statusCode = 409;
    throw err;
  }
  if (Number(replacementProctorId) === Number(assignment.proctor_id)) {
    const err = new Error("The replacement must be someone else");
    err.statusCode = 400;
    throw err;
  }
  const attRows = await sql`
    SELECT status FROM attendance_sessions WHERE session_id = ${assignment.session_id} AND room_id = ${assignment.room_id} LIMIT 1
  `;
  if (attRows.length > 0 && attRows[0].status === "CLOSED") {
    const err = new Error("Attendance for this room is closed, so nobody can be swapped in");
    err.statusCode = 409;
    throw err;
  }
  const repl = await sql`SELECT id, full_name FROM proctors WHERE id = ${replacementProctorId} AND is_active = TRUE LIMIT 1`;
  if (repl.length === 0) {
    const err = new Error("Replacement proctor not found");
    err.statusCode = 404;
    throw err;
  }
  const alreadyHere = await sql`
    SELECT id FROM proctor_assignments
    WHERE session_id = ${assignment.session_id} AND room_id = ${assignment.room_id}
      AND proctor_id = ${replacementProctorId} AND status = 'ACTIVE'
    LIMIT 1
  `;
  if (alreadyHere.length > 0) {
    const err = new Error("He is already in this room");
    err.statusCode = 409;
    throw err;
  }
  const replRecord = await sql`
    SELECT status FROM attendance_records WHERE session_id = ${assignment.session_id} AND proctor_id = ${replacementProctorId} LIMIT 1
  `;
  if (
    replRecord.length > 0 &&
    ["PENDING_APPROVAL", "PRESENT_APPROVED", "MANUALLY_ADDED_APPROVED", "ABSENT"].includes(replRecord[0].status)
  ) {
    const err = new Error("His attendance is already recorded in another room this session");
    err.statusCode = 409;
    throw err;
  }
  const movedFrom = await sql`
    SELECT pa.room_id, r.room_number FROM proctor_assignments pa
    JOIN rooms r ON r.id = pa.room_id
    WHERE pa.session_id = ${assignment.session_id} AND pa.proctor_id = ${replacementProctorId} AND pa.status = 'ACTIVE'
    LIMIT 1
  `;

  const note = String(reason || "").trim().slice(0, 400);
  await sql`
    UPDATE proctor_assignments
    SET status = 'REPLACED', ended_at = NOW(), replaced_by_proctor_id = ${replacementProctorId},
        change_reason = ${note ? `Excused — ${note}` : "Excused"}
    WHERE id = ${assignmentId} AND status = 'ACTIVE'
  `;
  await sql`
    UPDATE proctor_assignments SET status = 'REASSIGNED', ended_at = NOW()
    WHERE session_id = ${assignment.session_id} AND proctor_id = ${replacementProctorId} AND status = 'ACTIVE'
  `;
  const srRows = await sql`
    SELECT senior_proctor_id FROM senior_room_assignments
    WHERE session_id = ${assignment.session_id} AND room_id = ${assignment.room_id} AND is_active = TRUE
    LIMIT 1
  `;
  const inserted = await sql`
    INSERT INTO proctor_assignments
      (session_id, building_id, room_id, proctor_id, senior_proctor_id, role_in_room, status, change_reason, created_by_user_id)
    VALUES
      (${assignment.session_id}, ${assignment.building_id}, ${assignment.room_id}, ${replacementProctorId},
       ${srRows[0]?.senior_proctor_id || null}, ${assignment.role_in_room || "Proctor"}, 'ACTIVE',
       ${`Replacement for #${assignment.proctor_id}`}, ${adminUser.id})
    RETURNING id
  `;
  await logAudit(
    sql,
    adminUser.id,
    adminUser.role,
    "EXCUSE_AND_REPLACE",
    "PROCTOR_ASSIGNMENT",
    assignmentId,
    {
      session_id: assignment.session_id,
      room_id: assignment.room_id,
      excused_proctor_id: assignment.proctor_id,
      replacement_proctor_id: replacementProctorId,
      moved_from_room_id: movedFrom[0]?.room_id || null,
      reason: note || null,
    },
    ipAddress,
  );
  return {
    excused_assignment_id: assignmentId,
    new_assignment_id: inserted[0].id,
    replacement_name: repl[0].full_name,
    moved_from_room: movedFrom[0]?.room_number || null,
  };
}

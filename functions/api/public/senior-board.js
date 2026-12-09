import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt } from "../../../lib/http.mjs";
import { intArrayLiteral, resolveScope, scopeLabel } from "../../../lib/scope.mjs";
import { resolveBoardShortCode, verifySeniorBoardToken } from "../../../lib/security.mjs";

async function resolveBoardAuth(sql, env, token, shortCode) {
  if (shortCode) {
    const link = await resolveBoardShortCode(sql, shortCode);
    if (!link) return { valid: false, errorCode: "INVALID_BOARD_TOKEN", status: 401 };
    return {
      valid: true,
      seniorProctorId: link.senior_proctor_id,
      defaultSessionId: link.session_id || null,
      sheetFilter: link.sheet_name || null,
    };
  }
  if (token) {
    const verified = await verifySeniorBoardToken(token, env);
    if (!verified.valid) return { valid: false, errorCode: verified.errorCode, status: 401 };
    return {
      valid: true,
      seniorProctorId: verified.seniorProctorId,
      defaultSessionId: null,
      sheetFilter: null,
    };
  }
  return { valid: false, errorCode: "MISSING_BOARD_TOKEN", status: 400 };
}

/**
 * GET /api/public/senior-board?c=... (or ?token=...)&session_id=...
 * Passwordless board for a Head of Building or Senior Proctor.
 * Shows every room and every person they are responsible for.
 */
export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const shortCode = String(url.searchParams.get("c") || "").trim();
    const token = String(url.searchParams.get("token") || "").trim();
    const sql = getSql(env);

    const auth = await resolveBoardAuth(sql, env, token, shortCode);
    if (!auth.valid) {
      return jsonResponse({ valid: false, error_code: auth.errorCode }, auth.status);
    }

    const spRows = await sql`
      SELECT sp.id AS senior_proctor_id, sp.user_id, sp.full_name,
             sp.is_head_of_building, sp.is_co_senior, sp.mobile_normalized,
             u.role, u.is_active AS user_active
      FROM senior_proctors sp
      JOIN users u ON u.id = sp.user_id
      WHERE sp.id = ${auth.seniorProctorId} AND sp.is_active = TRUE AND u.is_active = TRUE
      LIMIT 1
    `;
    if (spRows.length === 0) {
      return jsonResponse({ valid: false, error_code: "SENIOR_NOT_FOUND" }, 404);
    }
    const sp = spRows[0];

    const sessions = await sql`
      SELECT id, session_code, session_name, exam_date::text AS exam_date, est_type, status
      FROM examination_sessions
      ORDER BY exam_date ASC, id ASC
    `;

    const requestedSessionRaw = url.searchParams.get("session_id");
    let selectedSessionId = requestedSessionRaw ? Number(requestedSessionRaw) : auth.defaultSessionId;
    if (selectedSessionId && !sessions.some((s) => s.id === selectedSessionId)) {
      selectedSessionId = null;
    }

    // If no session requested, pick the first session where this person has rooms with active proctors.
    if (!selectedSessionId && sessions.length > 0) {
      for (const s of sessions) {
        const probe = await resolveScope(sql, { id: sp.user_id, role: sp.role }, s.id);
        if (probe.roomIds && probe.roomIds.length > 0) {
          const hasPeople = await sql`
            SELECT 1 FROM proctor_assignments
            WHERE session_id = ${s.id}
              AND status = 'ACTIVE'
              AND room_id = ANY(${intArrayLiteral(probe.roomIds)}::int[])
            LIMIT 1
          `;
          if (hasPeople.length > 0) {
            selectedSessionId = s.id;
            break;
          }
        }
      }
      if (!selectedSessionId) selectedSessionId = sessions[0].id;
    }

    const scope = await resolveScope(sql, { id: sp.user_id, role: sp.role }, selectedSessionId);
    const roomIds = scope.roomIds || [];

    let rooms = [];
    if (selectedSessionId && roomIds.length > 0) {
      const roomRows = await sql`
        SELECT r.id AS room_id, r.room_number, r.floor_label, r.room_category,
               b.id AS building_id, b.name AS building_name,
               sp2.id AS senior_id, sp2.full_name AS senior_name, sp2.mobile_normalized AS senior_mobile,
               a.id AS attendance_session_id, a.status AS attendance_status,
               q.token_text AS qr_token, q.expires_at::text AS qr_expires_at
        FROM rooms r
        JOIN buildings b ON b.id = r.building_id
        LEFT JOIN LATERAL (
          SELECT s2.senior_proctor_id FROM senior_room_assignments s2
          WHERE s2.session_id = ${selectedSessionId} AND s2.room_id = r.id AND s2.is_active = TRUE
          LIMIT 1
        ) sa ON TRUE
        LEFT JOIN senior_proctors sp2 ON sp2.id = sa.senior_proctor_id
        LEFT JOIN attendance_sessions a ON a.session_id = ${selectedSessionId} AND a.room_id = r.id
        LEFT JOIN LATERAL (
          SELECT q1.token_text, q1.expires_at FROM qr_tokens q1
          WHERE q1.attendance_session_id = a.id AND q1.is_revoked = FALSE AND q1.expires_at > NOW()
          ORDER BY q1.issued_at DESC LIMIT 1
        ) q ON TRUE
        WHERE r.is_active = TRUE
          AND r.id = ANY(${intArrayLiteral(roomIds)}::int[])
        ORDER BY b.name ASC,
                 CASE r.room_category WHEN 'CONTROL_ROOM' THEN 0 WHEN 'ASSN_ROOM' THEN 1 ELSE 2 END,
                 r.floor_label ASC, r.room_number ASC
      `;

      const peopleRows = await sql`
        SELECT pa.id AS assignment_id, pa.room_id, pa.role_in_room, pa.affiliation_type,
               p.id AS proctor_id, p.full_name, p.mobile_normalized, p.mobile_secondary,
               COALESCE(ar.status, 'NOT_CHECKED_IN') AS attendance_status,
               COALESCE(ar.approval_timestamp, ar.request_timestamp)::text AS attendance_time,
               COALESCE(ar.departure_status, 'NOT_DEPARTED') AS departure_status,
               ar.departure_timestamp::text AS departure_time
        FROM proctor_assignments pa
        JOIN proctors p ON p.id = pa.proctor_id
        LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
        WHERE pa.session_id = ${selectedSessionId}
          AND pa.status = 'ACTIVE'
          AND pa.room_id = ANY(${intArrayLiteral(roomIds)}::int[])
        ORDER BY pa.row_order ASC, p.full_name ASC
      `;

      const peopleByRoom = new Map();
      for (const p of peopleRows) {
        if (!peopleByRoom.has(p.room_id)) peopleByRoom.set(p.room_id, []);
        peopleByRoom.get(p.room_id).push(p);
      }

      rooms = roomRows
        .map((rm) => ({
          ...rm,
          people: peopleByRoom.get(rm.room_id) || [],
        }))
        .filter((rm) => rm.people.length > 0);
    }

    let totalPeople = 0;
    let approved = 0;
    let departed = 0;
    let pending = 0;
    let notCheckedIn = 0;
    for (const rm of rooms) {
      for (const p of rm.people) {
        totalPeople++;
        if (p.attendance_status === "PRESENT_APPROVED" || p.attendance_status === "MANUALLY_ADDED_APPROVED") {
          approved++;
        } else if (p.attendance_status === "PENDING_APPROVAL") {
          pending++;
        } else {
          notCheckedIn++;
        }
        if (p.departure_status === "DEPARTED") departed++;
      }
    }

    const buildingsMap = new Map();
    for (const rm of rooms) {
      if (!buildingsMap.has(rm.building_id)) {
        buildingsMap.set(rm.building_id, { id: rm.building_id, name: rm.building_name });
      }
    }

    return jsonResponse({
      valid: true,
      person: {
        senior_proctor_id: sp.senior_proctor_id,
        full_name: sp.full_name,
        is_head: scope.isHead || Boolean(sp.is_head_of_building),
        is_co_senior: Boolean(sp.is_co_senior),
        role_label: scopeLabel(scope),
        mobile: sp.mobile_normalized || null,
      },
      sessions,
      selected_session_id: selectedSessionId,
      sheet_filter: auth.sheetFilter,
      buildings: [...buildingsMap.values()],
      summary: {
        total_rooms: rooms.length,
        total_people: totalPeople,
        approved,
        departed,
        pending,
        not_checked_in: notCheckedIn,
      },
      rooms,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/public/senior-board
 * Passwordless attendance marking by Head or Senior from their magic link.
 * Body: { token, session_id, room_id, proctor_id?, proctor_ids?, action: "PRESENT" | "ABSENT" | "RESET" }
 */
export async function onRequestPost({ request, env }) {
  try {
    const body = await readJson(request);
    const shortCode = String(body.c || "").trim();
    const token = String(body.token || "").trim();
    const sql = getSql(env);

    const auth = await resolveBoardAuth(sql, env, token, shortCode);
    if (!auth.valid) {
      return jsonResponse({ ok: false, error: auth.errorCode }, auth.status);
    }

    const sessionId = requireInt(body.session_id, "session_id");
    const roomId = requireInt(body.room_id, "room_id");
    const action = String(body.action || "PRESENT").trim().toUpperCase();
    if (!["PRESENT", "ABSENT", "RESET", "DEPART", "RESET_DEPART"].includes(action)) {
      return jsonResponse({ ok: false, error: "Invalid action" }, 400);
    }

    const proctorIds = Array.isArray(body.proctor_ids)
      ? body.proctor_ids.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0)
      : body.proctor_id
        ? [requireInt(body.proctor_id, "proctor_id")]
        : [];
    if (proctorIds.length === 0) {
      return jsonResponse({ ok: false, error: "proctor_id or proctor_ids is required" }, 400);
    }

    const spRows = await sql`
      SELECT sp.id AS senior_proctor_id, sp.user_id, sp.full_name, u.role
      FROM senior_proctors sp
      JOIN users u ON u.id = sp.user_id
      WHERE sp.id = ${auth.seniorProctorId} AND sp.is_active = TRUE AND u.is_active = TRUE
      LIMIT 1
    `;
    if (spRows.length === 0) {
      return jsonResponse({ ok: false, error: "SENIOR_NOT_FOUND" }, 404);
    }
    const sp = spRows[0];

    const scope = await resolveScope(sql, { id: sp.user_id, role: sp.role }, sessionId);
    const allowedRoomIds = new Set(scope.roomIds || []);
    if (!allowedRoomIds.has(roomId)) {
      return jsonResponse({ ok: false, error: "Room is outside your scope" }, 403);
    }

    const roomRows = await sql`SELECT id, building_id FROM rooms WHERE id = ${roomId} AND is_active = TRUE LIMIT 1`;
    if (roomRows.length === 0) {
      return jsonResponse({ ok: false, error: "Room not found" }, 404);
    }
    const buildingId = roomRows[0].building_id;

    // Ensure attendance_session exists for (session_id, room_id)
    let attSessRows = await sql`
      SELECT id FROM attendance_sessions WHERE session_id = ${sessionId} AND room_id = ${roomId} LIMIT 1
    `;
    let attendanceSessionId;
    if (attSessRows.length === 0) {
      const inserted = await sql`
        INSERT INTO attendance_sessions (session_id, building_id, room_id, senior_proctor_id, opened_by_user_id, status, opened_at)
        VALUES (${sessionId}, ${buildingId}, ${roomId}, ${sp.senior_proctor_id}, ${sp.user_id}, 'OPEN', NOW())
        ON CONFLICT (session_id, room_id) DO UPDATE SET status = 'OPEN', senior_proctor_id = COALESCE(attendance_sessions.senior_proctor_id, EXCLUDED.senior_proctor_id)
        RETURNING id
      `;
      attendanceSessionId = inserted[0].id;
    } else {
      attendanceSessionId = attSessRows[0].id;
    }

    const assignments = await sql`
      SELECT id AS assignment_id, proctor_id
      FROM proctor_assignments
      WHERE session_id = ${sessionId}
        AND room_id = ${roomId}
        AND status = 'ACTIVE'
        AND proctor_id = ANY(${intArrayLiteral(proctorIds)}::int[])
    `;

    let updated = 0;
    const newStatus =
      action === "PRESENT" || action === "DEPART"
        ? "PRESENT_APPROVED"
        : action === "ABSENT"
          ? "ABSENT"
          : "NOT_CHECKED_IN";

    for (const a of assignments) {
      if (action === "RESET") {
        await sql`
          DELETE FROM attendance_records
          WHERE session_id = ${sessionId} AND proctor_id = ${a.proctor_id}
        `;
      } else if (action === "DEPART") {
        await sql`
          INSERT INTO attendance_records (
            attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id,
            status, approval_method, request_timestamp, approved_by_user_id, approving_senior_id, approval_timestamp,
            departure_status, departure_timestamp, departure_by_user_id, departure_by_senior_id
          ) VALUES (
            ${attendanceSessionId}, ${sessionId}, ${buildingId}, ${roomId}, ${a.proctor_id}, ${a.assignment_id},
            'PRESENT_APPROVED', 'SENIOR_MAGIC_LINK', NOW(), ${sp.user_id}, ${sp.senior_proctor_id}, NOW(),
            'DEPARTED', NOW(), ${sp.user_id}, ${sp.senior_proctor_id}
          )
          ON CONFLICT (session_id, proctor_id) DO UPDATE SET
            status = CASE
              WHEN attendance_records.status IN ('PRESENT_APPROVED', 'MANUALLY_ADDED_APPROVED') THEN attendance_records.status
              ELSE 'PRESENT_APPROVED'
            END,
            request_timestamp = COALESCE(attendance_records.request_timestamp, NOW()),
            approval_timestamp = COALESCE(attendance_records.approval_timestamp, NOW()),
            departure_status = 'DEPARTED',
            departure_timestamp = NOW(),
            departure_by_user_id = ${sp.user_id},
            departure_by_senior_id = ${sp.senior_proctor_id}
        `;
      } else if (action === "RESET_DEPART") {
        await sql`
          UPDATE attendance_records
          SET departure_status = 'NOT_DEPARTED',
              departure_timestamp = NULL,
              departure_by_user_id = NULL,
              departure_by_senior_id = NULL
          WHERE session_id = ${sessionId} AND proctor_id = ${a.proctor_id}
        `;
      } else {
        await sql`
          INSERT INTO attendance_records (
            attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id,
            status, approval_method, request_timestamp, approved_by_user_id, approving_senior_id, approval_timestamp
          ) VALUES (
            ${attendanceSessionId}, ${sessionId}, ${buildingId}, ${roomId}, ${a.proctor_id}, ${a.assignment_id},
            ${newStatus}, 'SENIOR_MAGIC_LINK', NOW(), ${sp.user_id}, ${sp.senior_proctor_id}, NOW()
          )
          ON CONFLICT (session_id, proctor_id) DO UPDATE SET
            attendance_session_id = EXCLUDED.attendance_session_id,
            room_id = EXCLUDED.room_id,
            assignment_id = EXCLUDED.assignment_id,
            status = EXCLUDED.status,
            approval_method = EXCLUDED.approval_method,
            request_timestamp = COALESCE(attendance_records.request_timestamp, NOW()),
            approved_by_user_id = EXCLUDED.approved_by_user_id,
            approving_senior_id = EXCLUDED.approving_senior_id,
            approval_timestamp = NOW()
        `;
      }
      updated++;
    }

    await sql`
      INSERT INTO audit_logs (actor_user_id, actor_role, action_type, entity_type, entity_id, details_json, ip_address)
      VALUES (
        ${sp.user_id},
        ${sp.role || "SENIOR"},
        'SENIOR_MAGIC_ATTENDANCE',
        'ROOM',
        ${roomId},
        ${JSON.stringify({ session_id: sessionId, action, updated, proctor_ids: assignments.map((a) => a.proctor_id) })}::jsonb,
        ${getClientIp(request)}
      )
    `;

    return jsonResponse({ ok: true, updated, status: newStatus });
  } catch (err) {
    return errorResponse(err);
  }
}

import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, readJson, requireInt, requireText, requireUser } from "../../lib/http.mjs";
import { normalizeEgyptianMobile, normalizeName, parseExamDate } from "../../lib/excel_importer.mjs";
import { ensureBoardShortLinks, issueSeniorBoardToken } from "../../lib/security.mjs";
import { intArrayLiteral } from "../../lib/scope.mjs";

/**
 * GET /api/print-sheets?building_id=&session_id=
 * Builds printable A4 paper register sheets 100% from PostgreSQL,
 * with a signed passwordless Senior/Head board_token attached to each sheet.
 */
export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN", "SENIOR"] });

    const url = new URL(request.url);
    const examinationIdParam = Number(url.searchParams.get("examination_id") || 0) || null;
    const buildingIdFilter = Number(url.searchParams.get("building_id") || 0) || null;
    const sessionIdFilter = Number(url.searchParams.get("session_id") || 0) || null;

    const rounds = await sql`
      SELECT ex.id, ex.code, ex.name, ex.round_label,
             ex.start_date::text AS start_date, ex.end_date::text AS end_date, ex.status,
             COUNT(DISTINCT pa.building_id) FILTER (WHERE pa.status = 'ACTIVE')::int AS center_count,
             COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
      FROM examinations ex
      LEFT JOIN examination_sessions es ON es.examination_id = ex.id
      LEFT JOIN proctor_assignments pa ON pa.session_id = es.id
      GROUP BY ex.id
      ORDER BY ex.start_date ASC, ex.id ASC
    `;

    const selectedRoundId =
      (examinationIdParam && rounds.some((r) => r.id === examinationIdParam) ? examinationIdParam : null) ||
      rounds.find((r) => r.code === "EST-DEC-2026")?.id ||
      rounds[0]?.id ||
      null;

    const buildings = await sql`
      SELECT b.id, b.name,
             COALESCE(sph.full_name, b.head_of_building_name) AS head_name,
             b.head_senior_proctor_id
      FROM buildings b
      LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
      WHERE b.is_active = TRUE
      ORDER BY b.name ASC
    `;

    const sessions = await sql`
      SELECT id, session_code, session_name, exam_date::text AS exam_date, est_type, status
      FROM examination_sessions
      WHERE (${selectedRoundId}::int IS NULL OR examination_id = ${selectedRoundId})
      ORDER BY exam_date ASC, id ASC
    `;

    const rows = await sql`
      SELECT b.id AS building_id, b.name AS building_name,
             COALESCE(sph.full_name, b.head_of_building_name, '') AS head_name,
             b.head_senior_proctor_id,
             es.id AS session_id, es.session_code, es.session_name,
             es.exam_date::text AS exam_date, es.est_type,
             r.id AS room_id, r.room_number,
             COALESCE(NULLIF(r.floor_label, ''), es.session_code) AS sheet_name,
             COALESCE(NULLIF(pa.center_subtitle, ''), b.name) AS center_subtitle,
             r.room_category,
             COALESCE(sra_sp.id, pa.senior_proctor_id, b.head_senior_proctor_id) AS responsible_senior_id,
             COALESCE(sra_sp.full_name, pa_sp.full_name, sph.full_name, '') AS responsible_senior_name,
             pa.id AS assignment_id,
             pa.row_order,
             p.id AS proctor_id,
             p.full_name,
             pa.role_in_room AS ptype,
             COALESCE(p.mobile_normalized, p.mobile_raw, '') AS mobile,
             COALESCE(pa.affiliation_type, p.affiliation_type, '') AS ipep,
             COALESCE(ar.status, 'NOT_REQUESTED') AS attendance_status,
             COALESCE(ar.approval_timestamp, ar.request_timestamp)::text AS attendance_time,
             COALESCE(ar.departure_status, 'NOT_DEPARTED') AS departure_status,
             ar.departure_timestamp::text AS departure_time
      FROM proctor_assignments pa
      JOIN proctors p ON p.id = pa.proctor_id
      JOIN rooms r ON r.id = pa.room_id
      JOIN buildings b ON b.id = pa.building_id
      JOIN examination_sessions es ON es.id = pa.session_id
      LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id
      LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
      LEFT JOIN senior_proctors pa_sp ON pa_sp.id = pa.senior_proctor_id
      LEFT JOIN LATERAL (
        SELECT sp2.id, sp2.full_name
        FROM senior_room_assignments s2
        JOIN senior_proctors sp2 ON sp2.id = s2.senior_proctor_id
        WHERE s2.session_id = pa.session_id AND s2.room_id = pa.room_id AND s2.is_active = TRUE
        LIMIT 1
      ) sra_sp ON TRUE
      WHERE pa.status = 'ACTIVE'
        AND r.is_active = TRUE
        AND b.is_active = TRUE
        AND (${selectedRoundId}::int IS NULL OR es.examination_id = ${selectedRoundId})
        AND (${buildingIdFilter}::int IS NULL OR b.id = ${buildingIdFilter})
        AND (${sessionIdFilter}::int IS NULL OR es.id = ${sessionIdFilter})
      ORDER BY b.name ASC, pa.sheet_order ASC, es.exam_date ASC, es.id ASC,
               pa.row_order ASC, pa.id ASC
    `;

    const sheetMap = new Map();
    const seniorIds = new Set();

    for (const r of rows) {
      const key = `${r.building_id}|${r.session_id}|${r.sheet_name}`;
      if (!sheetMap.has(key)) {
        const isAssn =
          r.room_category === "ASSN_ROOM" ||
          String(r.sheet_name || "").toLowerCase().includes("assn") ||
          String(r.session_code || "").toLowerCase().includes("assn");
        const seniorId = r.responsible_senior_id || r.head_senior_proctor_id || null;
        if (seniorId) seniorIds.add(seniorId);

        sheetMap.set(key, {
          key,
          building_id: r.building_id,
          building_name: r.building_name,
          center_subtitle: r.center_subtitle || r.building_name,
          head_name: r.head_name || "—",
          session_id: r.session_id,
          session_code: r.session_code,
          session_name: r.session_name,
          exam_date: r.exam_date,
          est_type: r.est_type,
          sheet_name: r.sheet_name,
          room_category: r.room_category,
          is_assn: isAssn,
          senior_id: seniorId,
          senior_name: r.responsible_senior_name || r.head_name || "—",
          rows: [],
        });
      }
      sheetMap.get(key).rows.push({
        assignment_id: r.assignment_id,
        row_order: Number(r.row_order) || 0,
        proctor_id: r.proctor_id,
        room_id: r.room_id,
        name: r.full_name,
        ptype: r.ptype || "Proctor",
        mobile: r.mobile || "",
        ipep: r.ipep || "",
        room: r.room_number || "",
        attendance_status: r.attendance_status || "NOT_REQUESTED",
        attendance_time: r.attendance_time || null,
        departure_status: r.departure_status || "NOT_DEPARTED",
        departure_time: r.departure_time || null,
      });
    }

    const tokenBySeniorId = new Map();
    await Promise.all(
      [...seniorIds].map(async (sid) => {
        tokenBySeniorId.set(sid, await issueSeniorBoardToken(sid, env));
      }),
    );

    const shortEntries = [...sheetMap.values()]
      .filter((s) => s.senior_id)
      .map((s) => ({
        seniorProctorId: s.senior_id,
        sessionId: s.session_id,
        sheetName: s.sheet_name,
      }));
    const shortCodeMap = await ensureBoardShortLinks(sql, env, shortEntries);

    const sheets = [...sheetMap.values()].map((s) => ({
      ...s,
      board_token: s.senior_id ? tokenBySeniorId.get(s.senior_id) || null : null,
      short_code: s.senior_id
        ? shortCodeMap.get(`${s.senior_id}|${s.session_id || 0}|${String(s.sheet_name || "").trim()}`) || null
        : null,
    }));

    return jsonResponse({
      rounds,
      selected_round_id: selectedRoundId,
      buildings,
      sessions,
      sheets,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

async function ensureRoomForSheet(sql, buildingId, roomNumber, sheetName, ptype, isAssn) {
  const isCtrl =
    String(sheetName || "").toLowerCase().includes("control") ||
    ["head", "coordinator", "doctor", "security", "nanny", "nannies", "control room assistant"].includes(
      String(ptype || "").toLowerCase(),
    );
  const roomCat = isAssn ? "ASSN_ROOM" : isCtrl ? "CONTROL_ROOM" : "EXAM_ROOM";
  const rows = await sql`
    INSERT INTO rooms (building_id, room_number, floor_label, room_category, is_active)
    VALUES (${buildingId}, ${roomNumber}, ${sheetName}, ${roomCat}, TRUE)
    ON CONFLICT (building_id, room_number, floor_label)
    DO UPDATE SET room_category = EXCLUDED.room_category, is_active = TRUE
    RETURNING id
  `;
  return rows[0].id;
}

async function cascadeHeadNameUpdate(sql, buildingId, newHeadName, newMobile = null) {
  const norm = normalizeName(newHeadName);
  await sql`
    UPDATE buildings
    SET head_of_building_name = ${newHeadName},
        head_of_building_mobile = COALESCE(${newMobile}, head_of_building_mobile)
    WHERE id = ${buildingId}
  `;
  const bRows = await sql`SELECT head_senior_proctor_id FROM buildings WHERE id = ${buildingId} LIMIT 1`;
  const headSeniorId = bRows[0]?.head_senior_proctor_id || null;
  if (headSeniorId) {
    await sql`
      UPDATE senior_proctors
      SET full_name = ${newHeadName},
          normalized_name = ${norm},
          mobile_normalized = COALESCE(${newMobile}, mobile_normalized)
      WHERE id = ${headSeniorId}
    `;
    await sql`
      UPDATE users
      SET full_name = ${newHeadName}
      WHERE id = (SELECT user_id FROM senior_proctors WHERE id = ${headSeniorId})
    `;
  }
  await sql`
    UPDATE proctors
    SET full_name = ${newHeadName},
        normalized_name = ${norm}
    WHERE id IN (
      SELECT DISTINCT proctor_id FROM proctor_assignments
      WHERE building_id = ${buildingId} AND status = 'ACTIVE' AND lower(role_in_room) = 'head'
    )
  `;
}

/**
 * PATCH /api/print-sheets
 * Edit a row OR sheet metadata / Head of Building and persist to PostgreSQL.
 */
export async function onRequestPatch({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);

    // Case A: Sheet metadata or Head of Building inline edit
    if (body.meta_field) {
      const field = String(body.meta_field).trim();
      const val = requireText(body.value, "value", { min: 1, max: 200 });
      const buildingId = requireInt(body.building_id, "building_id");
      const sessionId = requireInt(body.session_id, "session_id");
      const sheetName = String(body.sheet_name || "").trim();

      if (field === "head_name") {
        await cascadeHeadNameUpdate(sql, buildingId, val);
      } else if (field === "center_subtitle") {
        await sql`
          UPDATE proctor_assignments
          SET center_subtitle = ${val}
          WHERE building_id = ${buildingId} AND session_id = ${sessionId} AND source_sheet = ${sheetName} AND status = 'ACTIVE'
        `;
      } else if (field === "sheet_name") {
        await sql`
          UPDATE rooms
          SET floor_label = ${val}
          WHERE building_id = ${buildingId} AND floor_label = ${sheetName}
        `;
        await sql`
          UPDATE proctor_assignments
          SET source_sheet = ${val}
          WHERE building_id = ${buildingId} AND session_id = ${sessionId} AND source_sheet = ${sheetName} AND status = 'ACTIVE'
        `;
      } else if (field === "exam_date") {
        const iso = parseExamDate(val);
        await sql`UPDATE examination_sessions SET exam_date = ${iso} WHERE id = ${sessionId}`;
      } else if (field === "est_type") {
        await sql`UPDATE examination_sessions SET est_type = ${val.slice(0, 20)} WHERE id = ${sessionId}`;
      } else {
        return jsonResponse({ error: "Unsupported meta_field" }, 400);
      }
      return jsonResponse({ ok: true, meta_field: field });
    }

    // Case B: Drag-and-drop row reordering within a sheet
    if (Array.isArray(body.reorder_assignment_ids)) {
      const buildingId = requireInt(body.building_id, "building_id");
      const sessionId = requireInt(body.session_id, "session_id");
      const ids = body.reorder_assignment_ids.map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0);
      if (ids.length > 0) {
        const soRows = await sql`
          SELECT COALESCE(MIN(sheet_order), 1)::int AS so
          FROM proctor_assignments
          WHERE id = ANY(${intArrayLiteral(ids)}::int[])
            AND building_id = ${buildingId}
            AND session_id = ${sessionId}
            AND status = 'ACTIVE'
        `;
        const sheetOrder = soRows[0]?.so || 1;
        const payloadRows = ids.map((id, idx) => ({ id, ord: idx + 1 }));
        await sql`
          UPDATE proctor_assignments pa
          SET row_order = x.ord,
              sheet_order = ${sheetOrder}
          FROM jsonb_to_recordset(${JSON.stringify(payloadRows)}::jsonb) AS x(id int, ord int)
          WHERE pa.id = x.id
            AND pa.building_id = ${buildingId}
            AND pa.session_id = ${sessionId}
            AND pa.status = 'ACTIVE'
        `;
      }
      return jsonResponse({ ok: true, reordered: ids.length });
    }

    // Case C: Row edit
    const assignmentId = requireInt(body.assignment_id, "assignment_id");
    const fullName = requireText(body.name, "name", { min: 2, max: 160 });
    const ptype = String(body.ptype || "Proctor").trim().slice(0, 80) || "Proctor";
    const roomNum = requireText(body.room, "room", { min: 1, max: 80 });
    const ipep = String(body.ipep || "").trim().slice(0, 20) || null;
    const mob = normalizeEgyptianMobile(body.mobile || "");

    const existing = await sql`
      SELECT pa.id, pa.proctor_id, pa.building_id, pa.session_id, pa.senior_proctor_id,
             r.floor_label, r.room_category
      FROM proctor_assignments pa
      JOIN rooms r ON r.id = pa.room_id
      WHERE pa.id = ${assignmentId}
      LIMIT 1
    `;
    if (existing.length === 0) return jsonResponse({ error: "Assignment not found" }, 404);
    const cur = existing[0];

    await sql`
      UPDATE proctors
      SET full_name = ${fullName},
          normalized_name = ${normalizeName(fullName)},
          mobile_raw = ${body.mobile || null},
          mobile_normalized = ${mob.primary},
          mobile_secondary = ${mob.secondary},
          mobile_status = ${mob.status},
          default_role_type = ${ptype},
          affiliation_type = ${ipep}
      WHERE id = ${cur.proctor_id}
    `;

    const sheetName = cur.floor_label || "Sheet";
    const newRoomId = await ensureRoomForSheet(
      sql,
      cur.building_id,
      roomNum,
      sheetName,
      ptype,
      cur.room_category === "ASSN_ROOM",
    );

    await sql`
      UPDATE proctor_assignments
      SET room_id = ${newRoomId},
          role_in_room = ${ptype},
          affiliation_type = ${ipep}
      WHERE id = ${assignmentId}
    `;

    if (cur.senior_proctor_id) {
      await sql`
        INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active)
        SELECT ${cur.session_id}, ${cur.building_id}, ${newRoomId}, ${cur.senior_proctor_id}, TRUE
        WHERE NOT EXISTS (
          SELECT 1 FROM senior_room_assignments
          WHERE session_id = ${cur.session_id} AND room_id = ${newRoomId} AND senior_proctor_id = ${cur.senior_proctor_id} AND is_active = TRUE
        )
      `;
    }

    // Smart Head Cascade: editing a Head row updates Head of Building across the entire building
    if (ptype.toLowerCase() === "head") {
      await cascadeHeadNameUpdate(sql, cur.building_id, fullName, mob.primary);
    }

    return jsonResponse({ ok: true, assignment_id: assignmentId });
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * POST /api/print-sheets
 * Add a new row to a sheet and persist to PostgreSQL.
 */
export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);
    const buildingId = requireInt(body.building_id, "building_id");
    const sessionId = requireInt(body.session_id, "session_id");
    const sheetName = requireText(body.sheet_name, "sheet_name", { min: 1, max: 120 });
    const fullName = requireText(body.name, "name", { min: 2, max: 160 });
    const ptype = String(body.ptype || "Proctor").trim().slice(0, 80) || "Proctor";
    const roomNum = requireText(body.room, "room", { min: 1, max: 80 });
    const ipep = String(body.ipep || "").trim().slice(0, 20) || null;
    const seniorId = body.senior_id ? Number(body.senior_id) : null;
    const insertAfterAssignmentId =
      body.insert_after_assignment_id !== undefined && body.insert_after_assignment_id !== null
        ? Number(body.insert_after_assignment_id)
        : null;
    const insertAfterOrder = body.insert_after_order !== undefined && body.insert_after_order !== null
      ? Number(body.insert_after_order)
      : null;
    const mob = normalizeEgyptianMobile(body.mobile || "");
    const normName = normalizeName(fullName);

    const existingRows = await sql`
      SELECT pa.id, pa.sheet_order, pa.row_order
      FROM proctor_assignments pa
      JOIN rooms r ON r.id = pa.room_id
      JOIN examination_sessions es ON es.id = pa.session_id
      WHERE pa.building_id = ${buildingId}
        AND pa.session_id = ${sessionId}
        AND COALESCE(NULLIF(r.floor_label, ''), es.session_code) = ${sheetName}
        AND pa.status = 'ACTIVE'
      ORDER BY pa.sheet_order ASC, pa.row_order ASC, pa.id ASC
    `;
    const sheetOrder = Number(existingRows[0]?.sheet_order) || 1;

    let insertPos = existingRows.length;
    if (insertAfterAssignmentId === 0) {
      insertPos = 0;
    } else if (insertAfterAssignmentId && Number.isFinite(insertAfterAssignmentId)) {
      const foundIdx = existingRows.findIndex((r) => Number(r.id) === insertAfterAssignmentId);
      if (foundIdx >= 0) insertPos = foundIdx + 1;
    } else if (insertAfterOrder !== null && Number.isFinite(insertAfterOrder)) {
      insertPos = Math.max(0, Math.min(existingRows.length, insertAfterOrder));
    }

    for (let i = 0; i < existingRows.length; i++) {
      const desiredOrder = i < insertPos ? i + 1 : i + 2;
      if (Number(existingRows[i].row_order) !== desiredOrder || Number(existingRows[i].sheet_order) !== sheetOrder) {
        await sql`
          UPDATE proctor_assignments
          SET row_order = ${desiredOrder}, sheet_order = ${sheetOrder}
          WHERE id = ${existingRows[i].id}
        `;
      }
    }
    const newRowOrder = insertPos + 1;

    let proctorRows = await sql`
      SELECT id FROM proctors WHERE normalized_name = ${normName} AND is_active = TRUE LIMIT 1
    `;
    let proctorId;
    if (proctorRows.length === 0) {
      const pIns = await sql`
        INSERT INTO proctors (full_name, normalized_name, mobile_raw, mobile_normalized, mobile_secondary, mobile_status, default_role_type, affiliation_type)
        VALUES (${fullName}, ${normName}, ${body.mobile || null}, ${mob.primary}, ${mob.secondary}, ${mob.status}, ${ptype}, ${ipep})
        RETURNING id
      `;
      proctorId = pIns[0].id;
    } else {
      proctorId = proctorRows[0].id;
    }

    const roomId = await ensureRoomForSheet(
      sql,
      buildingId,
      roomNum,
      sheetName,
      ptype,
      sheetName.toLowerCase().includes("assn"),
    );

    const ins = await sql`
      INSERT INTO proctor_assignments (
        session_id, building_id, room_id, proctor_id, senior_proctor_id,
        role_in_room, affiliation_type, source_file, source_sheet, sheet_order, row_order, status, created_by_user_id
      ) VALUES (
        ${sessionId}, ${buildingId}, ${roomId}, ${proctorId}, ${seniorId},
        ${ptype}, ${ipep}, 'MANUAL_PRINT_SHEET', ${sheetName}, ${sheetOrder}, ${newRowOrder}, 'ACTIVE', ${user.id}
      )
      RETURNING id
    `;

    if (seniorId) {
      await sql`
        INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active, assigned_by_user_id)
        SELECT ${sessionId}, ${buildingId}, ${roomId}, ${seniorId}, TRUE, ${user.id}
        WHERE NOT EXISTS (
          SELECT 1 FROM senior_room_assignments
          WHERE session_id = ${sessionId} AND room_id = ${roomId} AND senior_proctor_id = ${seniorId} AND is_active = TRUE
        )
      `;
    }

    return jsonResponse({ ok: true, assignment_id: ins[0].id }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

/**
 * DELETE /api/print-sheets
 * Remove (cancel) a row from the paper register in PostgreSQL.
 */
export async function onRequestDelete({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);
    const assignmentId = requireInt(body.assignment_id, "assignment_id");

    const updated = await sql`
      UPDATE proctor_assignments
      SET status = 'REMOVED'
      WHERE id = ${assignmentId} AND status = 'ACTIVE'
      RETURNING id
    `;
    if (updated.length === 0) return jsonResponse({ error: "Assignment not found" }, 404);
    return jsonResponse({ ok: true, assignment_id: assignmentId });
  } catch (err) {
    return errorResponse(err);
  }
}

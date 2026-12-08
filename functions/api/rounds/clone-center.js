import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { logAudit } from "../../../lib/services.mjs";

const BLANK_DATE_SENTINEL = "1900-01-01";

/**
 * POST /api/rounds/clone-center
 * Copies a building's sheet/room structure from a source round into a target round.
 * By default clears proctor names & mobiles and leaves exam dates blank (1900-01-01 sentinel).
 */
export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);

    const sourceExamId = requireInt(body.source_examination_id, "source_examination_id");
    const targetExamId = requireInt(body.target_examination_id, "target_examination_id");
    const buildingId = requireInt(body.building_id, "building_id");
    if (sourceExamId === targetExamId) {
      return jsonResponse({ error: "Source and target rounds must be different" }, 400);
    }

    const clearNamesAndPhones = body.clear_names_and_phones !== false;
    const keepHeadAndSeniors = Boolean(body.keep_head_and_seniors);
    const rawDate = String(body.exam_date || "").trim();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : BLANK_DATE_SENTINEL;

    const [srcExam] = await sql`SELECT id, name FROM examinations WHERE id = ${sourceExamId} LIMIT 1`;
    const [tgtExam] = await sql`SELECT id, name FROM examinations WHERE id = ${targetExamId} LIMIT 1`;
    const [building] = await sql`SELECT id, name FROM buildings WHERE id = ${buildingId} AND is_active = TRUE LIMIT 1`;
    if (!srcExam || !tgtExam || !building) {
      return jsonResponse({ error: "Round or center not found" }, 404);
    }

    const existing = await sql`
      SELECT COUNT(*)::int AS c
      FROM proctor_assignments pa
      JOIN examination_sessions es ON es.id = pa.session_id
      WHERE es.examination_id = ${targetExamId}
        AND pa.building_id = ${buildingId}
        AND pa.status = 'ACTIVE'
    `;
    if ((existing[0]?.c || 0) > 0) {
      return jsonResponse(
        { error: `${building.name} already has ${existing[0].c} rows in ${tgtExam.name}` },
        409,
      );
    }

    const sourceRows = await sql`
      SELECT pa.id AS assignment_id, pa.session_id, pa.room_id, pa.proctor_id,
             pa.senior_proctor_id, pa.role_in_room, pa.affiliation_type,
             pa.sheet_order, pa.row_order, pa.center_subtitle,
             es.session_code, es.session_name, es.est_type, es.start_time, es.end_time,
             p.full_name, p.normalized_name, p.mobile_raw, p.mobile_normalized,
             p.default_role_type
      FROM proctor_assignments pa
      JOIN examination_sessions es ON es.id = pa.session_id
      JOIN proctors p ON p.id = pa.proctor_id
      WHERE es.examination_id = ${sourceExamId}
        AND pa.building_id = ${buildingId}
        AND pa.status = 'ACTIVE'
      ORDER BY pa.sheet_order ASC, es.id ASC, pa.row_order ASC, pa.id ASC
    `;

    if (sourceRows.length === 0) {
      return jsonResponse({ error: `No active roster rows found for ${building.name} in ${srcExam.name}` }, 404);
    }

    // Create/find matching sessions in target round
    const targetSessionBySourceId = new Map();
    for (const r of sourceRows) {
      if (targetSessionBySourceId.has(r.session_id)) continue;
      const upserted = await sql`
        INSERT INTO examination_sessions (
          examination_id, session_code, session_name, exam_date, est_type, start_time, end_time, status
        )
        VALUES (
          ${targetExamId}, ${r.session_code}, ${r.session_name}, ${targetDate}::date,
          ${r.est_type}, ${r.start_time || null}, ${r.end_time || null}, 'SCHEDULED'
        )
        ON CONFLICT (examination_id, exam_date, session_code) DO UPDATE SET
          session_name = EXCLUDED.session_name,
          est_type = EXCLUDED.est_type
        RETURNING id
      `;
      targetSessionBySourceId.set(r.session_id, upserted[0].id);
    }

    let clonedRows = 0;
    const seenSeniorRooms = new Set();

    for (const r of sourceRows) {
      const targetSessionId = targetSessionBySourceId.get(r.session_id);
      const isSupervisor = ["head", "senior", "co-senior"].includes(
        String(r.role_in_room || "").trim().toLowerCase(),
      );
      const keepPerson = !clearNamesAndPhones || (keepHeadAndSeniors && isSupervisor);

      let targetProctorId = r.proctor_id;
      if (!keepPerson) {
        const insP = await sql`
          INSERT INTO proctors (
            full_name, normalized_name, mobile_raw, mobile_normalized, mobile_status,
            default_role_type, affiliation_type, is_active
          )
          VALUES (
            '', '', NULL, NULL, 'MISSING',
            ${r.default_role_type || r.role_in_room || 'Proctor'},
            ${r.affiliation_type || null}, TRUE
          )
          RETURNING id
        `;
        targetProctorId = insP[0].id;
      }

      const targetSeniorId = keepHeadAndSeniors ? (r.senior_proctor_id || null) : null;
      await sql`
        INSERT INTO proctor_assignments (
          session_id, building_id, room_id, proctor_id, senior_proctor_id,
          role_in_room, affiliation_type, source_type, status,
          sheet_order, row_order, center_subtitle
        )
        VALUES (
          ${targetSessionId}, ${buildingId}, ${r.room_id}, ${targetProctorId}, ${targetSeniorId},
          ${r.role_in_room || 'Proctor'}, ${r.affiliation_type || null}, 'CLONED_ROUND', 'ACTIVE',
          ${r.sheet_order || 1}, ${r.row_order || 1}, ${r.center_subtitle || null}
        )
        ON CONFLICT (session_id, proctor_id) DO NOTHING
      `;

      if (keepHeadAndSeniors && targetSeniorId) {
        const srKey = `${targetSessionId}|${r.room_id}|${targetSeniorId}`;
        if (!seenSeniorRooms.has(srKey)) {
          seenSeniorRooms.add(srKey);
          await sql`
            INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active)
            VALUES (${targetSessionId}, ${buildingId}, ${r.room_id}, ${targetSeniorId}, TRUE)
            ON CONFLICT (session_id, room_id, senior_proctor_id) DO UPDATE SET is_active = TRUE
          `;
        }
      }
      clonedRows++;
    }

    await logAudit(
      sql,
      user.id,
      user.role,
      "CLONE_CENTER_TO_ROUND",
      "BUILDING",
      buildingId,
      {
        source_examination_id: sourceExamId,
        target_examination_id: targetExamId,
        clear_names_and_phones: clearNamesAndPhones,
        keep_head_and_seniors: keepHeadAndSeniors,
        exam_date: rawDate || null,
        cloned_rows: clonedRows,
      },
      null,
    );

    return jsonResponse({
      ok: true,
      building_name: building.name,
      target_round_name: tgtExam.name,
      cloned_rows: clonedRows,
      sessions_created: targetSessionBySourceId.size,
    }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

import { getEnvValue, getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireUser } from "../../lib/http.mjs";
import { ensureBoardShortLinks, issueSeniorBoardToken } from "../../lib/security.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"] });
    const url = new URL(request.url);
    const examIdParam = Number(url.searchParams.get("examination_id")) || null;

    const buildings = await sql`
      SELECT id, code, name, head_of_building_name
      FROM buildings
      WHERE is_active = TRUE
        AND (${examIdParam}::int IS NULL OR EXISTS (
          SELECT 1 FROM proctor_assignments pa
          JOIN examination_sessions es ON es.id = pa.session_id
          WHERE pa.building_id = buildings.id AND pa.status = 'ACTIVE' AND es.examination_id = ${examIdParam}::int
        ))
      ORDER BY name ASC
    `;

    const controlRooms = await sql`
      SELECT DISTINCT ON (r.building_id, r.room_number)
             r.id AS room_id, r.building_id, r.room_number, r.floor_label, r.room_category
      FROM rooms r
      WHERE r.is_active = TRUE
        AND r.room_category = 'CONTROL_ROOM'
        AND EXISTS (
          SELECT 1 FROM proctor_assignments pa
          JOIN examination_sessions es ON es.id = pa.session_id
          WHERE pa.room_id = r.id AND pa.status = 'ACTIVE'
            AND (${examIdParam}::int IS NULL OR es.examination_id = ${examIdParam}::int)
        )
      ORDER BY r.building_id, r.room_number, r.id ASC
    `;

    const assignments = await sql`
      SELECT DISTINCT ON (sp.id, es.id, r.id)
             b.id AS building_id, b.name AS building_name, b.head_of_building_name,
             sp.id AS senior_id, sp.full_name AS senior_name, sp.normalized_name,
             sp.is_head_of_building, sp.mobile_normalized,
             u.username, u.is_active AS user_active,
             es.id AS session_id, es.session_code, es.session_name, es.exam_date::text AS exam_date,
             r.id AS room_id, r.room_number, r.floor_label, r.room_category,
             a.status AS attendance_status,
             q.token_text AS qr_token,
             pa_cnt.proctor_count
      FROM senior_room_assignments sra
      JOIN senior_proctors sp ON sp.id = sra.senior_proctor_id
      JOIN users u ON u.id = sp.user_id
      JOIN rooms r ON r.id = sra.room_id
      JOIN buildings b ON b.id = r.building_id
      JOIN examination_sessions es ON es.id = sra.session_id
      JOIN LATERAL (
        SELECT COUNT(*)::int AS proctor_count
        FROM proctor_assignments pa
        WHERE pa.session_id = sra.session_id AND pa.room_id = r.id AND pa.status = 'ACTIVE'
      ) pa_cnt ON pa_cnt.proctor_count > 0
      LEFT JOIN attendance_sessions a ON a.session_id = sra.session_id AND a.room_id = r.id
      LEFT JOIN LATERAL (
        SELECT q1.token_text FROM qr_tokens q1
        WHERE q1.attendance_session_id = a.id AND q1.is_revoked = FALSE AND q1.expires_at > NOW()
        ORDER BY q1.issued_at DESC LIMIT 1
      ) q ON TRUE
      WHERE sra.is_active = TRUE AND sp.is_active = TRUE AND r.is_active = TRUE AND b.is_active = TRUE
        AND (${examIdParam}::int IS NULL OR es.examination_id = ${examIdParam}::int)
      ORDER BY sp.id, es.id, r.id, b.name ASC, sp.is_head_of_building DESC, sp.full_name ASC, es.exam_date DESC, r.room_number ASC
    `;

    const allSeniors = await sql`
      SELECT sp.id AS senior_id, sp.full_name, sp.normalized_name, sp.is_head_of_building,
             sp.mobile_normalized, u.username, u.is_active AS user_active
      FROM senior_proctors sp
      JOIN users u ON u.id = sp.user_id
      WHERE sp.is_active = TRUE
        AND (
          (${examIdParam}::int IS NULL AND EXISTS (SELECT 1 FROM buildings b WHERE b.is_active = TRUE AND b.head_senior_proctor_id = sp.id))
          OR EXISTS (
            SELECT 1 FROM senior_room_assignments sra
            JOIN examination_sessions es ON es.id = sra.session_id
            JOIN proctor_assignments pa ON pa.session_id = sra.session_id AND pa.room_id = sra.room_id AND pa.status = 'ACTIVE'
            WHERE sra.senior_proctor_id = sp.id AND sra.is_active = TRUE
              AND (${examIdParam}::int IS NULL OR es.examination_id = ${examIdParam}::int)
          )
        )
      ORDER BY sp.full_name ASC
    `;

    const tokenEntries = await Promise.all(
      allSeniors.map(async (s) => [s.senior_id, await issueSeniorBoardToken(s.senior_id, env)]),
    );
    const boardTokenBySeniorId = new Map(tokenEntries);

    const shortCodeMap = await ensureBoardShortLinks(
      sql,
      env,
      allSeniors.map((s) => ({ seniorProctorId: s.senior_id, sessionId: null, sheetName: null })),
    );

    const seniorsWithTokens = allSeniors.map((s) => ({
      ...s,
      board_token: boardTokenBySeniorId.get(s.senior_id) || null,
      short_code: shortCodeMap.get(`${s.senior_id}|0|`) || null,
    }));

    const assignmentsWithTokens = assignments.map((a) => ({
      ...a,
      board_token: boardTokenBySeniorId.get(a.senior_id) || null,
      short_code: shortCodeMap.get(`${a.senior_id}|0|`) || null,
    }));

    return jsonResponse({
      default_senior_password: getEnvValue(env, "EST_DEFAULT_SENIOR_PASS", "Senior@2026"),
      buildings,
      control_rooms: controlRooms,
      assignments: assignmentsWithTokens,
      seniors: seniorsWithTokens,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

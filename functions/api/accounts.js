import { getEnvValue, getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireUser } from "../../lib/http.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"] });

    const buildings = await sql`
      SELECT id, code, name, head_of_building_name
      FROM buildings
      WHERE is_active = TRUE
      ORDER BY name ASC
    `;

    const controlRooms = await sql`
      SELECT id AS room_id, building_id, room_number, floor_label, room_category
      FROM rooms
      WHERE is_active = TRUE AND room_category = 'CONTROL_ROOM'
      ORDER BY building_id, room_number
    `;

    const assignments = await sql`
      SELECT b.id AS building_id, b.name AS building_name, b.head_of_building_name,
             sp.id AS senior_id, sp.full_name AS senior_name, sp.normalized_name,
             sp.is_head_of_building, sp.mobile_normalized,
             u.username, u.is_active AS user_active,
             es.id AS session_id, es.session_code, es.session_name, es.exam_date::text AS exam_date,
             r.id AS room_id, r.room_number, r.floor_label, r.room_category
      FROM senior_room_assignments sra
      JOIN senior_proctors sp ON sp.id = sra.senior_proctor_id
      JOIN users u ON u.id = sp.user_id
      JOIN rooms r ON r.id = sra.room_id
      JOIN buildings b ON b.id = r.building_id
      JOIN examination_sessions es ON es.id = sra.session_id
      WHERE sra.is_active = TRUE AND sp.is_active = TRUE
      ORDER BY b.name ASC, sp.is_head_of_building DESC, sp.full_name ASC, es.exam_date DESC, r.room_number ASC
    `;

    const allSeniors = await sql`
      SELECT sp.id AS senior_id, sp.full_name, sp.normalized_name, sp.is_head_of_building,
             sp.mobile_normalized, u.username, u.is_active AS user_active
      FROM senior_proctors sp
      JOIN users u ON u.id = sp.user_id
      WHERE sp.is_active = TRUE
      ORDER BY sp.full_name ASC
    `;

    return jsonResponse({
      default_senior_password: getEnvValue(env, "EST_DEFAULT_SENIOR_PASS", "Senior@2026"),
      buildings,
      control_rooms: controlRooms,
      assignments,
      seniors: allSeniors,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

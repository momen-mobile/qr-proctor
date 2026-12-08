import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireUser } from "../../lib/http.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql);

    const examinations = await sql`
      SELECT id, code, name, round_label, start_date::text AS start_date,
             end_date::text AS end_date, status
      FROM examinations
      ORDER BY start_date DESC, id DESC
    `;

    let sessions;
    if (user.role === "SENIOR" && user.senior_proctor_id) {
      sessions = await sql`
        SELECT es.id, es.examination_id, es.session_code, es.session_name,
               es.exam_date::text AS exam_date, es.est_type, es.status,
               ex.name AS examination_name,
               COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
        FROM examination_sessions es
        JOIN examinations ex ON ex.id = es.examination_id
        LEFT JOIN proctor_assignments pa ON pa.session_id = es.id
        WHERE EXISTS (
          SELECT 1 FROM senior_room_assignments sra
          WHERE sra.session_id = es.id
            AND sra.senior_proctor_id = ${user.senior_proctor_id}
            AND sra.is_active = TRUE
        )
        GROUP BY es.id, ex.name
        HAVING COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE') > 0
        ORDER BY COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE') DESC, es.exam_date ASC, es.id ASC
      `;
    } else {
      sessions = await sql`
        SELECT es.id, es.examination_id, es.session_code, es.session_name,
               es.exam_date::text AS exam_date, es.est_type, es.status,
               ex.name AS examination_name,
               COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
        FROM examination_sessions es
        JOIN examinations ex ON ex.id = es.examination_id
        LEFT JOIN proctor_assignments pa ON pa.session_id = es.id
        GROUP BY es.id, ex.name
        HAVING COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE') > 0
        ORDER BY COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE') DESC, es.exam_date ASC, es.id ASC
      `;
    }

    let buildings;
    if (user.role === "SENIOR" && user.senior_proctor_id) {
      buildings = await sql`
        SELECT b.id, b.code, b.name, b.head_of_building_name,
               COUNT(r.id) FILTER (WHERE r.is_active = TRUE)::int AS room_count
        FROM buildings b
        JOIN rooms r ON r.building_id = b.id
        WHERE b.is_active = TRUE AND EXISTS (
          SELECT 1 FROM senior_room_assignments sra
          WHERE sra.room_id = r.id
            AND sra.senior_proctor_id = ${user.senior_proctor_id}
            AND sra.is_active = TRUE
        )
        GROUP BY b.id
        ORDER BY b.name
      `;
    } else {
      buildings = await sql`
        SELECT b.id, b.code, b.name, b.head_of_building_name,
               COUNT(r.id) FILTER (WHERE r.is_active = TRUE)::int AS room_count
        FROM buildings b
        LEFT JOIN rooms r ON r.building_id = b.id
        WHERE b.is_active = TRUE
        GROUP BY b.id
        ORDER BY b.name
      `;
    }

    let rooms;
    if (user.role === "SENIOR") {
      if (!user.senior_proctor_id) {
        rooms = [];
      } else {
        rooms = await sql`
          SELECT r.id, r.building_id, b.name AS building_name, r.room_number,
                 r.floor_label, r.room_category,
                 COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
          FROM rooms r
          JOIN buildings b ON b.id = r.building_id
          LEFT JOIN proctor_assignments pa ON pa.room_id = r.id
          JOIN (
            SELECT DISTINCT room_id
            FROM senior_room_assignments
            WHERE senior_proctor_id = ${user.senior_proctor_id} AND is_active = TRUE
          ) sra ON sra.room_id = r.id
          WHERE r.is_active = TRUE
          GROUP BY r.id, b.name
          ORDER BY b.name, r.room_number
        `;
      }
    } else {
      rooms = await sql`
        SELECT r.id, r.building_id, b.name AS building_name, r.room_number,
               r.floor_label, r.room_category,
               COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
        FROM rooms r
        JOIN buildings b ON b.id = r.building_id
        LEFT JOIN proctor_assignments pa ON pa.room_id = r.id
        WHERE r.is_active = TRUE
        GROUP BY r.id, b.name
        ORDER BY b.name, r.room_number
      `;
    }

    let seniors;
    if (user.role === "SENIOR" && user.senior_proctor_id) {
      seniors = await sql`
        SELECT sp.id, sp.full_name, sp.mobile_normalized, sp.is_head_of_building,
               sp.user_id, u.username
        FROM senior_proctors sp
        LEFT JOIN users u ON u.id = sp.user_id
        WHERE sp.is_active = TRUE AND sp.id = ${user.senior_proctor_id}
        ORDER BY sp.full_name
      `;
    } else {
      seniors = await sql`
        SELECT sp.id, sp.full_name, sp.mobile_normalized, sp.is_head_of_building,
               sp.user_id, u.username
        FROM senior_proctors sp
        LEFT JOIN users u ON u.id = sp.user_id
        WHERE sp.is_active = TRUE
        ORDER BY sp.full_name
      `;
    }

    let proctors;
    if (user.role === "SENIOR" && user.senior_proctor_id) {
      proctors = await sql`
        SELECT DISTINCT p.id, p.full_name, p.employee_id, p.mobile_normalized,
               p.mobile_status, p.default_role_type, p.affiliation_type
        FROM proctors p
        JOIN proctor_assignments pa ON pa.proctor_id = p.id AND pa.status = 'ACTIVE'
        JOIN senior_room_assignments sra
          ON sra.session_id = pa.session_id
         AND sra.room_id = pa.room_id
         AND sra.senior_proctor_id = ${user.senior_proctor_id}
         AND sra.is_active = TRUE
        WHERE p.is_active = TRUE
        ORDER BY p.full_name
      `;
    } else {
      proctors = await sql`
        SELECT id, full_name, employee_id, mobile_normalized, mobile_status,
               default_role_type, affiliation_type
        FROM proctors
        WHERE is_active = TRUE
        ORDER BY full_name
      `;
    }

    const seniorAssignments =
      user.role === "SENIOR" && user.senior_proctor_id
        ? await sql`
            SELECT session_id, room_id
            FROM senior_room_assignments
            WHERE senior_proctor_id = ${user.senior_proctor_id} AND is_active = TRUE
          `
        : [];

    const sessionRooms =
      user.role === "ADMIN"
        ? await sql`
            SELECT DISTINCT session_id, room_id
            FROM proctor_assignments
            WHERE status = 'ACTIVE'
          `
        : [];

    return jsonResponse({
      examinations,
      sessions,
      buildings,
      rooms,
      seniors,
      proctors,
      senior_assignments: seniorAssignments,
      session_rooms: sessionRooms,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        senior_proctor_id: user.senior_proctor_id || null,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}


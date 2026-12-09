import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { getRoomDashboardState, logAudit, verifySeniorRoomAccess } from "../../../lib/services.mjs";

/**
 * POST /api/attendance/departure
 * Mark or undo proctor departure (sign-out) from Room Attendance.
 * Body: { session_id, room_id, proctor_id, action: "DEPART" | "RESET_DEPART" }
 */
export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const sessionId = requireInt(body.session_id, "session_id");
    const roomId = requireInt(body.room_id, "room_id");
    const proctorId = requireInt(body.proctor_id, "proctor_id");
    const action = String(body.action || "DEPART").trim().toUpperCase();
    if (!["DEPART", "RESET_DEPART"].includes(action)) {
      return jsonResponse({ error: "Invalid departure action" }, 400);
    }

    let seniorProctorId = null;
    if (user.role === "SENIOR") {
      seniorProctorId = await verifySeniorRoomAccess(sql, user, sessionId, roomId);
    } else {
      const spRows = await sql`
        SELECT senior_proctor_id FROM senior_room_assignments
        WHERE session_id = ${sessionId} AND room_id = ${roomId} AND is_active = TRUE
        LIMIT 1
      `;
      seniorProctorId = spRows[0]?.senior_proctor_id || null;
    }

    const assignRows = await sql`
      SELECT id, building_id FROM proctor_assignments
      WHERE session_id = ${sessionId} AND room_id = ${roomId} AND proctor_id = ${proctorId} AND status = 'ACTIVE'
      LIMIT 1
    `;
    if (assignRows.length === 0) {
      return jsonResponse({ error: "Proctor assignment not found in this room" }, 404);
    }
    const { id: assignmentId, building_id: buildingId } = assignRows[0];

    const attRows = await sql`
      INSERT INTO attendance_sessions (session_id, building_id, room_id, senior_proctor_id, opened_by_user_id, status, opened_at)
      VALUES (${sessionId}, ${buildingId}, ${roomId}, ${seniorProctorId}, ${user.id}, 'OPEN', NOW())
      ON CONFLICT (session_id, room_id) DO UPDATE SET
        senior_proctor_id = COALESCE(attendance_sessions.senior_proctor_id, EXCLUDED.senior_proctor_id)
      RETURNING id
    `;
    const attSessionId = attRows[0].id;

    if (action === "DEPART") {
      await sql`
        INSERT INTO attendance_records (
          attendance_session_id, session_id, building_id, room_id, proctor_id, assignment_id,
          status, approval_method, request_timestamp, approved_by_user_id, approving_senior_id, approval_timestamp,
          departure_status, departure_timestamp, departure_by_user_id, departure_by_senior_id
        ) VALUES (
          ${attSessionId}, ${sessionId}, ${buildingId}, ${roomId}, ${proctorId}, ${assignmentId},
          'PRESENT_APPROVED', 'MANUAL_DEPARTURE', NOW(), ${user.id}, ${seniorProctorId}, NOW(),
          'DEPARTED', NOW(), ${user.id}, ${seniorProctorId}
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
          departure_by_user_id = ${user.id},
          departure_by_senior_id = ${seniorProctorId}
      `;
    } else {
      await sql`
        UPDATE attendance_records
        SET departure_status = 'NOT_DEPARTED',
            departure_timestamp = NULL,
            departure_by_user_id = NULL,
            departure_by_senior_id = NULL
        WHERE session_id = ${sessionId} AND proctor_id = ${proctorId}
      `;
    }

    await logAudit(
      sql,
      user.id,
      user.role,
      action === "DEPART" ? "MARK_DEPARTURE" : "UNDO_DEPARTURE",
      "PROCTOR",
      proctorId,
      { session_id: sessionId, room_id: roomId },
      getClientIp(request),
    );

    const dashboard = await getRoomDashboardState(sql, sessionId, roomId);
    return jsonResponse({ ok: true, dashboard });
  } catch (err) {
    return errorResponse(err);
  }
}

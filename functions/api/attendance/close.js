import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { closeRoomAttendance } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const attendanceSessionId = requireInt(body.attendance_session_id, "attendance_session_id");
    const closingNotes = String(body.closing_notes || "").trim().slice(0, 2000);

    const state = await closeRoomAttendance(
      sql,
      user,
      attendanceSessionId,
      closingNotes,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, state });
  } catch (err) {
    return errorResponse(err);
  }
}

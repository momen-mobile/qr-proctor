import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { refreshRoomQr } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const attendanceSessionId = requireInt(body.attendance_session_id, "attendance_session_id");
    const qr = await refreshRoomQr(sql, env, user, attendanceSessionId);
    return jsonResponse({ status: "OPEN", qr });
  } catch (err) {
    return errorResponse(err);
  }
}

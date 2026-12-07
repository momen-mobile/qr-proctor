import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { startRoomAttendance } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const sessionId = requireInt(body.session_id, "session_id");
    const roomId = requireInt(body.room_id, "room_id");
    const rotation = Math.max(30, Math.min(60, Number(body.rotation_seconds) || 45));

    const result = await startRoomAttendance(
      sql,
      env,
      user,
      sessionId,
      roomId,
      rotation,
      getClientIp(request),
    );
    return jsonResponse(result);
  } catch (err) {
    return errorResponse(err);
  }
}

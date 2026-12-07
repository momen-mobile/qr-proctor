import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { dynamicReassignProctor } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });
    const body = await readJson(request);
    const sessionId = requireInt(body.session_id, "session_id");
    const proctorId = requireInt(body.proctor_id, "proctor_id");
    const newRoomId = requireInt(body.new_room_id, "new_room_id");
    const roleInRoom = String(body.role_in_room || "Proctor").trim().slice(0, 80);
    const reason = String(body.reason || "Dynamic adjustment").trim().slice(0, 500);

    const result = await dynamicReassignProctor(
      sql,
      user,
      sessionId,
      proctorId,
      newRoomId,
      roleInRoom,
      reason,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}

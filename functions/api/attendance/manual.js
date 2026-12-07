import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireText, requireUser } from "../../../lib/http.mjs";
import { recordManualAttendance } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const sessionId = requireInt(body.session_id, "session_id");
    const roomId = requireInt(body.room_id, "room_id");
    const proctorId = requireInt(body.proctor_id, "proctor_id");
    const reason = requireText(body.reason, "reason", { min: 3, max: 500 });
    const notes = String(body.notes || "").trim().slice(0, 1000);

    const record = await recordManualAttendance(
      sql,
      user,
      sessionId,
      roomId,
      proctorId,
      reason,
      notes,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, record });
  } catch (err) {
    return errorResponse(err);
  }
}

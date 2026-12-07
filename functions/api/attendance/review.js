import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { reviewAttendanceRequest } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const recordId = requireInt(body.record_id, "record_id");
    const decision = String(body.decision || "").toUpperCase();
    const reason = String(body.reason || "").trim();
    const notes = String(body.notes || "").trim();

    const record = await reviewAttendanceRequest(
      sql,
      user,
      recordId,
      decision,
      reason,
      notes,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, record });
  } catch (err) {
    return errorResponse(err);
  }
}

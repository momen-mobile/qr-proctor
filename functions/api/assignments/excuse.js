import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { excuseAndReplaceProctor } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });
    const body = await readJson(request);
    const assignmentId = requireInt(body.assignment_id, "assignment_id");
    const replacementProctorId = requireInt(body.replacement_proctor_id, "replacement_proctor_id");
    const reason = String(body.reason || "").trim().slice(0, 400);

    const result = await excuseAndReplaceProctor(
      sql,
      user,
      assignmentId,
      replacementProctorId,
      reason,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}

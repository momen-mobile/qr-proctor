import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { approveReplacementRequest } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });
    const body = await readJson(request);
    const replacementRequestId = requireInt(body.replacement_request_id, "replacement_request_id");
    const replacementProctorId = requireInt(body.replacement_proctor_id, "replacement_proctor_id");
    const resolutionNotes = String(body.resolution_notes || "").trim().slice(0, 1000);

    const result = await approveReplacementRequest(
      sql,
      user,
      replacementRequestId,
      replacementProctorId,
      resolutionNotes,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}

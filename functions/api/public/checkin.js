import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, readJson, requireInt, requireText } from "../../../lib/http.mjs";
import { getProctorCheckinContext, submitProctorCheckinRequest } from "../../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const token = String(url.searchParams.get("token") || "").trim();
    if (!token) return jsonResponse({ valid: false, error_code: "MISSING_QR_TOKEN" }, 400);

    const sql = getSql(env);
    const result = await getProctorCheckinContext(sql, env, token);
    if (!result.valid) {
      return jsonResponse({ valid: false, error_code: result.error_code }, 400);
    }

    const proctors = (result.assigned_proctors || []).map((p) => ({
      assignment_id: p.assignment_id,
      proctor_id: p.proctor_id,
      full_name: p.full_name,
      employee_id: p.employee_id,
      role_in_room: p.role_in_room,
      attendance_status: p.attendance_status,
    }));

    return jsonResponse({
      valid: true,
      attendance_session_id: result.attendance_session_id,
      context: result.context,
      assigned_proctors: proctors,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const body = await readJson(request);
    const token = requireText(body.token, "token", { min: 10, max: 4000 });
    const proctorId = requireInt(body.proctor_id, "proctor_id");
    const idempotencyKey = body.idempotency_key
      ? String(body.idempotency_key).trim().slice(0, 100)
      : null;

    const sql = getSql(env);
    const result = await submitProctorCheckinRequest(
      sql,
      env,
      token,
      proctorId,
      idempotencyKey,
      getClientIp(request),
      request.headers.get("User-Agent") || "",
    );
    return jsonResponse(
      {
        ok: true,
        idempotent: Boolean(result.idempotent),
        already_pending: Boolean(result.already_pending),
        record: result.record,
      },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
}

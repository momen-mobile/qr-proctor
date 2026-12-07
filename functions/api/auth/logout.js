import { clearSessionCookie, getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, getClientIp, requireUser } from "../../../lib/http.mjs";
import { logAudit } from "../../../lib/services.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true });
    await sql`DELETE FROM user_sessions WHERE session_token = ${user.session_token}`;
    await logAudit(sql, user.id, user.role, "USER_LOGOUT", "USER", user.id, {}, getClientIp(request));
    return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie(request) });
  } catch (err) {
    return errorResponse(err);
  }
}

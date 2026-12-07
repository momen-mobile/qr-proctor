import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, requireUser } from "../../../lib/http.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql);
    return jsonResponse({
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        senior_proctor_id: user.senior_proctor_id || null,
      },
      csrf_token: user.csrf_token,
      expires_at: user.expires_at,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

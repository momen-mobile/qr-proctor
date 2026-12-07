import {
  buildSessionCookie,
  ensureDefaultAdmin,
  getSql,
  jsonResponse,
  randomHex,
  verifyPassword,
} from "../../../lib/db.mjs";
import { logAudit } from "../../../lib/services.mjs";
import { errorResponse, getClientIp, readJson } from "../../../lib/http.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    await ensureDefaultAdmin(sql, env);

    const body = await readJson(request);
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    if (!username || !password) return jsonResponse({ error: "Username and password are required" }, 400);
    if (username.length > 80 || password.length > 200) {
      return jsonResponse({ error: "Invalid username or password" }, 401);
    }

    const ip = getClientIp(request);
    const users = await sql`
      SELECT id, username, full_name, email, role, password_hash, password_salt, is_active
      FROM users WHERE LOWER(username) = LOWER(${username}) LIMIT 1
    `;
    if (users.length === 0 || !users[0].is_active) {
      return jsonResponse({ error: "Invalid username or password" }, 401);
    }
    const u = users[0];

    const valid = await verifyPassword(password, u.password_hash, u.password_salt);
    if (!valid) {
      await logAudit(sql, u.id, u.role, "USER_LOGIN_FAILED", "USER", u.id, { username }, ip);
      return jsonResponse({ error: "Invalid username or password" }, 401);
    }

    await sql`DELETE FROM user_sessions WHERE expires_at < NOW()`;

    const sessTok = randomHex(24);
    const csrfTok = randomHex(18);
    const expiresAt = new Date(Date.now() + 16 * 3600 * 1000).toISOString();

    await sql`
      INSERT INTO user_sessions (session_token, user_id, csrf_token, ip_address, user_agent, expires_at)
      VALUES (${sessTok}, ${u.id}, ${csrfTok}, ${ip}, ${(request.headers.get("User-Agent") || "").slice(0, 200)}, ${expiresAt})
    `;
    await logAudit(sql, u.id, u.role, "USER_LOGIN", "USER", u.id, { username }, ip);

    return jsonResponse(
      {
        csrf_token: csrfTok,
        expires_at: expiresAt,
        user: { id: u.id, username: u.username, full_name: u.full_name, role: u.role },
      },
      200,
      { "Set-Cookie": buildSessionCookie(sessTok, request) },
    );
  } catch (err) {
    return errorResponse(err);
  }
}

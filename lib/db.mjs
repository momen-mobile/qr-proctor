function neonHttp(dbUrl) {
  const endpoint = `https://${new URL(dbUrl).hostname}/sql`;
  return async function sql(strings, ...values) {
    let query = strings[0] || "";
    const params = [];
    for (let i = 0; i < values.length; i++) {
      params.push(values[i] === undefined ? null : values[i]);
      query += `$${i + 1}${strings[i + 1] || ""}`;
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Neon-Connection-String": dbUrl,
      },
      body: JSON.stringify({ query, params }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = (data && (data.message || data.error)) || `Neon HTTP query failed (${res.status})`;
      const err = new Error(msg);
      if (data && data.code) err.code = data.code;
      throw err;
    }
    return data?.rows || [];
  };
}

export function getEnvValue(env, name, fallback = undefined) {
  if (env && env[name] !== undefined) return env[name];
  if (typeof process !== "undefined" && process.env && process.env[name] !== undefined) {
    return process.env[name];
  }
  return fallback;
}

export function getSql(env) {
  const dbUrl = getEnvValue(env, "DATABASE_URL");
  if (!dbUrl) {
    throw new Error(
      "DATABASE_URL environment variable is not configured. Please add your Neon connection string in EdgeOne Pages Environment Variables.",
    );
  }
  return neonHttp(dbUrl);
}

export function utcNowIso() {
  return new Date().toISOString();
}

function bufToHex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

export function randomHex(byteLen = 16) {
  const arr = new Uint8Array(byteLen);
  crypto.getRandomValues(arr);
  return bufToHex(arr);
}

export function timingSafeEqualStr(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  let diff = left.length ^ right.length;
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export async function hashPassword(password, saltHex = null) {
  const salt = saltHex || randomHex(16);
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveBits"],
  );
  const derived = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: hexToBytes(salt),
      iterations: 100000,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return { hash: bufToHex(derived), salt };
}

export async function verifyPassword(password, storedHash, storedSalt) {
  const { hash } = await hashPassword(password, storedSalt);
  return timingSafeEqualStr(hash, storedHash);
}

/**
 * Creates the bootstrap admin account when it does not exist.
 * Seed data is loaded separately by `npm run db:seed` so that Edge functions
 * stay small and never time out while inserting the 2,055 workbook records.
 */
export async function ensureDefaultAdmin(sql, env) {
  const rows = await sql`SELECT id FROM users WHERE username = 'admin' LIMIT 1`;
  if (rows.length > 0) return rows[0].id;

  const defaultPass = getEnvValue(env, "EST_DEFAULT_ADMIN_PASS", "Admin@EST2026!");
  const { hash, salt } = await hashPassword(defaultPass);
  const ins = await sql`
    INSERT INTO users (username, full_name, email, role, password_hash, password_salt)
    VALUES ('admin', 'EST Operations Administrator', 'admin@est.edu.eg', 'ADMIN', ${hash}, ${salt})
    ON CONFLICT (username) DO UPDATE SET username = EXCLUDED.username
    RETURNING id
  `;
  return ins[0].id;
}

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  cookieHeader.split(";").forEach((part) => {
    const idx = part.indexOf("=");
    if (idx > 0) {
      out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    }
  });
  return out;
}

export function buildSessionCookie(token, request, maxAgeSeconds = 16 * 3600) {
  let proto = "";
  try {
    proto = new URL(request.url).protocol;
  } catch {
    proto = "";
  }
  const secure = proto === "https:" ? "; Secure" : "";
  return `est_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearSessionCookie(request) {
  const secure = (() => {
    try {
      return new URL(request.url).protocol === "https:" ? "; Secure" : "";
    } catch {
      return "";
    }
  })();
  return `est_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function getAuthenticatedUser(request, sql, requireCsrf = false) {
  let token = null;
  const authHdr = request.headers.get("Authorization") || "";
  if (authHdr.startsWith("Bearer ")) {
    token = authHdr.slice(7).trim();
  } else {
    const ck = parseCookies(request.headers.get("Cookie"));
    if (ck.est_session) token = ck.est_session;
  }
  if (!token) return null;

  const rows = await sql`
    SELECT s.session_token, s.csrf_token, s.expires_at,
           u.id, u.username, u.full_name, u.email, u.role, u.is_active,
           sp.id AS senior_proctor_id
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN senior_proctors sp ON sp.user_id = u.id AND sp.is_active = TRUE
    WHERE s.session_token = ${token}
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  const sess = rows[0];
  if (!sess.is_active) return null;
  if (new Date(sess.expires_at).getTime() < Date.now()) {
    await sql`DELETE FROM user_sessions WHERE session_token = ${token}`;
    return null;
  }
  if (requireCsrf) {
    const csrfHdr = request.headers.get("X-CSRF-Token") || "";
    if (!csrfHdr || !timingSafeEqualStr(csrfHdr, sess.csrf_token)) {
      const err = new Error("Invalid or missing CSRF token");
      err.statusCode = 403;
      err.code = "CSRF_INVALID";
      throw err;
    }
  }
  return sess;
}

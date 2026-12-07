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

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Compress(state, block, w) {
  for (let i = 0; i < 16; i++) {
    w[i] =
      ((block[i * 4] << 24) | (block[i * 4 + 1] << 16) | (block[i * 4 + 2] << 8) | block[i * 4 + 3]) >>>
      0;
  }
  for (let i = 16; i < 64; i++) {
    const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
    const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
  }
  let [a, b, c, d, e, f, g, h] = state;
  for (let i = 0; i < 64; i++) {
    const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
    const ch = (e & f) ^ (~e & g);
    const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
    const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
    const maj = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (S0 + maj) >>> 0;
    h = g;
    g = f;
    f = e;
    e = (d + temp1) >>> 0;
    d = c;
    c = b;
    b = a;
    a = (temp1 + temp2) >>> 0;
  }
  state[0] = (state[0] + a) >>> 0;
  state[1] = (state[1] + b) >>> 0;
  state[2] = (state[2] + c) >>> 0;
  state[3] = (state[3] + d) >>> 0;
  state[4] = (state[4] + e) >>> 0;
  state[5] = (state[5] + f) >>> 0;
  state[6] = (state[6] + g) >>> 0;
  state[7] = (state[7] + h) >>> 0;
}

function sha256(bytes) {
  const state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const len = bytes.length;
  const fullBlocks = Math.floor(len / 64);
  for (let i = 0; i < fullBlocks; i++) {
    sha256Compress(state, bytes.subarray(i * 64, i * 64 + 64), w);
  }
  const rem = len % 64;
  const padLen = rem < 56 ? 64 : 128;
  const pad = new Uint8Array(padLen);
  pad.set(bytes.subarray(fullBlocks * 64));
  pad[rem] = 0x80;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const dv = new DataView(pad.buffer);
  dv.setUint32(padLen - 8, bitLenHi);
  dv.setUint32(padLen - 4, bitLenLo);
  for (let i = 0; i < padLen; i += 64) {
    sha256Compress(state, pad.subarray(i, i + 64), w);
  }
  const out = new Uint8Array(32);
  const outDv = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) outDv.setUint32(i * 4, state[i]);
  return out;
}

function pbkdf2HmacSha256(passwordBytes, saltBytes, iterations, dkLen = 32) {
  const key = passwordBytes.length > 64 ? sha256(passwordBytes) : passwordBytes;
  const ipad = new Uint8Array(64);
  const opad = new Uint8Array(64);
  ipad.fill(0x36);
  opad.fill(0x5c);
  for (let i = 0; i < key.length; i++) {
    ipad[i] ^= key[i];
    opad[i] ^= key[i];
  }
  const w = new Uint32Array(64);
  const innerInit = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const outerInit = new Uint32Array(innerInit);
  sha256Compress(innerInit, ipad, w);
  sha256Compress(outerInit, opad, w);

  const innerBlock = new Uint8Array(64);
  innerBlock[32] = 0x80;
  innerBlock[62] = (96 * 8) >>> 8;
  innerBlock[63] = (96 * 8) & 0xff;
  const innerDv = new DataView(innerBlock.buffer);

  const outerBlock = new Uint8Array(64);
  outerBlock[32] = 0x80;
  outerBlock[62] = (96 * 8) >>> 8;
  outerBlock[63] = (96 * 8) & 0xff;
  const outerDv = new DataView(outerBlock.buffer);

  const u32 = new Uint8Array(32);
  const u32Dv = new DataView(u32.buffer);
  const hmac32InPlace = () => {
    innerBlock.set(u32, 0);
    const sIn = new Uint32Array(innerInit);
    sha256Compress(sIn, innerBlock, w);
    for (let j = 0; j < 8; j++) outerDv.setUint32(j * 4, sIn[j]);
    const sOut = new Uint32Array(outerInit);
    sha256Compress(sOut, outerBlock, w);
    for (let j = 0; j < 8; j++) u32Dv.setUint32(j * 4, sOut[j]);
  };

  const fullHmac = (msg) => {
    const inBuf = new Uint8Array(64 + msg.length);
    inBuf.set(ipad, 0);
    inBuf.set(msg, 64);
    const inHash = sha256(inBuf);
    for (let j = 0; j < 8; j++) {
      outerDv.setUint32(j * 4, (inHash[j * 4] << 24) | (inHash[j * 4 + 1] << 16) | (inHash[j * 4 + 2] << 8) | inHash[j * 4 + 3]);
    }
    const sOut = new Uint32Array(outerInit);
    sha256Compress(sOut, outerBlock, w);
    const out = new Uint8Array(32);
    const outDv = new DataView(out.buffer);
    for (let j = 0; j < 8; j++) outDv.setUint32(j * 4, sOut[j]);
    return out;
  };

  const blockCount = Math.ceil(dkLen / 32);
  const dk = new Uint8Array(blockCount * 32);
  const saltPlusIdx = new Uint8Array(saltBytes.length + 4);
  saltPlusIdx.set(saltBytes, 0);
  const sDv = new DataView(saltPlusIdx.buffer);

  for (let b = 1; b <= blockCount; b++) {
    sDv.setUint32(saltBytes.length, b);
    u32.set(fullHmac(saltPlusIdx));
    const t = new Uint8Array(u32);
    for (let iter = 1; iter < iterations; iter++) {
      hmac32InPlace();
      for (let j = 0; j < 32; j++) t[j] ^= u32[j];
    }
    dk.set(t, (b - 1) * 32);
  }
  return dk.subarray(0, dkLen);
}

async function derivePbkdf2Hex(password, salt, iterations) {
  const enc = new TextEncoder();
  const passwordBytes = enc.encode(password);
  const saltBytes = hexToBytes(salt);
  try {
    const keyMaterial = await crypto.subtle.importKey(
      "raw",
      passwordBytes,
      { name: "PBKDF2" },
      false,
      ["deriveBits"],
    );
    const derived = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        salt: saltBytes,
        iterations,
        hash: "SHA-256",
      },
      keyMaterial,
      256,
    );
    return bufToHex(derived);
  } catch {
    return bufToHex(pbkdf2HmacSha256(passwordBytes, saltBytes, iterations, 32));
  }
}

export async function hashPassword(password, saltHex = null) {
  const salt = saltHex || randomHex(16);
  const hex = await derivePbkdf2Hex(password, salt, 1000);
  return { hash: `v2$${hex}`, salt };
}

export async function verifyPassword(password, storedHash, storedSalt) {
  if (String(storedHash || "").startsWith("v2$")) {
    const hex = await derivePbkdf2Hex(password, storedSalt, 1000);
    return timingSafeEqualStr(`v2$${hex}`, storedHash);
  }
  const hex = await derivePbkdf2Hex(password, storedSalt, 100000);
  return timingSafeEqualStr(hex, storedHash);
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

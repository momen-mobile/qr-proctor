import { getEnvValue, randomHex } from "./db.mjs";

function getQrSecret(env) {
  const secret = getEnvValue(env, "EST_QR_SECRET_KEY");
  if (!secret) {
    throw new Error(
      "EST_QR_SECRET_KEY environment variable is not configured. Please add a long random secret in EdgeOne Pages Environment Variables.",
    );
  }
  return secret;
}

function b64urlEncode(bytes) {
  let bin = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  let b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacSign(dataStr, secretStr) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secretStr),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(dataStr));
  return b64urlEncode(sig);
}

export async function signQrPayload(payload, env) {
  const enc = new TextEncoder();
  const sorted = {};
  Object.keys(payload)
    .sort()
    .forEach((k) => {
      sorted[k] = payload[k];
    });
  const b64Payload = b64urlEncode(enc.encode(JSON.stringify(sorted)));
  const sig = await hmacSign(b64Payload, getQrSecret(env));
  return `${b64Payload}.${sig}`;
}

export async function verifyQrSignature(token, env) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [b64Payload, b64Sig] = parts;
  if (!b64Payload || !b64Sig) return null;
  const expectedSig = await hmacSign(b64Payload, getQrSecret(env));
  if (b64Sig.length !== expectedSig.length) return null;
  let diff = 0;
  for (let i = 0; i < b64Sig.length; i++) {
    diff |= b64Sig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }
  if (diff !== 0) return null;
  try {
    return JSON.parse(new TextDecoder().decode(b64urlDecode(b64Payload)));
  } catch {
    return null;
  }
}

export async function issueDynamicQrToken(
  sql,
  env,
  attendanceSessionId,
  issuedByUserId,
  ttlSeconds = 31536000,
) {
  const rawTtl = Number(ttlSeconds);
  const ttl = Number.isFinite(rawTtl) && rawTtl > 0
    ? Math.max(10, Math.min(31536000, rawTtl))
    : 31536000;
  const rows = await sql`
    SELECT id, session_id, building_id, room_id, status
    FROM attendance_sessions WHERE id = ${attendanceSessionId} LIMIT 1
  `;
  if (rows.length === 0) throw new Error("Attendance session not found");
  const row = rows[0];
  if (row.status !== "OPEN") throw new Error("Cannot issue QR token: Attendance session is CLOSED");

  const nowMs = Date.now();
  const expMs = nowMs + ttl * 1000;
  const jti = randomHex(16);
  const payload = {
    jti,
    aid: row.id,
    sid: row.session_id,
    bid: row.building_id,
    rid: row.room_id,
    iat: Math.floor(nowMs / 1000),
    exp: Math.floor(expMs / 1000),
  };
  const signedToken = await signQrPayload(payload, env);
  const issuedIso = new Date(nowMs).toISOString();
  const expiresIso = new Date(expMs).toISOString();

  await sql`
    INSERT INTO qr_tokens (
      jti, attendance_session_id, session_id, room_id, issued_by_user_id,
      issued_at, expires_at, token_text
    ) VALUES (
      ${jti}, ${row.id}, ${row.session_id}, ${row.room_id}, ${issuedByUserId},
      ${issuedIso}, ${expiresIso}, ${signedToken}
    )
  `;
  return {
    token: signedToken,
    jti,
    attendance_session_id: row.id,
    session_id: row.session_id,
    room_id: row.room_id,
    issued_at: issuedIso,
    expires_at: expiresIso,
    ttl_seconds: ttl,
  };
}

export async function revokeAttendanceQrTokens(sql, attendanceSessionId) {
  await sql`
    UPDATE qr_tokens SET is_revoked = TRUE
    WHERE attendance_session_id = ${attendanceSessionId} AND is_revoked = FALSE
  `;
}

export async function consumeQrScan(sql, jti, proctorId) {
  const inserted = await sql`
    INSERT INTO qr_token_scans (jti, proctor_id)
    VALUES (${jti}, ${proctorId})
    ON CONFLICT (jti, proctor_id) DO NOTHING
    RETURNING id
  `;
  if (inserted.length === 0) return false;
  await sql`
    UPDATE qr_tokens
    SET scan_count = scan_count + 1, last_scanned_at = NOW()
    WHERE jti = ${jti}
  `;
  return true;
}

export async function releaseQrScan(sql, jti, proctorId) {
  await sql`DELETE FROM qr_token_scans WHERE jti = ${jti} AND proctor_id = ${proctorId}`;
}

export async function validateQrToken(sql, env, token, options = {}) {
  const opts = typeof options === "boolean" ? { consumeReplay: options } : options || {};
  const payload = await verifyQrSignature(token, env);
  if (!payload) return { valid: false, errorCode: "INVALID_QR_SIGNATURE", info: null };
  if (!payload.jti) return { valid: false, errorCode: "INVALID_QR_SIGNATURE", info: null };
  if (Math.floor(Date.now() / 1000) > Number(payload.exp || 0)) {
    return { valid: false, errorCode: "EXPIRED_QR_TOKEN", info: payload };
  }

  const rows = await sql`
    SELECT q.jti, q.attendance_session_id, q.session_id, q.room_id, q.is_revoked,
           q.scan_count, q.expires_at::text AS expires_at, a.status AS att_status
    FROM qr_tokens q
    JOIN attendance_sessions a ON a.id = q.attendance_session_id
    WHERE q.jti = ${payload.jti}
    LIMIT 1
  `;
  if (rows.length === 0) return { valid: false, errorCode: "UNKNOWN_QR_TOKEN", info: payload };
  const dbTok = rows[0];
  if (dbTok.is_revoked) return { valid: false, errorCode: "REVOKED_QR_TOKEN", info: payload };
  if (dbTok.att_status !== "OPEN") {
    return { valid: false, errorCode: "ATTENDANCE_SESSION_CLOSED", info: payload };
  }
  if (new Date(dbTok.expires_at).getTime() < Date.now()) {
    return { valid: false, errorCode: "EXPIRED_QR_TOKEN", info: payload };
  }
  if (dbTok.room_id !== payload.rid || dbTok.session_id !== payload.sid) {
    return { valid: false, errorCode: "TOKEN_CONTEXT_MISMATCH", info: payload };
  }

  if (opts.consumeReplay) {
    if (!opts.proctorId) {
      return { valid: false, errorCode: "PROCTOR_REQUIRED_FOR_REPLAY_PROTECTION", info: payload };
    }
    const ok = await consumeQrScan(sql, payload.jti, opts.proctorId);
    if (!ok) return { valid: false, errorCode: "QR_TOKEN_REPLAY_DETECTED", info: payload };
  }
  return { valid: true, errorCode: "VALID", info: dbTok, payload };
}

/**
 * Issue a signed, passwordless board-access token for a Head or Senior proctor.
 */
export async function issueSeniorBoardToken(seniorProctorId, env, ttlSeconds = 31536000) {
  const id = Number(seniorProctorId);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error("Invalid seniorProctorId for board token");
  }
  const rawTtl = Number(ttlSeconds);
  const ttl = Number.isFinite(rawTtl) && rawTtl > 0 ? Math.max(60, Math.min(31536000, rawTtl)) : 31536000;
  const nowSec = Math.floor(Date.now() / 1000);
  return signQrPayload(
    {
      typ: "SENIOR_BOARD",
      spid: id,
      iat: nowSec,
      exp: nowSec + ttl,
    },
    env,
  );
}

/**
 * Verify a passwordless Head/Senior board token.
 */
export async function verifySeniorBoardToken(token, env) {
  const payload = await verifyQrSignature(token, env);
  if (!payload || payload.typ !== "SENIOR_BOARD") {
    return { valid: false, errorCode: "INVALID_BOARD_TOKEN", seniorProctorId: null };
  }
  const spid = Number(payload.spid);
  if (!Number.isInteger(spid) || spid <= 0) {
    return { valid: false, errorCode: "INVALID_BOARD_TOKEN", seniorProctorId: null };
  }
  if (Math.floor(Date.now() / 1000) > Number(payload.exp || 0)) {
    return { valid: false, errorCode: "EXPIRED_BOARD_TOKEN", seniorProctorId: spid };
  }
  return { valid: true, errorCode: "VALID", seniorProctorId: spid, payload };
}

/**
 * Derive a deterministic, unguessable 10-char URL-safe code for a Head/Senior board
 * (optionally scoped to a specific session_id and sheet_name/floor).
 */
export async function deriveBoardShortCode(seniorProctorId, sessionId, sheetName, env) {
  const input = `sb:${Number(seniorProctorId)}|${Number(sessionId || 0)}|${String(sheetName || "").trim().toLowerCase()}`;
  const sig = await hmacSign(input, getQrSecret(env));
  return sig.slice(0, 10);
}

/**
 * Batch-upsert short codes into board_short_links and return a Map<key, code>.
 */
export async function ensureBoardShortLinks(sql, env, entries) {
  if (!entries || entries.length === 0) return new Map();
  const rows = [];
  const keyToCode = new Map();
  for (const e of entries) {
    const spid = Number(e.seniorProctorId);
    if (!Number.isInteger(spid) || spid <= 0) continue;
    const sid = e.sessionId ? Number(e.sessionId) : null;
    const sheet = e.sheetName ? String(e.sheetName).trim() : null;
    const code = await deriveBoardShortCode(spid, sid, sheet, env);
    const mapKey = `${spid}|${sid || 0}|${sheet || ""}`;
    if (!keyToCode.has(mapKey)) {
      keyToCode.set(mapKey, code);
      rows.push({ code, senior_proctor_id: spid, session_id: sid, sheet_name: sheet });
    }
  }
  if (rows.length > 0) {
    await sql`
      INSERT INTO board_short_links (code, senior_proctor_id, session_id, sheet_name)
      SELECT x.code, x.senior_proctor_id, x.session_id, x.sheet_name
      FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS x(
        code text, senior_proctor_id int, session_id int, sheet_name text
      )
      ON CONFLICT (code) DO UPDATE SET
        senior_proctor_id = EXCLUDED.senior_proctor_id,
        session_id = EXCLUDED.session_id,
        sheet_name = EXCLUDED.sheet_name
    `;
  }
  return keyToCode;
}

/**
 * Look up a short code in board_short_links.
 */
export async function resolveBoardShortCode(sql, code) {
  const clean = String(code || "").trim();
  if (!clean || clean.length > 32) return null;
  const rows = await sql`
    SELECT code, senior_proctor_id, session_id, sheet_name
    FROM board_short_links
    WHERE code = ${clean}
    LIMIT 1
  `;
  return rows.length ? rows[0] : null;
}

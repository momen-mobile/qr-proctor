import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  ensureDefaultAdmin,
  getSql,
  hashPassword,
  timingSafeEqualStr,
  verifyPassword,
} from "../lib/db.mjs";
import {
  consumeQrScan,
  issueDynamicQrToken,
  issueSeniorBoardToken,
  signQrPayload,
  validateQrToken,
  verifyQrSignature,
  verifySeniorBoardToken,
} from "../lib/security.mjs";
import {
  buildReportPayload,
  generateExcelBufferFromRows,
} from "../lib/services.mjs";
import {
  inferBuildingName,
  normalizeEgyptianMobile,
  normalizeName,
  parseExamDate,
} from "../lib/excel_importer.mjs";
import { INITIAL_SEED_RECORDS } from "../lib/seed_data.mjs";

const ENV = { EST_QR_SECRET_KEY: "unit-test-secret" };

function fakeSql(handler) {
  return (strings, ...values) => {
    const text = strings.join(" ? ");
    return Promise.resolve(handler(text, values));
  };
}

function futureIso(seconds = 60) {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

test("seed dataset contains the expected workbook records", () => {
  assert.equal(INITIAL_SEED_RECORDS.length, 2055);
  const first = INITIAL_SEED_RECORDS[0];
  for (const key of ["exam_date", "session_code", "building", "room", "full_name", "normalized_name"]) {
    assert.ok(first[key], `missing seed field ${key}`);
  }
  assert.ok(INITIAL_SEED_RECORDS.some((r) => r.is_assn === true));
  assert.ok(INITIAL_SEED_RECORDS.some((r) => r.mobile_status === "INVALID"));
});

test("name, mobile and date normalization helpers", () => {
  assert.equal(normalizeName("  Ahmed   Ali  "), "ahmed ali");
  assert.equal(parseExamDate("11/12/2026"), "2026-12-11");
  assert.equal(parseExamDate("2026-12-11"), "2026-12-11");
  assert.equal(
    inferBuildingName("Smart Village - Building B", "file.xlsx"),
    "Smart Village",
  );

  assert.deepEqual(normalizeEgyptianMobile("01012345678"), {
    primary: "01012345678",
    secondary: null,
    status: "VALID",
  });
  assert.equal(normalizeEgyptianMobile("+20 101 234 5678").primary, "01012345678");
  assert.equal(normalizeEgyptianMobile("").status, "MISSING");
  assert.equal(normalizeEgyptianMobile("123").status, "INVALID");
  assert.equal(
    normalizeEgyptianMobile("01012345678\n01098765432").secondary,
    "01098765432",
  );
});

test("password hashing, verification and constant-time comparison", async () => {
  const { hash, salt } = await hashPassword("Secret@123");
  assert.equal(await verifyPassword("Secret@123", hash, salt), true);
  assert.equal(await verifyPassword("Wrong@123", hash, salt), false);
  assert.equal(timingSafeEqualStr("abc", "abc"), true);
  assert.equal(timingSafeEqualStr("abc", "abd"), false);
  assert.equal(timingSafeEqualStr("abc", "abcd"), false);
});

test("database URL guard returns a clear configuration error", () => {
  const previous = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.throws(() => getSql({}), /DATABASE_URL/);
  } finally {
    if (previous !== undefined) process.env.DATABASE_URL = previous;
  }
});

test("default admin is created only when missing", async () => {
  let adminExists = false;
  const sql = fakeSql((text) => {
    if (text.includes("SELECT id FROM users")) {
      return adminExists ? [{ id: 7 }] : [];
    }
    if (text.includes("INSERT INTO users")) {
      adminExists = true;
      return [{ id: 7 }];
    }
    return [];
  });
  assert.equal(await ensureDefaultAdmin(sql, {}), 7);
  assert.equal(await ensureDefaultAdmin(sql, {}), 7);
  assert.equal(adminExists, true);
});

test("HMAC QR tokens are signed, verifiable and tamper-proof", async () => {
  const payload = { jti: "abc123", rid: 10, exp: Math.floor(Date.now() / 1000) + 60 };
  const token = await signQrPayload(payload, ENV);
  assert.equal(token.split(".").length, 2);
  assert.deepEqual(await verifyQrSignature(token, ENV), payload);
  assert.equal(await verifyQrSignature(`${token}x`, ENV), null);
  assert.equal(await verifyQrSignature(token, { EST_QR_SECRET_KEY: "different" }), null);
  assert.equal(await verifyQrSignature("not-a-token", ENV), null);
});

test("dynamic QR token contains a DB-backed jti and TTL", async () => {
  const sql = fakeSql((text) => {
    if (text.includes("FROM attendance_sessions")) {
      return [{ id: 7, session_id: 8, building_id: 9, room_id: 10, status: "OPEN" }];
    }
    if (text.includes("INSERT INTO qr_tokens")) return [];
    return [];
  });
  const qr = await issueDynamicQrToken(sql, ENV, 7, 1, 45);
  assert.equal(qr.ttl_seconds, 45);
  const payload = await verifyQrSignature(qr.token, ENV);
  assert.equal(payload.aid, 7);
  assert.equal(payload.sid, 8);
  assert.equal(payload.rid, 10);
  assert.equal(payload.jti, qr.jti);
});

test("closed attendance session cannot issue a QR token", async () => {
  const sql = fakeSql(() => [{ id: 7, session_id: 8, building_id: 9, room_id: 10, status: "CLOSED" }]);
  await assert.rejects(() => issueDynamicQrToken(sql, ENV, 7, 1, 45), /CLOSED/);
});

test("QR validation rejects expired and replayed tokens", async () => {
  const base = { jti: "j1", aid: 7, sid: 8, bid: 9, rid: 10, iat: Math.floor(Date.now() / 1000) };
  const expired = await signQrPayload({ ...base, exp: Math.floor(Date.now() / 1000) - 1 }, ENV);
  const sql = fakeSql(() => []);
  const expiredResult = await validateQrToken(sql, ENV, expired, false);
  assert.equal(expiredResult.valid, false);
  assert.equal(expiredResult.errorCode, "EXPIRED_QR_TOKEN");

  const valid = await signQrPayload({ ...base, exp: Math.floor(Date.now() / 1000) + 60 }, ENV);
  const sql2 = fakeSql((text) => {
    if (text.includes("FROM qr_tokens")) {
      return [
        {
          jti: "j1",
          attendance_session_id: 7,
          session_id: 8,
          room_id: 10,
          is_revoked: false,
          scan_count: 0,
          expires_at: futureIso(),
          att_status: "OPEN",
        },
      ];
    }
    if (text.includes("INSERT INTO qr_token_scans")) return [];
    return [];
  });
  const replayResult = await validateQrToken(sql2, ENV, valid, {
    consumeReplay: true,
    proctorId: 3,
  });
  assert.equal(replayResult.valid, false);
  assert.equal(replayResult.errorCode, "QR_TOKEN_REPLAY_DETECTED");
});

test("consumeQrScan allows the first scan and defeats duplicates", async () => {
  let inserted = false;
  const sql = fakeSql((text) => {
    if (text.includes("INSERT INTO qr_token_scans")) {
      if (inserted) return [];
      inserted = true;
      return [{ id: 1 }];
    }
    return [];
  });
  assert.equal(await consumeQrScan(sql, "j1", 3), true);
  assert.equal(await consumeQrScan(sql, "j1", 3), false);
});

test("report builders filter rows and support audit/replacement reports", async () => {
  const baseRows = [
    { "Attendance Status": "NOT_REQUESTED" },
    { "Attendance Status": "PENDING_APPROVAL" },
    { "Attendance Status": "PRESENT_APPROVED" },
    { "Attendance Status": "MANUALLY_ADDED_APPROVED", "Approval Method": "MANUAL_SENIOR_ENTRY" },
  ];
  const sql = fakeSql((text) => {
    if (text.includes("FROM audit_logs")) return [{ Action: "LOGIN" }];
    if (text.includes("FROM replacement_requests")) return [{ Status: "PENDING" }];
    return baseRows;
  });

  const missing = await buildReportPayload(sql, "MISSING");
  assert.equal(missing.rows.length, 1);
  assert.equal(missing.rows[0]["Attendance Status"], "NOT_REQUESTED");

  const pending = await buildReportPayload(sql, "PENDING");
  assert.equal(pending.rows.length, 1);

  const manual = await buildReportPayload(sql, "MANUAL");
  assert.equal(manual.rows.length, 1);

  const audit = await buildReportPayload(sql, "AUDIT");
  assert.equal(audit.rows[0].Action, "LOGIN");

  const replacements = await buildReportPayload(sql, "REPLACEMENTS");
  assert.equal(replacements.rows[0].Status, "PENDING");
});

test("Excel export produces a valid xlsx byte stream", () => {
  const bytes = generateExcelBufferFromRows("Test Report", [
    { Name: "Ahmed", Status: "PRESENT" },
  ]);
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.length > 500);
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
});

test("senior board tokens are signed, verifiable and reject tampering", async () => {
  const token = await issueSeniorBoardToken(42, ENV, 3600);
  const ok = await verifySeniorBoardToken(token, ENV);
  assert.equal(ok.valid, true);
  assert.equal(ok.seniorProctorId, 42);

  const tampered = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
  const bad = await verifySeniorBoardToken(tampered, ENV);
  assert.equal(bad.valid, false);
  assert.equal(bad.errorCode, "INVALID_BOARD_TOKEN");
});

test("all EdgeOne function modules load and export a request handler", async () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(js|mjs)$/.test(entry.name)) files.push(full);
    }
  };
  walk(join(process.cwd(), "functions"));
  assert.ok(files.length >= 10);

  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    const handlers = Object.keys(mod).filter((key) => key.startsWith("onRequest"));
    assert.ok(handlers.length > 0, `${file} does not export an onRequest handler`);
  }
});

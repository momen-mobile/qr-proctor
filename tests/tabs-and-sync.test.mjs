import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { onRequestGet as accountsGet } from "../functions/api/accounts.js";
import { onRequestPost as departurePost } from "../functions/api/attendance/departure.js";
import { onRequestGet as printSheetsGet, onRequestPatch as printSheetsPatch } from "../functions/api/print-sheets.js";
import { onRequestGet as seniorBoardGet, onRequestPost as seniorBoardPost } from "../functions/api/public/senior-board.js";
import { onRequestPost as cloneCenterPost } from "../functions/api/rounds/clone-center.js";
import { getMyBoardState } from "../lib/services.mjs";
import { issueSeniorBoardToken, verifySeniorBoardToken } from "../lib/security.mjs";

const env = {
  EST_SESSION_SECRET: "test-session-secret-0123456789abcdef",
  EST_QR_SECRET_KEY: "test-qr-secret-0123456789abcdef012345",
  EST_SENIOR_SECRET: "test-senior-secret-0123456789abcdef",
  DATABASE_URL: "postgres://user:pass@localhost:5432/est",
};

function makeSqlMock(responder) {
  const queries = [];
  const fn = async (strings, ...values) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    queries.push({ text, values });
    return responder(text, values, queries);
  };
  fn.queries = queries;
  return fn;
}

function makeCookieHeader(token) {
  return `est_session=${token}; est_csrf=csrf-tok`;
}

test("accounts API deduplicates control rooms and excludes empty senior rooms", async () => {
  const accSrc = fs.readFileSync(path.resolve("functions/api/accounts.js"), "utf8");
  assert.ok(accSrc.includes("DISTINCT ON (r.building_id, r.room_number)"), "Control rooms must deduplicate by building and room_number");
  assert.ok(accSrc.includes("DISTINCT ON (sp.id, es.id, r.id)"), "Assignments must deduplicate by senior, session, room");
  assert.ok(accSrc.includes("pa_cnt.proctor_count > 0"), "Assignments must exclude rooms with 0 active proctors");
  assert.equal(typeof accountsGet, "function");
});

test("senior-board.js filters out empty rooms and persists PRESENT/ABSENT", () => {
  const src = fs.readFileSync(path.resolve("functions/api/public/senior-board.js"), "utf8");
  assert.ok(src.includes(".filter((rm) => rm.people.length > 0)"), "senior-board GET must exclude rooms with 0 proctors");
  assert.ok(src.includes("FROM proctor_assignments") && src.includes("LIMIT 1"), "senior-board GET must pick a session with active proctors");
  assert.ok(src.includes('"PRESENT_APPROVED"') && src.includes('"ABSENT"'), "senior-board POST must map PRESENT and ABSENT");
  assert.ok(src.includes("INSERT INTO attendance_records"), "senior-board POST must upsert attendance_records");
  assert.equal(typeof seniorBoardGet, "function");
  assert.equal(typeof seniorBoardPost, "function");
});

test("getMyBoardState returns absent counts and excludes zero-proctor rooms", async () => {
  const sql = makeSqlMock((text) => {
    if (text.includes("FROM examination_sessions es")) {
      return [{ id: 2, session_code: "EST2", session_name: "EST Type 2", exam_date: "2026-12-12", est_type: "2", status: "ACTIVE", examination_name: "Dec 2026", round_label: "Dec 2026" }];
    }
    if (text.includes("FROM rooms r")) {
      assert.ok(text.includes("COUNT(*) FILTER (WHERE ar.status = 'ABSENT') AS absent"), "Board query must count ABSENT proctors");
      assert.ok(text.includes("COALESCE(st.assigned, 0) > 0"), "Board query must exclude empty rooms");
      return [
        { room_id: 556, room_number: "101", floor_label: "1st Floor", room_category: "EXAM_ROOM", building_id: 2, building_name: "Al Alamiya", senior_name: "Ali", senior_mobile: "01011112222", head_name: "Hesham", head_mobile: "01000000001", attendance_session_id: 9, attendance_status: "OPEN", qr_token: "tok", qr_expires_at: null, assigned: 5, approved: 4, absent: 1, pending: 0, rejected: 0 },
      ];
    }
    return [];
  });

  const board = await getMyBoardState(sql, { id: 1, role: "ADMIN" }, 2);
  assert.equal(board.totals.rooms, 1);
  assert.equal(board.totals.assigned, 5);
  assert.equal(board.totals.approved, 4);
  assert.equal(board.totals.absent, 1);
  assert.equal(board.rooms[0].absent, 1);
});

test("print-sheets.js queries attendance_status and supports Head cascade, positional insert, and reorder", () => {
  const src = fs.readFileSync(path.resolve("functions/api/print-sheets.js"), "utf8");
  assert.ok(src.includes("LEFT JOIN attendance_records ar ON ar.session_id = pa.session_id AND ar.proctor_id = pa.proctor_id"));
  assert.ok(src.includes("attendance_status: r.attendance_status || \"NOT_REQUESTED\""));
  assert.ok(src.includes("cascadeHeadNameUpdate"));
  assert.ok(src.includes("insert_after_assignment_id"));
  assert.ok(src.includes("reorder_assignment_ids") && src.includes("jsonb_to_recordset"));
  assert.equal(typeof printSheetsGet, "function");
  assert.equal(typeof printSheetsPatch, "function");
});

test("Arabic i18n covers Room Attendance, Board Absent chip, and live tab sync", () => {
  const i18nSrc = fs.readFileSync(path.resolve("public/assets/i18n.js"), "utf8");
  const appSrc = fs.readFileSync(path.resolve("public/assets/app.js"), "utf8");
  const indexSrc = fs.readFileSync(path.resolve("public/index.html"), "utf8");

  // Run i18n.js in a minimal browser-like sandbox to inspect EST_I18N
  let listener;
  const ctx = {
    localStorage: { getItem: () => "ar", setItem: () => {} },
    document: {
      documentElement: { lang: "en", dir: "ltr" },
      querySelectorAll: () => [],
      querySelector: () => null,
      getElementById: () => null,
      addEventListener: (_ev, fn) => { listener = fn; },
    },
    window: { dispatchEvent: () => {} },
    CustomEvent: function (name, opts) { return { name, detail: opts?.detail }; },
  };
  vm.runInNewContext(i18nSrc, ctx);
  const { t } = ctx.window.EST_I18N;

  const requiredKeys = [
    "Room Attendance",
    "Select Session & Room",
    "Choose a session and room to view the proctor roster and manage attendance.",
    "Start Attendance",
    "Refresh QR",
    "Close Attendance",
    "Attendance QR",
    "Attendance not started yet",
    "Click Refresh QR to issue a new code",
    "QR Validity",
    "Issued:",
    "Check-in Link",
    "Copy Link",
    "Print QR",
    "Auto-refresh",
    "Attendance Summary",
    "Total Proctors",
    "Approved",
    "Pending Approval",
    "Not Checked In / Absent",
    "Absent",
    "Present",
    "Manual Entry",
    "Approve",
    "Reject",
    "Request Replacement",
    "Excuse & Replace",
    "Excused",
    "Replaced by:",
    "Assigned Senior:",
    "No Senior assigned to this room.",
    "Proctors",
    "No proctors",
    "No proctors in this room",
    "Search list...",
    "Proctor Roster",
    "Load Room",
    "Room",
  ];
  for (const k of requiredKeys) {
    assert.notEqual(t(k), k, `Missing Arabic translation for "${k}"`);
  }

  assert.ok(appSrc.includes('if (state.dashboard) renderDashboard();'), "app.js must re-render Room Attendance on language switch");
  assert.ok(appSrc.includes('if (name === "room"'), "app.js must refresh Room Attendance when switching to room tab");
  assert.ok(appSrc.includes('ps-att-pill'), "app.js must render live attendance pills on Print Paper Sheets");
  assert.ok(indexSrc.includes('<span data-i18n>Auto-refresh</span>'), "index.html must wrap Auto-refresh for i18n");
});

test("clone-center.js supports cloning center with blank dates and cleared proctors", () => {
  const src = fs.readFileSync(path.resolve("functions/api/rounds/clone-center.js"), "utf8");
  assert.ok(src.includes('BLANK_DATE_SENTINEL = "1900-01-01"'));
  assert.ok(src.includes("clear_names_and_phones"));
  assert.ok(src.includes("keep_head_and_seniors"));
  assert.ok(src.includes("CLONE_CENTER_TO_ROUND"));
  assert.equal(typeof cloneCenterPost, "function");
});

test("no native browser alert/confirm/prompt dialogs remain in public assets", () => {
  const files = [
    "public/assets/app.js",
    "public/assets/senior.js",
    "public/assets/checkin.js",
    "public/assets/i18n.js",
  ];
  for (const f of files) {
    const content = fs.readFileSync(path.resolve(f), "utf8");
    assert.equal(/\b(alert|confirm|prompt)\(/.test(content), false, `Found native dialog in ${f}`);
  }
});

test("departure tracking is wired across senior-board, departure API, print-sheets, and services", () => {
  const sbSrc = fs.readFileSync(path.resolve("functions/api/public/senior-board.js"), "utf8");
  const psSrc = fs.readFileSync(path.resolve("functions/api/print-sheets.js"), "utf8");
  const srvSrc = fs.readFileSync(path.resolve("lib/services.mjs"), "utf8");
  assert.ok(sbSrc.includes('"DEPART"') && sbSrc.includes("departure_status"));
  assert.ok(psSrc.includes("departure_status") && psSrc.includes("departure_time"));
  assert.ok(srvSrc.includes("departure_timestamp") && srvSrc.includes('"Departure Status"'));
  assert.equal(typeof departurePost, "function");
});

test("seniorBoardToken roundtrip works for Accounts & Print Sheets", async () => {
  const tok = await issueSeniorBoardToken(42, env);
  assert.ok(typeof tok === "string" && tok.includes("."));
  const v = await verifySeniorBoardToken(tok, env);
  assert.equal(v.valid, true);
  assert.equal(v.seniorProctorId, 42);
});

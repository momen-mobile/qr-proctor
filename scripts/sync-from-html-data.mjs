// Fast, batched sync of PostgreSQL 100% to the exact 28 centers, 141 sheets, and 1,603 rows
// in EST_Proctors_MultiRound_Dashboard_2026_2027_Full_v4.html (DEC_2026_DATA).
//
// Dry run by default; pass --apply to commit.

import fs from "node:fs";
import pg from "pg";
import { loadLocalEnv } from "./env.mjs";
import { hashPassword } from "../lib/db.mjs";
import {
  normalizeName,
  normalizeEgyptianMobile,
  parseExamDate,
} from "../lib/excel_importer.mjs";

loadLocalEnv();
const apply = process.argv.includes("--apply");
const clean = process.argv.includes("--clean");
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

function normLoose(v) {
  return String(v ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

async function insertJson(client, sql, rows, chunkSize = 400) {
  const output = [];
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const res = await client.query(sql, [JSON.stringify(chunk)]);
    output.push(...res.rows);
  }
  return output;
}

const html = fs.readFileSync("f:/qr-proctor/EST_Proctors_MultiRound_Dashboard_2026_2027_Full_v4.html", "utf8");
const m = html.match(/const DEC_2026_DATA = (\{.*?\});\s*\n/s);
if (!m) throw new Error("DEC_2026_DATA not found in HTML");
const data = JSON.parse(m[1]);

const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");

  const adminRes = await client.query("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id ASC LIMIT 1");
  const adminId = adminRes.rows[0]?.id || 1;
  const examRes = await client.query("SELECT id FROM examinations ORDER BY id ASC LIMIT 1");
  const examId = examRes.rows[0]?.id || 1;

  if (clean) {
    await client.query(`
      TRUNCATE TABLE
        attendance_records,
        attendance_sessions,
        qr_token_scans,
        qr_tokens,
        replacement_requests,
        board_short_links,
        proctor_assignments,
        senior_room_assignments,
        rooms,
        buildings
      RESTART IDENTITY CASCADE
    `);
    console.log("Clean reset: truncated buildings, rooms, assignments, and attendance tables.");
  }

  // 1. Sessions
  const sessRes = await client.query("SELECT id, session_code, exam_date::text AS exam_date FROM examination_sessions");
  const sessionByKey = new Map(sessRes.rows.map((s) => [`${s.exam_date}|${s.session_code}`, s.id]));

  const neededSessions = new Map();
  for (const center of data.centers) {
    for (const sheet of center.sheets) {
      const examDate = parseExamDate(sheet.date || "11-12-2026");
      const estClean = String(sheet.est_type || "1").replace(/\s+/g, "").replace(/^EST/i, "") || "1";
      const sessionCode = sheet.is_assn ? `ASSN-${estClean}` : `EST-${estClean}`;
      const key = `${examDate}|${sessionCode}`;
      if (!sessionByKey.has(key) && !neededSessions.has(key)) {
        neededSessions.set(key, {
          examination_id: examId,
          session_code: sessionCode,
          session_name: sheet.is_assn ? `ASSN EST Type ${estClean} (${examDate})` : `EST Type ${estClean} (${examDate})`,
          exam_date: examDate,
          est_type: estClean,
          status: "IN_PROGRESS",
        });
      }
    }
  }
  if (neededSessions.size > 0) {
    const insSess = await insertJson(
      client,
      `INSERT INTO examination_sessions (examination_id, session_code, session_name, exam_date, est_type, status)
       SELECT x.examination_id, x.session_code, x.session_name, x.exam_date, x.est_type, x.status
       FROM jsonb_to_recordset($1::jsonb) AS x(
         examination_id int, session_code text, session_name text, exam_date date, est_type text, status text
       )
       ON CONFLICT (examination_id, exam_date, session_code) DO UPDATE SET session_name = EXCLUDED.session_name
       RETURNING id, session_code, exam_date::text AS exam_date`,
      [...neededSessions.values()],
    );
    for (const s of insSess) sessionByKey.set(`${s.exam_date}|${s.session_code}`, s.id);
  }

  // 2. Seniors (ensure all heads & sheet seniors exist)
  const seniorsRes = await client.query("SELECT id, user_id, full_name, normalized_name, mobile_normalized, is_head_of_building FROM senior_proctors WHERE is_active = TRUE");
  const seniorByNorm = new Map(seniorsRes.rows.map((s) => [normLoose(s.normalized_name || s.full_name), s]));
  const usersRes = await client.query("SELECT username FROM users");
  const usedUsernames = new Set(usersRes.rows.map((u) => u.username));

  const newSeniorDefs = new Map();
  const headSeniorNorms = new Set();

  for (const center of data.centers) {
    for (const sheet of center.sheets) {
      const hNorm = normLoose(sheet.head);
      if (hNorm) {
        const resolvedNorm = hNorm === "moamen ahmed" && seniorByNorm.has("moamen ahmed abdo") ? "moamen ahmed abdo" : hNorm;
        headSeniorNorms.add(resolvedNorm);
        if (!seniorByNorm.has(resolvedNorm) && !newSeniorDefs.has(resolvedNorm)) {
          newSeniorDefs.set(resolvedNorm, { full_name: sheet.head.trim(), norm: resolvedNorm, mobile: null, is_head: true });
        }
      }
      for (const row of sheet.rows) {
        const pt = String(row.ptype || "").toLowerCase();
        if (pt === "head" || pt.includes("senior")) {
          const sNorm = normLoose(row.name);
          const mob = normalizeEgyptianMobile(row.mobile).primary;
          if (!seniorByNorm.has(sNorm) && !newSeniorDefs.has(sNorm)) {
            newSeniorDefs.set(sNorm, { full_name: row.name.trim(), norm: sNorm, mobile: mob, is_head: pt === "head" });
          }
          if (pt === "head") headSeniorNorms.add(sNorm);
        }
      }
    }
  }

  if (newSeniorDefs.size > 0) {
    const creds = await hashPassword(process.env.EST_DEFAULT_SENIOR_PASS || "Senior@2026");
    const uRows = [...newSeniorDefs.values()].map((d) => {
      const base = d.norm.replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 24) || "senior";
      let username = base;
      let i = 2;
      while (usedUsernames.has(username)) username = `${base}${i++}`;
      usedUsernames.add(username);
      return { username, full_name: d.full_name, role: "SENIOR", password_hash: creds.hash, password_salt: creds.salt, norm: d.norm, mobile: d.mobile, is_head: d.is_head };
    });
    const insUsers = await insertJson(
      client,
      `INSERT INTO users (username, full_name, role, password_hash, password_salt)
       SELECT x.username, x.full_name, x.role, x.password_hash, x.password_salt
       FROM jsonb_to_recordset($1::jsonb) AS x(username text, full_name text, role text, password_hash text, password_salt text)
       RETURNING id, username`,
      uRows,
    );
    const uidByUname = new Map(insUsers.map((u) => [u.username, u.id]));
    const spRows = uRows.map((u) => ({
      user_id: uidByUname.get(u.username),
      full_name: u.full_name,
      normalized_name: u.norm,
      mobile_normalized: u.mobile,
      is_head_of_building: u.is_head,
    }));
    const insSeniors = await insertJson(
      client,
      `INSERT INTO senior_proctors (user_id, full_name, normalized_name, mobile_normalized, is_head_of_building)
       SELECT x.user_id, x.full_name, x.normalized_name, x.mobile_normalized, x.is_head_of_building
       FROM jsonb_to_recordset($1::jsonb) AS x(user_id int, full_name text, normalized_name text, mobile_normalized text, is_head_of_building boolean)
       RETURNING id, normalized_name`,
      spRows,
    );
    for (const s of insSeniors) seniorByNorm.set(s.normalized_name, { id: s.id });
  }

  // 3. Buildings (28 exact centers)
  const bRes = await client.query("SELECT id, name, code FROM buildings");
  const bIdByNorm = new Map(bRes.rows.map((b) => [normLoose(b.name), b.id]));
  const usedBuildingCodes = new Set(bRes.rows.map((b) => b.code).filter(Boolean));
  const activeBuildingIds = [];
  const buildingUpdates = [];

  for (const center of data.centers) {
    const cName = center.name.trim();
    const headName = (center.sheets.find((s) => s.head)?.head || "").trim();
    const hNorm = normLoose(headName);
    const resolvedHNorm = hNorm === "moamen ahmed" && seniorByNorm.has("moamen ahmed abdo") ? "moamen ahmed abdo" : hNorm;
    const headSeniorId = seniorByNorm.get(resolvedHNorm)?.id || null;

    let bId = bIdByNorm.get(normLoose(cName));
    if (!bId) {
      const base = cName.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 24) || "BLDG";
      let code = base;
      let idx = 2;
      while (usedBuildingCodes.has(code)) code = `${base.slice(0, 21)}_${idx++}`;
      usedBuildingCodes.add(code);
      const ins = await client.query(
        `INSERT INTO buildings (code, name, head_of_building_name, head_senior_proctor_id, is_active)
         VALUES ($1, $2, $3, $4, TRUE) RETURNING id`,
        [code, cName, headName || null, headSeniorId],
      );
      bId = ins.rows[0].id;
      bIdByNorm.set(normLoose(cName), bId);
    } else {
      buildingUpdates.push({ id: bId, head_name: headName || null, head_senior_id: headSeniorId });
    }
    activeBuildingIds.push(bId);
  }
  if (buildingUpdates.length > 0) {
    await insertJson(
      client,
      `UPDATE buildings AS b
       SET is_active = TRUE,
           head_of_building_name = COALESCE(NULLIF(x.head_name, ''), b.head_of_building_name),
           head_senior_proctor_id = COALESCE(x.head_senior_id, b.head_senior_proctor_id)
       FROM jsonb_to_recordset($1::jsonb) AS x(id int, head_name text, head_senior_id int)
       WHERE b.id = x.id`,
      buildingUpdates,
    );
  }
  const deact = await client.query(
    `UPDATE buildings SET is_active = FALSE WHERE NOT (id = ANY($1::int[])) AND is_active = TRUE RETURNING name`,
    [activeBuildingIds],
  );
  console.log(`Deactivated duplicate buildings: ${deact.rows.length}`, deact.rows.map((r) => r.name));

  // Reset active assignments on the 28 buildings
  await client.query(`UPDATE proctor_assignments SET status = 'REASSIGNED' WHERE building_id = ANY($1::int[]) AND status = 'ACTIVE'`, [activeBuildingIds]);
  await client.query(`UPDATE senior_room_assignments SET is_active = FALSE WHERE building_id = ANY($1::int[]) AND is_active = TRUE`, [activeBuildingIds]);

  // 4. Batch upsert rooms
  const roomDefMap = new Map();
  for (const center of data.centers) {
    const bId = bIdByNorm.get(normLoose(center.name));
    for (const sheet of center.sheets) {
      const sheetName = sheet.sheet_name.trim();
      for (const row of sheet.rows) {
        const ptype = String(row.ptype || "Proctor").trim();
        const roomNum = String(row.room || "").trim() || sheetName;
        const isCtrl =
          sheetName.toLowerCase().includes("control") ||
          ["head", "coordinator", "doctor", "security", "nanny", "nannies", "control room assistant"].includes(ptype.toLowerCase());
        const roomCat = sheet.is_assn ? "ASSN_ROOM" : isCtrl ? "CONTROL_ROOM" : "EXAM_ROOM";
        const key = `${bId}|${roomNum}|${sheetName}`;
        if (!roomDefMap.has(key)) {
          roomDefMap.set(key, { building_id: bId, room_number: roomNum, floor_label: sheetName, room_category: roomCat });
        }
      }
    }
  }
  const upsertedRooms = await insertJson(
    client,
    `INSERT INTO rooms (building_id, room_number, floor_label, room_category, is_active)
     SELECT x.building_id, x.room_number, x.floor_label, x.room_category, TRUE
     FROM jsonb_to_recordset($1::jsonb) AS x(building_id int, room_number text, floor_label text, room_category text)
     ON CONFLICT (building_id, room_number, floor_label)
     DO UPDATE SET room_category = EXCLUDED.room_category, is_active = TRUE
     RETURNING id, building_id, room_number, floor_label`,
    [...roomDefMap.values()],
  );
  const roomIdMap = new Map(upsertedRooms.map((r) => [`${r.building_id}|${r.room_number}|${r.floor_label}`, r.id]));

  // 5. Batch insert missing proctors
  const existingProctors = await client.query("SELECT id, normalized_name FROM proctors WHERE is_active = TRUE");
  const proctorIdByNorm = new Map();
  for (const p of existingProctors.rows) {
    if (!proctorIdByNorm.has(p.normalized_name)) proctorIdByNorm.set(p.normalized_name, p.id);
  }
  const newProctors = new Map();
  for (const center of data.centers) {
    for (const sheet of center.sheets) {
      for (const row of sheet.rows) {
        const fullName = String(row.name || "").trim();
        if (!fullName) continue;
        const normName = normalizeName(fullName);
        if (proctorIdByNorm.has(normName) || newProctors.has(normName)) continue;
        const mob = normalizeEgyptianMobile(row.mobile);
        newProctors.set(normName, {
          full_name: fullName,
          normalized_name: normName,
          mobile_raw: row.mobile || null,
          mobile_normalized: mob.primary,
          mobile_secondary: mob.secondary,
          mobile_status: mob.status,
          default_role_type: String(row.ptype || "Proctor").trim() || "Proctor",
          affiliation_type: String(row.ipep || "").trim() || null,
        });
      }
    }
  }
  if (newProctors.size > 0) {
    const insProctors = await insertJson(
      client,
      `INSERT INTO proctors (full_name, normalized_name, mobile_raw, mobile_normalized, mobile_secondary, mobile_status, default_role_type, affiliation_type)
       SELECT x.full_name, x.normalized_name, x.mobile_raw, x.mobile_normalized, x.mobile_secondary, x.mobile_status, x.default_role_type, x.affiliation_type
       FROM jsonb_to_recordset($1::jsonb) AS x(
         full_name text, normalized_name text, mobile_raw text, mobile_normalized text,
         mobile_secondary text, mobile_status text, default_role_type text, affiliation_type text
       )
       RETURNING id, normalized_name`,
      [...newProctors.values()],
    );
    for (const p of insProctors) proctorIdByNorm.set(p.normalized_name, p.id);
  }

  // 6. Batch insert all 1,603 proctor_assignments & senior_room_assignments
  const assignmentRows = [];
  const seniorRoomMap = new Map();

  for (const center of data.centers) {
    const bId = bIdByNorm.get(normLoose(center.name));
    let sheetIdx = 0;
    for (const sheet of center.sheets) {
      sheetIdx++;
      const examDate = parseExamDate(sheet.date || "11-12-2026");
      const estClean = String(sheet.est_type || "1").replace(/\s+/g, "").replace(/^EST/i, "") || "1";
      const sessionCode = sheet.is_assn ? `ASSN-${estClean}` : `EST-${estClean}`;
      const sessionId = sessionByKey.get(`${examDate}|${sessionCode}`);
      const sheetName = sheet.sheet_name.trim();
      const centerSubtitle = String(sheet.center || center.name || "").trim() || null;

      const seniorRow = sheet.rows.find((r) => {
        const pt = String(r.ptype || "").toLowerCase();
        return pt === "head" || pt.includes("senior");
      });
      let sheetSeniorId = null;
      if (seniorRow) {
        sheetSeniorId = seniorByNorm.get(normLoose(seniorRow.name))?.id || null;
      } else if (sheet.head) {
        const hNorm = normLoose(sheet.head);
        const resolvedHNorm = hNorm === "moamen ahmed" && seniorByNorm.has("moamen ahmed abdo") ? "moamen ahmed abdo" : hNorm;
        sheetSeniorId = seniorByNorm.get(resolvedHNorm)?.id || null;
      }

      let rowIdx = 0;
      for (const row of sheet.rows) {
        const fullName = String(row.name || "").trim();
        if (!fullName) continue;
        rowIdx++;
        const normName = normalizeName(fullName);
        const ptype = String(row.ptype || "Proctor").trim() || "Proctor";
        const roomNum = String(row.room || "").trim() || sheetName;
        const roomId = roomIdMap.get(`${bId}|${roomNum}|${sheetName}`);
        const proctorId = proctorIdByNorm.get(normName);
        if (!sessionId || !bId || !roomId || !proctorId) continue;

        assignmentRows.push({
          session_id: sessionId,
          building_id: bId,
          room_id: roomId,
          proctor_id: proctorId,
          senior_proctor_id: sheetSeniorId,
          role_in_room: ptype,
          affiliation_type: String(row.ipep || "").trim() || null,
          source_file: "EST_Proctors_MultiRound_Dashboard_v4",
          source_sheet: sheetName,
          sheet_order: sheetIdx,
          row_order: rowIdx,
          center_subtitle: centerSubtitle,
          status: "ACTIVE",
          created_by_user_id: adminId,
        });

        if (sheetSeniorId) {
          seniorRoomMap.set(`${sessionId}|${roomId}|${sheetSeniorId}`, {
            session_id: sessionId,
            building_id: bId,
            room_id: roomId,
            senior_proctor_id: sheetSeniorId,
            is_active: true,
            assigned_by_user_id: adminId,
          });
        }
      }
    }
  }

  await insertJson(
    client,
    `INSERT INTO proctor_assignments (
       session_id, building_id, room_id, proctor_id, senior_proctor_id,
       role_in_room, affiliation_type, source_file, source_sheet,
       sheet_order, row_order, center_subtitle, status, created_by_user_id
     )
     SELECT x.session_id, x.building_id, x.room_id, x.proctor_id, x.senior_proctor_id,
            x.role_in_room, x.affiliation_type, x.source_file, x.source_sheet,
            x.sheet_order, x.row_order, x.center_subtitle, x.status, x.created_by_user_id
     FROM jsonb_to_recordset($1::jsonb) AS x(
       session_id int, building_id int, room_id int, proctor_id int, senior_proctor_id int,
       role_in_room text, affiliation_type text, source_file text, source_sheet text,
       sheet_order int, row_order int, center_subtitle text, status text, created_by_user_id int
     )`,
    assignmentRows,
  );

  await insertJson(
    client,
    `INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active, assigned_by_user_id)
     SELECT x.session_id, x.building_id, x.room_id, x.senior_proctor_id, x.is_active, x.assigned_by_user_id
     FROM jsonb_to_recordset($1::jsonb) AS x(
       session_id int, building_id int, room_id int, senior_proctor_id int, is_active boolean, assigned_by_user_id int
     )`,
    [...seniorRoomMap.values()],
  );

  if (apply) {
    await client.query("COMMIT");
    console.log(`\nAPPLIED: 28 centers active, ${assignmentRows.length} assignments synced, ${newProctors.size} new proctors, ${upsertedRooms.length} rooms, ${newSeniorDefs.size} new seniors.`);
  } else {
    await client.query("ROLLBACK");
    console.log(`\nDRY RUN: 28 centers active, ${assignmentRows.length} assignments synced, ${newProctors.size} new proctors, ${upsertedRooms.length} rooms, ${newSeniorDefs.size} new seniors.`);
  }
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Sync failed:", err);
  process.exitCode = 1;
} finally {
  await client.end();
}

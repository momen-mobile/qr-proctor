// Syncs missing people, seniors, rooms, and assignments from `proctor regester/`
// Excel workbooks into PostgreSQL, and links buildings.head_senior_proctor_id.
//
// Dry run by default; pass --apply to write changes.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import pg from "pg";
import { loadLocalEnv } from "./env.mjs";
import { hashPassword } from "../lib/db.mjs";
import {
  normalizeName,
  normalizeEgyptianMobile,
  parseExamDate,
} from "../lib/excel_importer.mjs";

const require = createRequire(import.meta.url);
const XLSX = require("xlsx");

loadLocalEnv();
const apply = process.argv.includes("--apply");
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

function parseWorkbookSheets(filePath) {
  const wb = XLSX.readFile(filePath);
  const out = [];
  for (const sname of wb.SheetNames) {
    if (sname.toLowerCase().includes("list") || sname.toLowerCase().includes("dropdown")) continue;
    const ws = wb.Sheets[sname];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    let hdrIdx = -1;
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const c0 = String(rows[r]?.[0] ?? "").trim().toLowerCase();
      if (c0 === "no." || c0 === "no") {
        hdrIdx = r;
        break;
      }
    }
    if (hdrIdx === -1) continue;

    let dateMeta = "";
    let estMeta = "1";
    for (let r = 0; r < hdrIdx; r++) {
      for (let c = 0; c < Math.min(rows[r]?.length || 0, 10); c++) {
        const v = String(rows[r]?.[c] ?? "").trim();
        if (v.toLowerCase().startsWith("date")) {
          dateMeta = v.replace(/^date\s*:?\s*/i, "").trim() || String(rows[r]?.[c + 1] ?? "").trim();
        }
        if (v.toLowerCase().startsWith("est")) {
          estMeta = v.replace(/^est\s*(type)?\s*:?\s*/i, "").trim() || String(rows[r]?.[c + 1] ?? "").trim() || "1";
        }
      }
    }

    const mergedRooms = new Map();
    for (const m of ws["!merges"] || []) {
      if (m?.s?.c === 5 && m?.e?.c === 5 && m.s.r > hdrIdx) {
        const tv = String(rows[m.s.r]?.[5] ?? "").trim();
        for (let rr = m.s.r; rr <= m.e.r; rr++) mergedRooms.set(rr, tv);
      }
    }

    const dateIso = parseExamDate(dateMeta);
    const estNum = estMeta.replace(/\D/g, "") || "1";
    const sessionCode = `EST-${estNum}`;
    const isAssn = sname.toLowerCase().includes("assn");

    let currentSeniorName = "";
    const parsed = [];
    for (let r = hdrIdx + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const noV = String(row[0] ?? "").trim();
      const fullName = String(row[1] ?? "").trim();
      if (!noV && fullName.toLowerCase() === "head") break;
      if (!noV || !fullName) continue;
      const roleType = String(row[2] ?? "").trim() || "Proctor";
      const rawMob = String(row[3] ?? "").trim();
      const affiliation = String(row[4] ?? "").trim();
      const roomVal = (mergedRooms.has(r) ? mergedRooms.get(r) : String(row[5] ?? "").trim()) || sname;
      const roleLower = roleType.toLowerCase();
      if (roleLower === "head" || roleLower.includes("senior")) {
        currentSeniorName = fullName;
      }
      parsed.push({
        sheet_name: sname,
        exam_date: dateIso,
        session_code: sessionCode,
        is_assn: isAssn,
        full_name: fullName,
        normalized_name: normalizeName(fullName),
        role_type: roleType,
        mobile_raw: rawMob,
        mobile: normalizeEgyptianMobile(rawMob),
        affiliation,
        room: roomVal,
        senior_name: currentSeniorName || null,
      });
    }
    out.push({ sheet_name: sname, dateIso, sessionCode, rows: parsed });
  }
  return out;
}

const client = new pg.Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");

  const adminRes = await client.query("SELECT id FROM users WHERE role = 'ADMIN' ORDER BY id ASC LIMIT 1");
  const adminId = adminRes.rows[0]?.id || 1;

  const sessionsRes = await client.query("SELECT id, session_code, exam_date::text AS exam_date FROM examination_sessions");
  const sessionIdByKey = new Map(sessionsRes.rows.map((s) => [`${s.exam_date}|${s.session_code}`, s.id]));

  const buildingsRes = await client.query("SELECT id, name, head_of_building_name, head_senior_proctor_id FROM buildings WHERE is_active = TRUE");
  const buildingByName = new Map(buildingsRes.rows.map((b) => [normLoose(b.name), b]));

  const seniorsRes = await client.query("SELECT id, user_id, full_name, normalized_name, mobile_normalized, is_head_of_building FROM senior_proctors WHERE is_active = TRUE");
  const seniorByNorm = new Map(seniorsRes.rows.map((s) => [normLoose(s.normalized_name || s.full_name), s]));

  const usersRes = await client.query("SELECT username FROM users");
  const usedUsernames = new Set(usersRes.rows.map((u) => u.username));

  const proctorsRes = await client.query("SELECT id, normalized_name, COALESCE(mobile_normalized, '') AS mobile_normalized FROM proctors WHERE is_active = TRUE");
  const proctorByName = new Map();
  for (const p of proctorsRes.rows) {
    if (!proctorByName.has(p.normalized_name)) proctorByName.set(p.normalized_name, p.id);
  }

  const defaultSeniorPass = process.env.EST_DEFAULT_SENIOR_PASS || "Senior@2026";
  const seniorCreds = await hashPassword(defaultSeniorPass);

  async function ensureSenior(fullName, mobileNorm, isHead = false) {
    const norm = normLoose(fullName);
    if (!norm) return null;
    if (seniorByNorm.has(norm)) {
      const existing = seniorByNorm.get(norm);
      if (isHead && !existing.is_head_of_building) {
        await client.query("UPDATE senior_proctors SET is_head_of_building = TRUE WHERE id = $1", [existing.id]);
        existing.is_head_of_building = true;
      }
      if (mobileNorm && !existing.mobile_normalized) {
        await client.query("UPDATE senior_proctors SET mobile_normalized = $1 WHERE id = $2", [mobileNorm, existing.id]);
        existing.mobile_normalized = mobileNorm;
      }
      return existing.id;
    }

    const base = norm.replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 24) || "senior";
    let username = base;
    let i = 2;
    while (usedUsernames.has(username)) username = `${base}${i++}`;
    usedUsernames.add(username);

    const uRes = await client.query(
      `INSERT INTO users (username, full_name, role, password_hash, password_salt)
       VALUES ($1, $2, 'SENIOR', $3, $4) RETURNING id`,
      [username, fullName, seniorCreds.hash, seniorCreds.salt],
    );
    const spRes = await client.query(
      `INSERT INTO senior_proctors (user_id, full_name, normalized_name, mobile_normalized, is_head_of_building)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [uRes.rows[0].id, fullName, norm, mobileNorm || null, isHead],
    );
    const spObj = {
      id: spRes.rows[0].id,
      user_id: uRes.rows[0].id,
      full_name: fullName,
      normalized_name: norm,
      mobile_normalized: mobileNorm || null,
      is_head_of_building: isHead,
    };
    seniorByNorm.set(norm, spObj);
    console.log(`+ Created Senior: ${fullName} (username=${username}, isHead=${isHead})`);
    return spObj.id;
  }

  // 1. Ensure the 3 missing seniors from Excel tables exist in senior_proctors
  const extraSeniors = [
    { name: "Manar Hussein Ali", mobile: "01066572935", isHead: false },
    { name: "Mohammed Eid Ali", mobile: "01555172999", isHead: false },
    { name: "Abdel Rahman Essam", mobile: null, isHead: false },
  ];
  for (const s of extraSeniors) {
    await ensureSenior(s.name, s.mobile, s.isHead);
  }

  // 2. Sync Deraya-(Proctors Register)-(EST1+2) (1).xlsx into Deraya building
  const derayaBuilding = buildingByName.get("deraya");
  if (!derayaBuilding) throw new Error("Deraya building not found in DB");

  const derayaFile = path.resolve("proctor regester/Deraya-(Proctors Register)-(EST1+2) (1).xlsx");
  const derayaSheets = parseWorkbookSheets(derayaFile);

  let roomsAdded = 0;
  let proctorsAdded = 0;
  let assignmentsAdded = 0;
  let seniorRoomsAdded = 0;

  for (const sheet of derayaSheets) {
    const sessionId = sessionIdByKey.get(`${sheet.dateIso}|${sheet.sessionCode}`);
    if (!sessionId) {
      console.log(`! Skipping sheet ${sheet.sheet_name}: no session for ${sheet.dateIso}|${sheet.sessionCode}`);
      continue;
    }

    // Find sheet-level senior (first Head or Senior row in sheet)
    const seniorRow = sheet.rows.find((r) => {
      const rl = r.role_type.toLowerCase();
      return rl === "head" || rl.includes("senior");
    });
    let sheetSeniorId = null;
    if (seniorRow) {
      sheetSeniorId = await ensureSenior(
        seniorRow.full_name,
        seniorRow.mobile.primary,
        seniorRow.role_type.toLowerCase() === "head",
      );
    }

    for (const r of sheet.rows) {
      const isCtrl =
        r.sheet_name.toLowerCase().includes("control") ||
        ["head", "coordinator", "doctor", "security", "nanny", "nannies", "control room assistant"].includes(
          r.role_type.toLowerCase(),
        );
      const roomCategory = r.is_assn ? "ASSN_ROOM" : isCtrl ? "CONTROL_ROOM" : "EXAM_ROOM";

      // Ensure room exists
      const roomRes = await client.query(
        `INSERT INTO rooms (building_id, room_number, floor_label, room_category)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (building_id, room_number, floor_label)
         DO UPDATE SET room_category = EXCLUDED.room_category
         RETURNING id, (xmax = 0) AS inserted`,
        [derayaBuilding.id, r.room, r.sheet_name, roomCategory],
      );
      const roomId = roomRes.rows[0].id;
      if (roomRes.rows[0].inserted) roomsAdded++;

      // Ensure proctor exists
      let proctorId = proctorByName.get(r.normalized_name);
      if (!proctorId) {
        const pRes = await client.query(
          `INSERT INTO proctors (full_name, normalized_name, mobile_raw, mobile_normalized, mobile_secondary, mobile_status, default_role_type, affiliation_type)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           RETURNING id`,
          [
            r.full_name,
            r.normalized_name,
            r.mobile_raw || null,
            r.mobile.primary || null,
            r.mobile.secondary || null,
            r.mobile.status,
            r.role_type || "Proctor",
            r.affiliation || null,
          ],
        );
        proctorId = pRes.rows[0].id;
        proctorByName.set(r.normalized_name, proctorId);
        proctorsAdded++;
      }

      // Ensure proctor_assignment exists for this session + proctor + room
      const existingAssign = await client.query(
        `SELECT id FROM proctor_assignments
         WHERE session_id = $1 AND proctor_id = $2 AND building_id = $3 AND status = 'ACTIVE'
         LIMIT 1`,
        [sessionId, proctorId, derayaBuilding.id],
      );
      if (existingAssign.rows.length === 0) {
        await client.query(
          `INSERT INTO proctor_assignments (
             session_id, building_id, room_id, proctor_id, senior_proctor_id,
             role_in_room, affiliation_type, source_file, source_sheet, status, created_by_user_id
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ACTIVE', $10)`,
          [
            sessionId,
            derayaBuilding.id,
            roomId,
            proctorId,
            sheetSeniorId,
            r.role_type || "Proctor",
            r.affiliation || null,
            "Deraya-(Proctors Register)-(EST1+2) (1).xlsx",
            r.sheet_name,
            adminId,
          ],
        );
        assignmentsAdded++;
      }

      // Ensure senior_room_assignment exists
      if (sheetSeniorId) {
        const existingSra = await client.query(
          `SELECT id FROM senior_room_assignments
           WHERE session_id = $1 AND room_id = $2 AND senior_proctor_id = $3 AND is_active = TRUE
           LIMIT 1`,
          [sessionId, roomId, sheetSeniorId],
        );
        if (existingSra.rows.length === 0) {
          await client.query(
            `INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active, assigned_by_user_id)
             VALUES ($1, $2, $3, $4, TRUE, $5)`,
            [sessionId, derayaBuilding.id, roomId, sheetSeniorId, adminId],
          );
          seniorRoomsAdded++;
        }
      }
    }
  }

  // 3. Link Map International Schools senior_room_assignments for Abdel Rahman Essam if missing
  const abdelSenior = seniorByNorm.get("abdel rahman essam");
  const mapBuilding = buildingByName.get("map international schools");
  if (abdelSenior && mapBuilding) {
    const mapRooms = await client.query(
      `SELECT DISTINCT pa.session_id, pa.room_id
       FROM proctor_assignments pa
       JOIN proctors p ON p.id = pa.proctor_id
       WHERE pa.building_id = $1 AND p.normalized_name = 'abdel rahman essam' AND pa.status = 'ACTIVE'`,
      [mapBuilding.id],
    );
    for (const mr of mapRooms.rows) {
      const ex = await client.query(
        `SELECT id FROM senior_room_assignments WHERE session_id = $1 AND room_id = $2 AND senior_proctor_id = $3 AND is_active = TRUE LIMIT 1`,
        [mr.session_id, mr.room_id, abdelSenior.id],
      );
      if (ex.rows.length === 0) {
        await client.query(
          `INSERT INTO senior_room_assignments (session_id, building_id, room_id, senior_proctor_id, is_active, assigned_by_user_id)
           VALUES ($1, $2, $3, $4, TRUE, $5)`,
          [mr.session_id, mapBuilding.id, mr.room_id, abdelSenior.id, adminId],
        );
        seniorRoomsAdded++;
      }
    }
  }

  // 4. Link buildings.head_senior_proctor_id for all buildings
  let headsLinked = 0;
  for (const b of buildingsRes.rows) {
    if (b.head_senior_proctor_id) continue;
    const normHead = normLoose(b.head_of_building_name);
    let match = seniorByNorm.get(normHead);
    // Handle "Moamen Ahmed" -> "Moamen Ahmed Abdo" for Deraya University
    if (!match && normHead === "moamen ahmed") {
      match = seniorByNorm.get("moamen ahmed abdo");
    }
    if (match) {
      await client.query(
        `UPDATE buildings SET head_senior_proctor_id = $1 WHERE id = $2 AND head_senior_proctor_id IS NULL`,
        [match.id, b.id],
      );
      if (!match.is_head_of_building) {
        await client.query(`UPDATE senior_proctors SET is_head_of_building = TRUE WHERE id = $1`, [match.id]);
      }
      headsLinked++;
    } else {
      console.log(`! Unmatched head for building "${b.name}": "${b.head_of_building_name}"`);
    }
  }

  if (apply) {
    await client.query("COMMIT");
    console.log(`\nAPPLIED: roomsAdded=${roomsAdded}, proctorsAdded=${proctorsAdded}, assignmentsAdded=${assignmentsAdded}, seniorRoomsAdded=${seniorRoomsAdded}, headsLinked=${headsLinked}`);
  } else {
    await client.query("ROLLBACK");
    console.log(`\nDRY RUN: roomsAdded=${roomsAdded}, proctorsAdded=${proctorsAdded}, assignmentsAdded=${assignmentsAdded}, seniorRoomsAdded=${seniorRoomsAdded}, headsLinked=${headsLinked}`);
    console.log("Re-run with --apply to commit.");
  }
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Sync failed:", err);
  process.exitCode = 1;
} finally {
  await client.end();
}

import pg from "pg";
import { INITIAL_SEED_RECORDS } from "../lib/seed_data.mjs";
import { hashPassword } from "../lib/db.mjs";
import { loadLocalEnv } from "./env.mjs";

loadLocalEnv();

const { Client } = pg;
const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DATABASE_URL is required.");
  process.exit(1);
}

function slugCode(name, used) {
  const base = String(name)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24) || "BLDG";
  let code = base;
  let i = 2;
  while (used.has(code)) {
    code = `${base.slice(0, 21)}_${i++}`;
  }
  used.add(code);
  return code;
}

async function insertJson(client, sql, rows, chunkSize = 300) {
  const output = [];
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const result = await client.query(sql, [JSON.stringify(chunk)]);
    output.push(...result.rows);
  }
  return output;
}

const client = new Client({ connectionString });
await client.connect();

try {
  await client.query("BEGIN");

  const existing = await client.query("SELECT COUNT(*)::int AS c FROM examinations");
  if (existing.rows[0].c > 0) {
    console.log("Seed skipped: examinations table is not empty.");
    await client.query("ROLLBACK");
    await client.end();
    process.exit(0);
  }

  const adminRows = await client.query("SELECT id FROM users WHERE username = 'admin' LIMIT 1");
  let adminId;
  if (adminRows.rows.length > 0) {
    adminId = adminRows.rows[0].id;
  } else {
    const pass = process.env.EST_DEFAULT_ADMIN_PASS || "Admin@EST2026!";
    const { hash, salt } = await hashPassword(pass);
    const inserted = await client.query(
      `INSERT INTO users (username, full_name, email, role, password_hash, password_salt)
       VALUES ('admin', 'EST Operations Administrator', 'admin@est.edu.eg', 'ADMIN', $1, $2)
       RETURNING id`,
      [hash, salt],
    );
    adminId = inserted.rows[0].id;
  }

  const exam = await client.query(
    `INSERT INTO examinations (code, name, round_label, start_date, end_date, status)
     VALUES ('EST-DEC-2026', 'EST December 2026 Examination', 'December 2026 Round', '2026-12-11', '2026-12-12', 'ACTIVE')
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
  );
  const examId = exam.rows[0].id;

  // Sessions
  const sessionMap = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    const key = `${r.exam_date}|${r.session_code}`;
    if (!sessionMap.has(key)) {
      sessionMap.set(key, {
        examination_id: examId,
        session_code: r.session_code,
        session_name: r.session_name,
        exam_date: r.exam_date,
        est_type: r.est_type,
        status: "IN_PROGRESS",
      });
    }
  }
  const sessions = await insertJson(
    client,
    `INSERT INTO examination_sessions
       (examination_id, session_code, session_name, exam_date, est_type, status)
     SELECT x.examination_id, x.session_code, x.session_name, x.exam_date, x.est_type, x.status
     FROM jsonb_to_recordset($1::jsonb) AS x(
       examination_id int, session_code text, session_name text, exam_date date,
       est_type text, status text
     )
     ON CONFLICT (examination_id, exam_date, session_code)
     DO UPDATE SET session_name = EXCLUDED.session_name
     RETURNING id, session_code, exam_date::text AS exam_date`,
    [...sessionMap.values()],
  );
  const sessionIds = new Map(sessions.map((s) => [`${s.exam_date}|${s.session_code}`, s.id]));

  // Buildings
  const existingBuildings = await client.query("SELECT id, code, name FROM buildings");
  const buildingIds = new Map(existingBuildings.rows.map((b) => [b.name, b.id]));
  const usedCodes = new Set(existingBuildings.rows.map((b) => b.code).filter(Boolean));

  const newBuildings = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    if (!r.building || buildingIds.has(r.building) || newBuildings.has(r.building)) continue;
    newBuildings.set(r.building, {
      code: slugCode(r.building, usedCodes),
      name: r.building,
      head_of_building_name: r.head_of_building || null,
    });
  }
  if (newBuildings.size > 0) {
    const rows = await insertJson(
      client,
      `INSERT INTO buildings (code, name, head_of_building_name)
       SELECT x.code, x.name, x.head_of_building_name
       FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, head_of_building_name text)
       ON CONFLICT (name) DO UPDATE
         SET head_of_building_name = COALESCE(NULLIF(EXCLUDED.head_of_building_name, ''), buildings.head_of_building_name)
       RETURNING id, name`,
      [...newBuildings.values()],
    );
    for (const b of rows) buildingIds.set(b.name, b.id);
  }

  // Rooms
  const roomRows = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    const buildingId = buildingIds.get(r.building);
    if (!buildingId || !r.room) continue;
    const key = `${buildingId}|${r.room}|${r.sheet_name}`;
    if (roomRows.has(key)) continue;
    const isCtrl =
      r.sheet_name.toLowerCase().includes("control") ||
      ["head", "coordinator", "doctor", "security", "nanny", "nannies"].includes(
        String(r.role_type || "").toLowerCase(),
      );
    roomRows.set(key, {
      building_id: buildingId,
      room_number: r.room,
      floor_label: r.sheet_name,
      room_category: r.is_assn ? "ASSN_ROOM" : isCtrl ? "CONTROL_ROOM" : "EXAM_ROOM",
    });
  }
  const rooms = await insertJson(
    client,
    `INSERT INTO rooms (building_id, room_number, floor_label, room_category)
     SELECT x.building_id, x.room_number, x.floor_label, x.room_category
     FROM jsonb_to_recordset($1::jsonb) AS x(
       building_id int, room_number text, floor_label text, room_category text
     )
     ON CONFLICT (building_id, room_number, floor_label)
     DO UPDATE SET room_category = EXCLUDED.room_category
     RETURNING id, building_id, room_number, floor_label`,
    [...roomRows.values()],
  );
  const roomIds = new Map(
    rooms.map((r) => [`${r.building_id}|${r.room_number}|${r.floor_label}`, r.id]),
  );

  // Senior proctors (users + profiles)
  const existingSeniors = await client.query(
    "SELECT id, normalized_name, user_id FROM senior_proctors",
  );
  const seniorIds = new Map(existingSeniors.rows.map((s) => [s.normalized_name, s.id]));

  const seniorDefs = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    const name = String(r.senior_name || "").trim();
    if (!name) continue;
    const norm = name.replace(/\s+/g, " ").trim().toLowerCase();
    if (!seniorDefs.has(norm)) {
      seniorDefs.set(norm, {
        normalized_name: norm,
        full_name: name,
        is_head_of_building: false,
      });
    }
    if (norm === String(r.head_of_building || "").trim().toLowerCase()) {
      seniorDefs.get(norm).is_head_of_building = true;
    }
  }

  const existingUsernames = await client.query("SELECT username FROM users");
  const usedUsernames = new Set(existingUsernames.rows.map((u) => u.username));
  const newSeniorNames = [...seniorDefs.keys()].filter((norm) => !seniorIds.has(norm));
  if (newSeniorNames.length > 0) {
    const pass = process.env.EST_DEFAULT_SENIOR_PASS || "Senior@2026";
    const creds = await hashPassword(pass);
    const userRows = newSeniorNames.map((norm) => {
      const def = seniorDefs.get(norm);
      const base = norm.replace(/[^a-z0-9]+/g, ".").replace(/^\.+|\.+$/g, "").slice(0, 24) || "senior";
      let username = base;
      let i = 2;
      while (usedUsernames.has(username)) username = `${base}${i++}`;
      usedUsernames.add(username);
      return {
        username,
        full_name: def.full_name,
        role: "SENIOR",
        password_hash: creds.hash,
        password_salt: creds.salt,
        norm,
      };
    });
    const insertedUsers = await insertJson(
      client,
      `INSERT INTO users (username, full_name, role, password_hash, password_salt)
       SELECT x.username, x.full_name, x.role, x.password_hash, x.password_salt
       FROM jsonb_to_recordset($1::jsonb) AS x(
         username text, full_name text, role text, password_hash text, password_salt text, norm text
       )
       RETURNING id, username`,
      userRows,
    );
    const userIdByUsername = new Map(insertedUsers.map((u) => [u.username, u.id]));
    const seniorRows = userRows.map((u) => ({
      user_id: userIdByUsername.get(u.username),
      full_name: u.full_name,
      normalized_name: u.norm,
      is_head_of_building: seniorDefs.get(u.norm).is_head_of_building,
    }));
    const insertedSeniors = await insertJson(
      client,
      `INSERT INTO senior_proctors (user_id, full_name, normalized_name, is_head_of_building)
       SELECT x.user_id, x.full_name, x.normalized_name, x.is_head_of_building
       FROM jsonb_to_recordset($1::jsonb) AS x(
         user_id int, full_name text, normalized_name text, is_head_of_building boolean
       )
       RETURNING id, normalized_name`,
      seniorRows,
    );
    for (const s of insertedSeniors) seniorIds.set(s.normalized_name, s.id);
  }

  // Proctors
  const existingProctors = await client.query(
    "SELECT id, normalized_name, COALESCE(mobile_normalized, '') AS mobile_normalized FROM proctors",
  );
  const proctorIds = new Map(
    existingProctors.rows.map((p) => [`${p.normalized_name}|${p.mobile_normalized}`, p.id]),
  );

  const newProctors = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    if (!r.full_name) continue;
    const mobile = r.mobile_normalized || "";
    const key = `${r.normalized_name}|${mobile}`;
    if (proctorIds.has(key) || newProctors.has(key)) continue;
    newProctors.set(key, {
      full_name: r.full_name,
      normalized_name: r.normalized_name,
      mobile_raw: r.mobile_raw || null,
      mobile_normalized: mobile || null,
      mobile_secondary: r.mobile_secondary || null,
      mobile_status: ["VALID", "MISSING", "INVALID"].includes(r.mobile_status)
        ? r.mobile_status
        : "MISSING",
      default_role_type: r.role_type || "Proctor",
      affiliation_type: r.affiliation || null,
    });
  }
  if (newProctors.size > 0) {
    const inserted = await insertJson(
      client,
      `INSERT INTO proctors (
         full_name, normalized_name, mobile_raw, mobile_normalized, mobile_secondary,
         mobile_status, default_role_type, affiliation_type
       )
       SELECT x.full_name, x.normalized_name, x.mobile_raw, x.mobile_normalized, x.mobile_secondary,
              x.mobile_status, x.default_role_type, x.affiliation_type
       FROM jsonb_to_recordset($1::jsonb) AS x(
         full_name text, normalized_name text, mobile_raw text, mobile_normalized text,
         mobile_secondary text, mobile_status text, default_role_type text, affiliation_type text
       )
       RETURNING id, normalized_name, COALESCE(mobile_normalized, '') AS mobile_normalized`,
      [...newProctors.values()],
    );
    for (const p of inserted) proctorIds.set(`${p.normalized_name}|${p.mobile_normalized}`, p.id);
  }

  // Assignments
  const assignmentRows = [];
  for (const r of INITIAL_SEED_RECORDS) {
    if (!r.full_name) continue;
    const sessionKey = `${r.exam_date}|${r.session_code}`;
    const sessionId = sessionIds.get(sessionKey);
    const buildingId = buildingIds.get(r.building);
    const roomId = roomIds.get(`${buildingId}|${r.room}|${r.sheet_name}`);
    const proctorId = proctorIds.get(`${r.normalized_name}|${r.mobile_normalized || ""}`);
    const seniorNorm = String(r.senior_name || "").replace(/\s+/g, " ").trim().toLowerCase();
    const seniorId = seniorNorm ? seniorIds.get(seniorNorm) : null;
    if (!sessionId || !buildingId || !roomId || !proctorId) continue;
    assignmentRows.push({
      session_id: sessionId,
      building_id: buildingId,
      room_id: roomId,
      proctor_id: proctorId,
      senior_proctor_id: seniorId || null,
      role_in_room: r.role_type || "Proctor",
      affiliation_type: r.affiliation || null,
      source_file: "EST_December_2026_Chat_Data",
      source_sheet: r.sheet_name,
      source_row_json: r,
      status: "ACTIVE",
      created_by_user_id: adminId,
    });
  }

  await insertJson(
    client,
    `INSERT INTO proctor_assignments (
       session_id, building_id, room_id, proctor_id, senior_proctor_id,
       role_in_room, affiliation_type, source_file, source_sheet, source_row_json,
       status, created_by_user_id
     )
     SELECT x.session_id, x.building_id, x.room_id, x.proctor_id, x.senior_proctor_id,
            x.role_in_room, x.affiliation_type, x.source_file, x.source_sheet, x.source_row_json,
            x.status, x.created_by_user_id
     FROM jsonb_to_recordset($1::jsonb) AS x(
       session_id int, building_id int, room_id int, proctor_id int, senior_proctor_id int,
       role_in_room text, affiliation_type text, source_file text, source_sheet text,
       source_row_json jsonb, status text, created_by_user_id int
     )`,
    assignmentRows,
  );

  // Senior room assignments
  const seniorRoomRows = new Map();
  for (const r of INITIAL_SEED_RECORDS) {
    const sessionId = sessionIds.get(`${r.exam_date}|${r.session_code}`);
    const buildingId = buildingIds.get(r.building);
    const roomId = roomIds.get(`${buildingId}|${r.room}|${r.sheet_name}`);
    const seniorNorm = String(r.senior_name || "").replace(/\s+/g, " ").trim().toLowerCase();
    const seniorId = seniorNorm ? seniorIds.get(seniorNorm) : null;
    if (!sessionId || !buildingId || !roomId || !seniorId) continue;
    seniorRoomRows.set(`${sessionId}|${roomId}|${seniorId}`, {
      session_id: sessionId,
      building_id: buildingId,
      room_id: roomId,
      senior_proctor_id: seniorId,
      is_active: true,
      assigned_by_user_id: adminId,
    });
  }
  await insertJson(
    client,
    `INSERT INTO senior_room_assignments
       (session_id, building_id, room_id, senior_proctor_id, is_active, assigned_by_user_id)
     SELECT x.session_id, x.building_id, x.room_id, x.senior_proctor_id, x.is_active, x.assigned_by_user_id
     FROM jsonb_to_recordset($1::jsonb) AS x(
       session_id int, building_id int, room_id int, senior_proctor_id int,
       is_active boolean, assigned_by_user_id int
     )`,
    [...seniorRoomRows.values()],
  );

  await client.query("COMMIT");
  console.log(
    `Seed complete: ${assignmentRows.length} assignments, ${newProctors.size} new proctors, ` +
      `${newSeniorNames.length} new seniors, ${newBuildings.size} new buildings, ${roomRows.size} rooms.`,
  );
} catch (err) {
  await client.query("ROLLBACK");
  console.error("Seed failed:", err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}

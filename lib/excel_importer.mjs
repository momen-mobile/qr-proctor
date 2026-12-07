import * as XLSX from "xlsx";

export function normalizeName(name) {
  if (!name) return "";
  return String(name).replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

export function normalizeEgyptianMobile(raw) {
  if (raw === null || raw === undefined) return { primary: null, secondary: null, status: "MISSING" };
  const rawStr = String(raw).replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
  if (!rawStr || ["-", "—", "N/A", "n/a", "0", "0.0"].includes(rawStr)) return { primary: null, secondary: null, status: "MISSING" };
  const parts = rawStr.split(/[\n/,;|]+|\s{2,}/).map((p) => p.trim()).filter(Boolean);
  const validNums = [];
  let invalidFound = false;
  for (const p of parts) {
    let digits = p.replace(/\D/g, "");
    if (!digits) continue;
    if (digits.startsWith("0020")) digits = "0" + digits.slice(4);
    else if (digits.startsWith("20") && digits.length === 12) digits = "0" + digits.slice(2);
    else if (digits.length === 10 && digits.startsWith("1")) digits = "0" + digits;
    if (/^01[0125]\d{8}$/.test(digits)) {
      if (!validNums.includes(digits)) validNums.push(digits);
    } else {
      invalidFound = true;
    }
  }
  if (validNums.length === 0 && !invalidFound) return { primary: null, secondary: null, status: "MISSING" };
  if (invalidFound && validNums.length === 0) return { primary: null, secondary: null, status: "INVALID" };
  return { primary: validNums[0], secondary: validNums[1] || null, status: invalidFound ? "INVALID" : "VALID" };
}

export function parseExamDate(rawDate) {
  if (!rawDate) return new Date().toISOString().slice(0, 10);
  const cleaned = String(rawDate).replace(/\s+/g, "");
  const m = cleaned.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) return `${String(Number(m[3])).padStart(4, "0")}-${String(Number(m[2])).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`;
  return cleaned;
}

export function inferBuildingName(centerMeta, filename) {
  if (centerMeta) {
    const base = centerMeta.split(/\s+-\s+/)[0].trim();
    if (base) return base;
  }
  return String(filename || "Building").replace(/\.xlsx?$/i, "").trim();
}

function uniqueBuildingCode(name, usedCodes) {
  const base =
    String(name)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 24) || "BLDG";
  let code = base;
  let i = 2;
  while (usedCodes.has(code)) code = `${base.slice(0, 21)}_${i++}`;
  usedCodes.add(code);
  return code;
}

function getCellStr(ws, r, c) {
  const cell = ws[XLSX.utils.encode_cell({ r, c })];
  return cell && cell.v !== undefined && cell.v !== null ? String(cell.v).trim() : "";
}

export function inspectWorkbook(arrayBuffer, filename) {
  const wb = XLSX.read(arrayBuffer, { type: "array" });
  return {
    filename,
    worksheets: wb.SheetNames.map((sname) => ({ sheet_name: sname })),
  };
}

export function parseAndValidateExcel(arrayBuffer, filename, options = {}) {
  const { examName = "EST December 2026 Examination", examCode = "EST-DEC-2026" } = options;
  const wb = XLSX.read(arrayBuffer, { type: "array" });
  const parsedRows = [];
  const errors = [];
  const warnings = [];

  for (const sname of wb.SheetNames) {
    if (sname.toLowerCase().includes("list") || sname.toLowerCase().includes("dropdown")) continue;
    const ws = wb.Sheets[sname];
    if (!ws["!ref"]) continue;
    const range = XLSX.utils.decode_range(ws["!ref"]);
    let hdrRow = -1;
    for (let r = 0; r <= Math.min(range.e.r, 24); r++) {
      if (getCellStr(ws, r, 0).toLowerCase() in { "no.": 1, "no": 1 }) { hdrRow = r; break; }
    }
    if (hdrRow === -1) continue;

    let centerMeta = "", dateMeta = "", estMeta = "1";
    for (let r = 0; r < hdrRow; r++) {
      for (let c = 0; c <= Math.min(range.e.c, 10); c++) {
        const v = getCellStr(ws, r, c);
        if (v.toLowerCase().startsWith("center")) centerMeta = v.replace(/^center\s*:?\s*/i, "").trim() || getCellStr(ws, r, c + 1);
        if (v.toLowerCase().startsWith("date")) dateMeta = v.replace(/^date\s*:?\s*/i, "").trim() || getCellStr(ws, r, c + 1);
        if (v.toLowerCase().startsWith("est")) estMeta = v.replace(/^est\s*(type)?\s*:?\s*/i, "").trim() || getCellStr(ws, r, c + 1) || "1";
      }
    }

    const mergedRooms = new Map();
    (ws["!merges"] || []).forEach((m) => {
      if (m.s.c === 5 && m.e.c === 5 && m.s.r > hdrRow) {
        const tv = getCellStr(ws, m.s.r, 5);
        for (let rr = m.s.r; rr <= m.e.r; rr++) mergedRooms.set(rr, tv);
      }
    });

    const dateIso = parseExamDate(dateMeta);
    const bldg = inferBuildingName(centerMeta, filename);
    const sessionCode = `EST-${estMeta}`;
    const sessionName = `EST Type ${estMeta} (${dateIso})`;

    for (let r = hdrRow + 1; r <= range.e.r; r++) {
      const noV = getCellStr(ws, r, 0);
      const fullName = getCellStr(ws, r, 1);
      if (!noV && fullName.toLowerCase() === "head") break;
      if (!noV || !fullName) continue;
      const roleType = getCellStr(ws, r, 2) || "Proctor";
      const rawMob = getCellStr(ws, r, 3);
      const roomVal = mergedRooms.has(r) ? mergedRooms.get(r) : getCellStr(ws, r, 5);
      const mob = normalizeEgyptianMobile(rawMob);
      parsedRows.push({
        sheet_name: sname, excel_row: r + 1, exam_name: examName, exam_code: examCode,
        exam_date: dateIso, session_code: sessionCode, session_name: sessionName, est_type: estMeta,
        is_assn: false, building: bldg, room: roomVal || "UNASSIGNED", floor_label: sname,
        head_of_building: "", senior_name: "", employee_id: null, full_name: fullName,
        normalized_name: normalizeName(fullName), role_type: roleType, affiliation: null,
        mobile_raw: rawMob, mobile_normalized: mob.primary, mobile_secondary: mob.secondary,
        mobile_status: mob.status, severity: mob.status === "VALID" ? "VALID" : "WARNING",
        is_duplicate: false, is_conflict: false, raw_row: { name: fullName, mobile: rawMob, room: roomVal }
      });
    }
  }

  const warningRows = parsedRows.filter((r) => r.mobile_status !== "VALID").length;
  return {
    summary: {
      filename,
      exam_name: examName,
      exam_code: examCode,
      total_rows: parsedRows.length,
      valid_rows: parsedRows.length,
      warning_rows: warningRows,
      duplicate_rows: 0,
      conflict_rows: 0,
      error_rows: 0,
    },
    records: parsedRows,
    errors,
    warnings,
  };
}

export async function commitImportRecords(sql, env, previewData, actorUserId) {
  const { summary, records } = previewData;

  const insertChunked = async (buildQuery, rows, chunkSize = 400) => {
    const output = [];
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      const result = await buildQuery(chunk);
      output.push(...result);
    }
    return output;
  };

  const examDates = records.map((r) => String(r.exam_date || "")).filter(Boolean).sort();
  const startDate = examDates[0] || new Date().toISOString().slice(0, 10);
  const endDate = examDates[examDates.length - 1] || startDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    throw new Error("The import contains an invalid examination date.");
  }

  const exRows = await sql`
    INSERT INTO examinations (code, name, round_label, start_date, end_date, status)
    VALUES (${summary.exam_code}, ${summary.exam_name}, ${summary.exam_name}, ${startDate}, ${endDate}, 'ACTIVE')
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date
    RETURNING id
  `;
  const examId = exRows[0].id;

  const sessionDefs = new Map();
  for (const rec of records) {
    sessionDefs.set(`${rec.exam_date}|${rec.session_code}`, {
      examination_id: examId,
      session_code: rec.session_code,
      session_name: rec.session_name,
      exam_date: rec.exam_date,
      est_type: rec.est_type,
      status: "IN_PROGRESS",
    });
  }
  const sessions = await insertChunked(
    (chunk) => sql`
      INSERT INTO examination_sessions
        (examination_id, session_code, session_name, exam_date, est_type, status)
      SELECT x.examination_id, x.session_code, x.session_name, x.exam_date, x.est_type, x.status
      FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS x(
        examination_id int, session_code text, session_name text, exam_date date,
        est_type text, status text
      )
      ON CONFLICT (examination_id, exam_date, session_code)
      DO UPDATE SET session_name = EXCLUDED.session_name
      RETURNING id, session_code, exam_date::text AS exam_date
    `,
    [...sessionDefs.values()],
  );
  const sessionIds = new Map(sessions.map((s) => [`${s.exam_date}|${s.session_code}`, s.id]));

  const existingBuildings = await sql`SELECT id, code, name FROM buildings`;
  const buildingIdByName = new Map(existingBuildings.map((b) => [b.name, b.id]));
  const usedCodes = new Set(existingBuildings.map((b) => b.code).filter(Boolean));
  const newBuildings = new Map();
  for (const rec of records) {
    if (!buildingIdByName.has(rec.building) && !newBuildings.has(rec.building)) {
      newBuildings.set(rec.building, {
        code: uniqueBuildingCode(rec.building, usedCodes),
        name: rec.building,
      });
    }
  }
  const insertedBuildings = await insertChunked(
    (chunk) => sql`
      INSERT INTO buildings (code, name)
      SELECT x.code, x.name
      FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS x(code text, name text)
      ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
      RETURNING id, name
    `,
    [...newBuildings.values()],
  );
  for (const b of insertedBuildings) buildingIdByName.set(b.name, b.id);

  const roomDefs = new Map();
  for (const rec of records) {
    const buildingId = buildingIdByName.get(rec.building);
    if (!buildingId) continue;
    roomDefs.set(`${buildingId}|${rec.room}|${rec.floor_label}`, {
      building_id: buildingId,
      room_number: rec.room,
      floor_label: rec.floor_label,
      room_category: "EXAM_ROOM",
    });
  }
  const rooms = await insertChunked(
    (chunk) => sql`
      INSERT INTO rooms (building_id, room_number, floor_label, room_category)
      SELECT x.building_id, x.room_number, x.floor_label, x.room_category
      FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS x(
        building_id int, room_number text, floor_label text, room_category text
      )
      ON CONFLICT (building_id, room_number, floor_label)
      DO UPDATE SET room_category = EXCLUDED.room_category
      RETURNING id, building_id, room_number, floor_label
    `,
    [...roomDefs.values()],
  );
  const roomIds = new Map(
    rooms.map((r) => [`${r.building_id}|${r.room_number}|${r.floor_label}`, r.id]),
  );

  const existingProctors = await sql`
    SELECT id, normalized_name, COALESCE(mobile_normalized, '') AS mobile_normalized
    FROM proctors
  `;
  const proctorIds = new Map(
    existingProctors.map((p) => [`${p.normalized_name}|${p.mobile_normalized}`, p.id]),
  );
  const newProctors = new Map();
  for (const rec of records) {
    const key = `${rec.normalized_name}|${rec.mobile_normalized || ""}`;
    if (!proctorIds.has(key) && !newProctors.has(key)) {
      newProctors.set(key, {
        full_name: rec.full_name,
        normalized_name: rec.normalized_name,
        mobile_raw: rec.mobile_raw || null,
        mobile_normalized: rec.mobile_normalized || null,
        mobile_secondary: rec.mobile_secondary || null,
        mobile_status: rec.mobile_status || "MISSING",
        default_role_type: rec.role_type || "Proctor",
        affiliation_type: rec.affiliation || null,
      });
    }
  }
  const insertedProctors = await insertChunked(
    (chunk) => sql`
      INSERT INTO proctors (
        full_name, normalized_name, mobile_raw, mobile_normalized, mobile_secondary,
        mobile_status, default_role_type, affiliation_type
      )
      SELECT x.full_name, x.normalized_name, x.mobile_raw, x.mobile_normalized, x.mobile_secondary,
             x.mobile_status, x.default_role_type, x.affiliation_type
      FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS x(
        full_name text, normalized_name text, mobile_raw text, mobile_normalized text,
        mobile_secondary text, mobile_status text, default_role_type text, affiliation_type text
      )
      RETURNING id, normalized_name, COALESCE(mobile_normalized, '') AS mobile_normalized
    `,
    [...newProctors.values()],
  );
  for (const p of insertedProctors) {
    proctorIds.set(`${p.normalized_name}|${p.mobile_normalized}`, p.id);
  }

  const assignmentDefs = new Map();
  for (const rec of records) {
    const sessionId = sessionIds.get(`${rec.exam_date}|${rec.session_code}`);
    const buildingId = buildingIdByName.get(rec.building);
    const roomId = roomIds.get(`${buildingId}|${rec.room}|${rec.floor_label}`);
    const proctorId = proctorIds.get(`${rec.normalized_name}|${rec.mobile_normalized || ""}`);
    if (!sessionId || !buildingId || !roomId || !proctorId) continue;
    const key = `${sessionId}|${roomId}|${proctorId}|${rec.role_type || "Proctor"}`;
    if (assignmentDefs.has(key)) continue;
    assignmentDefs.set(key, {
      session_id: sessionId,
      building_id: buildingId,
      room_id: roomId,
      proctor_id: proctorId,
      role_in_room: rec.role_type || "Proctor",
      source_file: summary.filename,
      source_sheet: rec.sheet_name,
      status: "ACTIVE",
      created_by_user_id: actorUserId,
    });
  }
  await insertChunked(
    (chunk) => sql`
      INSERT INTO proctor_assignments (
        session_id, building_id, room_id, proctor_id, role_in_room,
        source_file, source_sheet, status, created_by_user_id
      )
      SELECT x.session_id, x.building_id, x.room_id, x.proctor_id, x.role_in_room,
             x.source_file, x.source_sheet, x.status, x.created_by_user_id
      FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS x(
        session_id int, building_id int, room_id int, proctor_id int, role_in_room text,
        source_file text, source_sheet text, status text, created_by_user_id int
      )
    `,
    [...assignmentDefs.values()],
  );

  return {
    examination_id: examId,
    imported_count: assignmentDefs.size,
    skipped_count: Math.max(0, records.length - assignmentDefs.size),
    created_seniors: [],
  };
}

// Fill senior_proctors.mobile_normalized from the proctor register sheets.
//
// The sheets carry a mobile for almost every senior row; the database has none.
// Dry run by default. --apply only fills rows that are currently empty and never
// touches a number that is already stored.
//
// Usage:
//   node scripts/backfill-senior-mobiles.mjs "path/to/sheets" [--apply]

import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";

import { getSql } from "../lib/db.mjs";

function normaliseName(value) {
  return String(value ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/[^A-Za-z0-9\u0600-\u06FF ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Store the same shape the proctors table uses: 01xxxxxxxxx
function normaliseMobile(value) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (!digits) return null;
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length >= 12) digits = digits.slice(2);
  if (digits.length === 10) digits = `0${digits}`;
  if (digits.length !== 11 || !digits.startsWith("01")) return null;
  return digits;
}

function mask(mobile) {
  return mobile ? `${mobile.slice(0, 4)}****${mobile.slice(-2)}` : "—";
}

function readSheetPeople(file) {
  const workbook = XLSX.read(fs.readFileSync(file), { type: "buffer" });
  const people = [];
  for (const sheetName of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, blankrows: false });
    const headerIndex = rows.findIndex((row) => row.some((cell) => String(cell || "").trim().toLowerCase() === "name"));
    if (headerIndex === -1) continue;
    for (let i = headerIndex + 1; i < rows.length; i += 1) {
      const row = rows[i] || [];
      const name = String(row[1] || "").trim();
      if (!name) continue;
      const type = String(row[2] || "").trim();
      // A head of building is a senior row in the database, and the sheets list
      // him as a "Head" person row with his own mobile.
      if (!/senior|head/i.test(type)) continue;
      people.push({ name, type, mobile: normaliseMobile(row[3]) });
    }
  }
  return people;
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const fallbackIndex = args.indexOf("--fallback");
  const fallbackRaw = fallbackIndex === -1 ? null : args[fallbackIndex + 1];
  const folder = args.find((arg, index) => !arg.startsWith("--") && index !== fallbackIndex + 1);
  if (!folder) {
    console.error("Usage: node scripts/backfill-senior-mobiles.mjs <folder-with-xlsx> [--apply] [--fallback <mobile>]");
    process.exitCode = 1;
    return;
  }

  const files = fs
    .readdirSync(folder)
    .filter((name) => name.toLowerCase().endsWith(".xlsx"))
    .map((name) => path.join(folder, name));
  if (!files.length) {
    console.error(`No .xlsx files in ${folder}`);
    process.exitCode = 1;
    return;
  }

  const byName = new Map();
  const conflicts = [];
  for (const file of files) {
    for (const person of readSheetPeople(file)) {
      const key = normaliseName(person.name);
      if (!key) continue;
      if (!person.mobile) continue;
      const existing = byName.get(key);
      if (existing && existing.mobile !== person.mobile) {
        conflicts.push({ name: person.name, a: existing.mobile, b: person.mobile, file: path.basename(file) });
        continue;
      }
      if (!existing) byName.set(key, { name: person.name, mobile: person.mobile, file: path.basename(file) });
    }
  }

  const seniors = await getSql({})`
    SELECT id, full_name, mobile_normalized
    FROM senior_proctors
    WHERE is_active = TRUE
    ORDER BY full_name ASC
  `;

  const buildings = await getSql({})`
    SELECT id, name, head_of_building_name, head_of_building_mobile
    FROM buildings
    WHERE is_active = TRUE
    ORDER BY name ASC
  `;

  const seniorPlan = [];
  const seniorAlready = [];
  const seniorUnmatched = [];
  for (const senior of seniors) {
    const hit = byName.get(normaliseName(senior.full_name));
    const stored = String(senior.mobile_normalized || "").replace(/\D/g, "");
    if (stored) {
      seniorAlready.push(senior);
      continue;
    }
    if (hit) seniorPlan.push({ row: senior, mobile: hit.mobile, file: hit.file });
    else seniorUnmatched.push(senior);
  }

  const buildingPlan = [];
  const buildingAlready = [];
  const buildingUnmatched = [];
  for (const building of buildings) {
    const stored = String(building.head_of_building_mobile || "").replace(/\D/g, "");
    if (stored) {
      buildingAlready.push(building);
      continue;
    }
    const hit = byName.get(normaliseName(building.head_of_building_name));
    if (hit) buildingPlan.push({ row: building, mobile: hit.mobile, file: hit.file });
    else buildingUnmatched.push(building);
  }

  console.log(`sheets read: ${files.length}`);
  console.log(`seniors in the database: ${seniors.length} | already have a number: ${seniorAlready.length}`);
  console.log(`senior numbers found in the sheets: ${seniorPlan.length}`);
  for (const item of seniorPlan) console.log(`  ${item.row.full_name}  ->  ${mask(item.mobile)}  (${item.file})`);
  if (seniorUnmatched.length) {
    console.log(`\nseniors with no number in the sheets (${seniorUnmatched.length}):`);
    for (const row of seniorUnmatched) console.log(`  ${row.full_name}`);
  }

  console.log(`\nbuildings in the database: ${buildings.length} | already have a head number: ${buildingAlready.length}`);
  console.log(`head numbers found in the sheets: ${buildingPlan.length}`);
  for (const item of buildingPlan) console.log(`  ${item.row.name} / ${item.row.head_of_building_name}  ->  ${mask(item.mobile)}  (${item.file})`);
  if (buildingUnmatched.length) {
    console.log(`\nbuildings with no head number in the sheets (${buildingUnmatched.length}):`);
    for (const row of buildingUnmatched) console.log(`  ${row.name} / ${row.head_of_building_name || "(no head name)"}`);
  }

  if (conflicts.length) {
    console.log(`\ntwo different numbers in the sheets, skipped (${conflicts.length}):`);
    for (const conflict of conflicts) {
      console.log(`  ${conflict.name}: ${mask(conflict.a)} vs ${mask(conflict.b)} (${conflict.file})`);
    }
  }

  const fallback = normaliseMobile(fallbackRaw);
  if (fallbackRaw && !fallback) {
    console.error(`\n--fallback ${fallbackRaw} is not an Egyptian mobile number. Nothing written.`);
    process.exitCode = 1;
    return;
  }
  if (fallback) {
    console.log(`\nfallback for everyone still empty: ${mask(fallback)}`);
    console.log(`  seniors that would get the fallback: ${seniorUnmatched.length}`);
    console.log(`  buildings that would get the fallback: ${buildingUnmatched.length}`);
  }

  if (!apply) {
    console.log("\nDRY RUN: nothing written. Re-run with --apply (and --fallback <mobile>) to fill the numbers above.");
    return;
  }

  const counts = { seniorReal: 0, seniorFallback: 0, buildingReal: 0, buildingFallback: 0 };

  for (const item of seniorPlan) {
    const rows = await getSql({})`
      UPDATE senior_proctors
      SET mobile_normalized = ${item.mobile}
      WHERE id = ${item.row.id} AND COALESCE(mobile_normalized, '') = ''
      RETURNING id
    `;
    counts.seniorReal += rows.length;
  }

  for (const item of buildingPlan) {
    const rows = await getSql({})`
      UPDATE buildings
      SET head_of_building_mobile = ${item.mobile}
      WHERE id = ${item.row.id} AND COALESCE(head_of_building_mobile, '') = ''
      RETURNING id
    `;
    counts.buildingReal += rows.length;
  }

  if (fallback) {
    for (const row of seniorUnmatched) {
      const rows = await getSql({})`
        UPDATE senior_proctors
        SET mobile_normalized = ${fallback}
        WHERE id = ${row.id} AND COALESCE(mobile_normalized, '') = ''
        RETURNING id
      `;
      counts.seniorFallback += rows.length;
    }
    for (const row of buildingUnmatched) {
      const rows = await getSql({})`
        UPDATE buildings
        SET head_of_building_mobile = ${fallback}
        WHERE id = ${row.id} AND COALESCE(head_of_building_mobile, '') = ''
        RETURNING id
      `;
      counts.buildingFallback += rows.length;
    }
  }

  console.log("\nWRITTEN");
  console.log(`  senior_proctors: ${counts.seniorReal} real number(s), ${counts.seniorFallback} fallback number(s)`);
  console.log(`  buildings: ${counts.buildingReal} real head number(s), ${counts.buildingFallback} fallback head number(s)`);
  console.log("  no other column and no other row was touched.");
}

main().catch((err) => {
  console.error("failed:", err.message);
  process.exitCode = 1;
});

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
  const folder = args.find((arg) => !arg.startsWith("--"));
  if (!folder) {
    console.error("Usage: node scripts/backfill-senior-mobiles.mjs <folder-with-xlsx> [--apply]");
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

  const plan = [];
  const already = [];
  const unmatched = [];
  for (const senior of seniors) {
    const hit = byName.get(normaliseName(senior.full_name));
    const stored = String(senior.mobile_normalized || "").replace(/\D/g, "");
    if (stored) {
      already.push(senior);
      continue;
    }
    if (hit) plan.push({ senior, mobile: hit.mobile, file: hit.file });
    else unmatched.push(senior);
  }

  console.log(`sheets read: ${files.length}`);
  console.log(`seniors in the database: ${seniors.length} | already have a number: ${already.length}`);
  console.log(`can be filled from the sheets: ${plan.length}`);
  for (const item of plan) {
    console.log(`  ${item.senior.full_name}  ->  ${mask(item.mobile)}  (${item.file})`);
  }
  if (unmatched.length) {
    console.log(`\nno number found in the sheets (${unmatched.length}):`);
    for (const senior of unmatched) console.log(`  ${senior.full_name}`);
  }
  if (conflicts.length) {
    console.log(`\ntwo different numbers in the sheets, skipped (${conflicts.length}):`);
    for (const conflict of conflicts) {
      console.log(`  ${conflict.name}: ${mask(conflict.a)} vs ${mask(conflict.b)} (${conflict.file})`);
    }
  }

  if (!apply) {
    console.log("\nDRY RUN: nothing written. Re-run with --apply to fill the numbers above.");
    return;
  }

  let updated = 0;
  for (const item of plan) {
    const rows = await getSql({})`
      UPDATE senior_proctors
      SET mobile_normalized = ${item.mobile}
      WHERE id = ${item.senior.id} AND COALESCE(mobile_normalized, '') = ''
      RETURNING id
    `;
    if (rows.length > 0) updated += 1;
  }
  console.log(`\nfilled ${updated} senior number(s). Nothing else was touched.`);
}

main().catch((err) => {
  console.error("failed:", err.message);
  process.exitCode = 1;
});

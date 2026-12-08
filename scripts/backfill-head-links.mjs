// Backfill buildings.head_senior_proctor_id from the legacy text column.
//
// Dry run by default: prints the matches and writes nothing.
// Apply with:  node scripts/backfill-head-links.mjs --apply
//
// Matching is exact on a normalised full name (trim, collapse spaces, lowercase,
// strip Arabic diacritics). Anything that does not match exactly is reported as
// "needs a human" and is never written.

import { getSql } from "../lib/db.mjs";

function normalise(value) {
  return String(value ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

async function main() {
  const apply = process.argv.includes("--apply");
  const sql = getSql({});

  const buildings = await sql`
    SELECT b.id, b.name, b.head_of_building_name, b.head_senior_proctor_id
    FROM buildings b
    WHERE b.is_active = TRUE
    ORDER BY b.name ASC
  `;

  const seniors = await sql`
    SELECT sp.id, sp.full_name, sp.is_head_of_building, sp.is_active
    FROM senior_proctors sp
    WHERE sp.is_active = TRUE
    ORDER BY sp.full_name ASC
  `;

  const byName = new Map();
  for (const senior of seniors) {
    const key = normalise(senior.full_name);
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(senior);
  }

  const planned = [];
  const ambiguous = [];
  const unmatched = [];
  const alreadyLinked = [];

  for (const building of buildings) {
    if (building.head_senior_proctor_id) {
      alreadyLinked.push(building);
      continue;
    }
    const key = normalise(building.head_of_building_name);
    if (!key) {
      unmatched.push(building);
      continue;
    }
    const candidates = byName.get(key) || [];
    if (candidates.length === 1) {
      planned.push({ building, senior: candidates[0] });
    } else if (candidates.length > 1) {
      ambiguous.push({ building, candidates });
    } else {
      unmatched.push(building);
    }
  }

  console.log(`buildings: ${buildings.length} | already linked: ${alreadyLinked.length}`);
  console.log(`exact matches ready to link: ${planned.length}`);
  for (const item of planned) {
    console.log(`  ${item.building.name}  ->  #${item.senior.id} ${item.senior.full_name}`);
  }

  if (ambiguous.length) {
    console.log(`\nambiguous, skipped (${ambiguous.length}):`);
    for (const item of ambiguous) {
      console.log(`  ${item.building.name}: ${item.candidates.map((c) => `#${c.id} ${c.full_name}`).join(" / ")}`);
    }
  }

  if (unmatched.length) {
    console.log(`\nno matching senior, skipped (${unmatched.length}):`);
    for (const building of unmatched) {
      console.log(`  ${building.name}: head name = ${JSON.stringify(building.head_of_building_name || "")}`);
    }
  }

  const linkedIds = new Set(planned.map((item) => item.senior.id));
  for (const building of alreadyLinked) linkedIds.add(building.head_senior_proctor_id);
  const headsWithoutBuilding = seniors.filter(
    (senior) => senior.is_head_of_building && !linkedIds.has(senior.id),
  );
  if (headsWithoutBuilding.length) {
    console.log(`\nflagged is_head_of_building but no building will point at them (${headsWithoutBuilding.length}):`);
    for (const senior of headsWithoutBuilding) {
      console.log(`  #${senior.id} ${senior.full_name}`);
    }
  }

  if (!apply) {
    console.log("\nDRY RUN: nothing was written. Re-run with --apply to link the exact matches.");
    return;
  }

  if (!planned.length) {
    console.log("\nNothing to apply.");
    return;
  }

  let updated = 0;
  for (const item of planned) {
    const rows = await sql`
      UPDATE buildings
      SET head_senior_proctor_id = ${item.senior.id}
      WHERE id = ${item.building.id} AND head_senior_proctor_id IS NULL
      RETURNING id
    `;
    if (rows.length > 0) updated += 1;
  }
  console.log(`\nlinked ${updated} building(s). Existing links and all other columns untouched.`);
}

main().catch((err) => {
  console.error("failed:", err.message);
  process.exitCode = 1;
});

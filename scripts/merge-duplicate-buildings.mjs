// Report duplicate building rows. READ ONLY: this script never writes.
//
// A merge touches rooms, senior_room_assignments, proctor_assignments,
// attendance_sessions, attendance_records and buildings in one transaction, so it
// only runs after a human approves the groups printed here.
//
// Usage:  node scripts/merge-duplicate-buildings.mjs

import { getSql } from "../lib/db.mjs";

function normalise(value) {
  return String(value ?? "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Loose key: drop punctuation, the words that every center shares, and any
// parenthetical, so "Alexandria-Pharmacy" and "Alexandria - Faculty of Pharmacy"
// land in the same bucket.
function looseKey(value) {
  return normalise(value)
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9\u0600-\u06ff ]/g, " ")
    .replace(/\b(international|school|schools|university|college|faculty|of|for|the|building|in|cairo)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

async function main() {
  const sql = getSql({});

  const buildings = await sql`
    SELECT b.id, b.name, b.head_of_building_name, b.head_senior_proctor_id, b.is_active,
           (SELECT COUNT(*)::int FROM rooms r WHERE r.building_id = b.id) AS rooms,
           (SELECT COUNT(*)::int FROM senior_room_assignments s WHERE s.building_id = b.id) AS senior_assignments,
           (SELECT COUNT(*)::int FROM proctor_assignments p WHERE p.building_id = b.id) AS proctor_assignments,
           (SELECT COUNT(*)::int FROM attendance_sessions a WHERE a.building_id = b.id) AS attendance_sessions
    FROM buildings b
    WHERE b.is_active = TRUE
    ORDER BY b.name ASC
  `;

  const groups = [];
  const used = new Set();
  for (let i = 0; i < buildings.length; i += 1) {
    if (used.has(buildings[i].id)) continue;
    const group = [buildings[i]];
    for (let j = i + 1; j < buildings.length; j += 1) {
      if (used.has(buildings[j].id)) continue;
      const a = buildings[i];
      const b = buildings[j];
      const sameHead = normalise(a.head_of_building_name) === normalise(b.head_of_building_name) && normalise(a.head_of_building_name) !== "";
      const nameScore = similarity(looseKey(a.name), looseKey(b.name));
      if (sameHead && nameScore >= 0.6) {
        group.push(b);
        used.add(b.id);
      }
    }
    if (group.length > 1) {
      used.add(buildings[i].id);
      groups.push(group);
    }
  }

  if (!groups.length) {
    console.log("No duplicate building candidates found.");
    return;
  }

  console.log(`Duplicate building candidates: ${groups.length} group(s). READ ONLY, nothing written.\n`);
  groups.forEach((group, index) => {
    const keeper = [...group].sort(
      (x, y) => y.rooms - x.rooms || y.proctor_assignments - x.proctor_assignments,
    )[0];
    console.log(`Group ${index + 1}: head = ${group[0].head_of_building_name || "—"}`);
    for (const building of group) {
      const mark = building.id === keeper.id ? "KEEP" : "merge";
      console.log(
        `  [${mark}] #${building.id} ${building.name}\n` +
          `         rooms ${building.rooms}, senior assignments ${building.senior_assignments}, ` +
          `proctor assignments ${building.proctor_assignments}, attendance sessions ${building.attendance_sessions}`,
      );
    }
    console.log("");
  });

  // Second pass: same name, different head text. Reported, never merged
  // automatically, because a human has to say which head is the right one.
  const grouped = new Set(groups.flat().map((b) => b.id));
  const nameOnly = [];
  const seen = new Set();
  for (let i = 0; i < buildings.length; i += 1) {
    const a = buildings[i];
    if (grouped.has(a.id) || seen.has(a.id)) continue;
    const pair = [a];
    for (let j = i + 1; j < buildings.length; j += 1) {
      const b = buildings[j];
      if (grouped.has(b.id) || seen.has(b.id)) continue;
      if (similarity(looseKey(a.name), looseKey(b.name)) >= 0.85) {
        pair.push(b);
        seen.add(b.id);
      }
    }
    if (pair.length > 1) {
      seen.add(a.id);
      nameOnly.push(pair);
    }
  }
  if (nameOnly.length) {
    console.log(`\nName-only candidates, head names differ, check by hand (${nameOnly.length}):`);
    for (const pair of nameOnly) {
      console.log(`  ${pair.map((b) => `#${b.id} ${b.name} (head: ${b.head_of_building_name || "—"}, rooms ${b.rooms})`).join("  vs  ")}`);
    }
    console.log("");
  }

  const totalRooms = groups.reduce((sum, group) => sum + group.reduce((s, b) => s + b.rooms, 0), 0);
  console.log(`Rows that a merge would move: ${totalRooms} room(s) plus their assignments and attendance rows.`);
  console.log("Nothing was changed. A merge needs an explicit approval and a transaction per group.");
}

main().catch((err) => {
  console.error("failed:", err.message);
  process.exitCode = 1;
});

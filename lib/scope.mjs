// Scope resolution: which rooms and buildings a user may see and manage.
//
// ADMIN  -> everything
// HEAD   -> every active room in the building(s) he heads (control room included)
// SENIOR -> the rooms he is assigned to for the session, plus the rooms where a
//           proctor reports to him
// CO_SENIOR -> same as SENIOR (his own assignments), flagged so the UI can label him
// UNLINKED  -> a SENIOR login with no active senior_proctors row: no scope at all

function intArrayLiteral(ids) {
  const clean = Array.from(new Set((ids || []).map((v) => Number(v)).filter((v) => Number.isInteger(v) && v > 0)));
  return `{${clean.join(",")}}`;
}

export { intArrayLiteral };

function unauthorized(message) {
  const err = new Error(message);
  err.statusCode = 403;
  return err;
}

export async function resolveScope(sql, user, sessionId = null) {
  if (!user) {
    const err = new Error("Authentication required");
    err.statusCode = 401;
    throw err;
  }

  if (user.role === "ADMIN") {
    return {
      kind: "ADMIN",
      isAdmin: true,
      isHead: false,
      isCoSenior: false,
      seniorProctorId: null,
      seniorName: null,
      buildingIds: [],
      roomIds: null, // null means "all rooms"
      manageRoomIds: null,
      canManageAll: true,
    };
  }

  const spRows = await sql`
    SELECT sp.id, sp.full_name, sp.is_head_of_building, sp.is_co_senior, sp.reports_to_senior_proctor_id
    FROM senior_proctors sp
    WHERE sp.user_id = ${user.id} AND sp.is_active = TRUE
    LIMIT 1
  `;

  if (spRows.length === 0) {
    return {
      kind: "UNLINKED",
      isAdmin: false,
      isHead: false,
      isCoSenior: false,
      seniorProctorId: null,
      seniorName: null,
      buildingIds: [],
      roomIds: [],
      manageRoomIds: [],
      canManageAll: false,
    };
  }

  const sp = spRows[0];

  // Buildings this senior heads. The explicit link wins; the legacy
  // head_of_building_name text is only used while the link is still empty, so a
  // half-migrated database keeps working.
  const headBuildingRows = sp.is_head_of_building
    ? await sql`
        SELECT b.id
        FROM buildings b
        WHERE b.is_active = TRUE
          AND (
            b.head_senior_proctor_id = ${sp.id}
            OR (b.head_senior_proctor_id IS NULL AND lower(b.head_of_building_name) = lower(${sp.full_name}))
          )
      `
    : [];
  const buildingIds = headBuildingRows.map((row) => row.id);

  const viewRoomIds = new Set();
  const manageRoomIds = new Set();

  if (buildingIds.length > 0) {
    const buildingRooms = await sql`
      SELECT id FROM rooms
      WHERE is_active = TRUE AND building_id = ANY(${intArrayLiteral(buildingIds)}::int[])
    `;
    for (const row of buildingRooms) {
      viewRoomIds.add(row.id);
      manageRoomIds.add(row.id);
    }
  }

  // Rooms where this senior is the assigned senior. These are the rooms he may
  // start or rotate the QR for.
  const assignedRows = sessionId
    ? await sql`
        SELECT DISTINCT room_id FROM senior_room_assignments
        WHERE senior_proctor_id = ${sp.id} AND is_active = TRUE AND session_id = ${sessionId}
      `
    : await sql`
        SELECT DISTINCT room_id FROM senior_room_assignments
        WHERE senior_proctor_id = ${sp.id} AND is_active = TRUE
      `;
  for (const row of assignedRows) {
    if (row.room_id) {
      viewRoomIds.add(row.room_id);
      manageRoomIds.add(row.room_id);
    }
  }

  // Rooms where a proctor reports to this senior. Visible, but managing them
  // stays with whoever is assigned to the room.
  const reportsRows = sessionId
    ? await sql`
        SELECT DISTINCT room_id FROM proctor_assignments
        WHERE senior_proctor_id = ${sp.id} AND status = 'ACTIVE' AND room_id IS NOT NULL AND session_id = ${sessionId}
      `
    : await sql`
        SELECT DISTINCT room_id FROM proctor_assignments
        WHERE senior_proctor_id = ${sp.id} AND status = 'ACTIVE' AND room_id IS NOT NULL
      `;
  for (const row of reportsRows) {
    if (row.room_id) viewRoomIds.add(row.room_id);
  }

  const kind = buildingIds.length > 0 ? "HEAD" : sp.is_co_senior ? "CO_SENIOR" : "SENIOR";

  return {
    kind,
    isAdmin: false,
    isHead: buildingIds.length > 0,
    isCoSenior: Boolean(sp.is_co_senior),
    seniorProctorId: sp.id,
    seniorName: sp.full_name,
    reportsToSeniorProctorId: sp.reports_to_senior_proctor_id || null,
    buildingIds,
    roomIds: [...viewRoomIds],
    manageRoomIds: [...manageRoomIds],
    canManageAll: false,
  };
}

export function scopeLabel(scope) {
  if (!scope) return "";
  if (scope.kind === "ADMIN") return "Admin";
  if (scope.kind === "HEAD") return "Head of Building";
  if (scope.kind === "CO_SENIOR") return "Co-Senior";
  if (scope.kind === "SENIOR") return "Senior";
  return "No Access";
}

export function assertRoomInScope(scope, roomId) {
  if (scope.canManageAll) return;
  const ids = scope.manageRoomIds || [];
  if (!ids.includes(Number(roomId))) {
    throw unauthorized("Access denied for this room");
  }
}

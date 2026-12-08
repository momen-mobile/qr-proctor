import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireUser } from "../../lib/http.mjs";
import { ensureBoardShortLinks, issueSeniorBoardToken } from "../../lib/security.mjs";

/**
 * GET /api/print-sheets?building_id=&session_id=
 * Builds printable A4 paper register sheets 100% from PostgreSQL,
 * with a signed passwordless Senior/Head board_token attached to each sheet.
 */
export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN", "SENIOR"] });

    const url = new URL(request.url);
    const buildingIdFilter = Number(url.searchParams.get("building_id") || 0) || null;
    const sessionIdFilter = Number(url.searchParams.get("session_id") || 0) || null;

    const buildings = await sql`
      SELECT b.id, b.name,
             COALESCE(sph.full_name, b.head_of_building_name) AS head_name,
             b.head_senior_proctor_id
      FROM buildings b
      LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
      WHERE b.is_active = TRUE
      ORDER BY b.name ASC
    `;

    const sessions = await sql`
      SELECT id, session_code, session_name, exam_date::text AS exam_date, est_type, status
      FROM examination_sessions
      ORDER BY exam_date ASC, id ASC
    `;

    const rows = await sql`
      SELECT b.id AS building_id, b.name AS building_name,
             COALESCE(sph.full_name, b.head_of_building_name, '') AS head_name,
             b.head_senior_proctor_id,
             es.id AS session_id, es.session_code, es.session_name,
             es.exam_date::text AS exam_date, es.est_type,
             r.id AS room_id, r.room_number,
             COALESCE(NULLIF(r.floor_label, ''), es.session_code) AS sheet_name,
             r.room_category,
             COALESCE(sra_sp.id, pa.senior_proctor_id, b.head_senior_proctor_id) AS responsible_senior_id,
             COALESCE(sra_sp.full_name, pa_sp.full_name, sph.full_name, '') AS responsible_senior_name,
             p.id AS proctor_id,
             p.full_name,
             pa.role_in_room AS ptype,
             COALESCE(p.mobile_normalized, p.mobile_raw, '') AS mobile,
             COALESCE(pa.affiliation_type, p.affiliation_type, '') AS ipep
      FROM proctor_assignments pa
      JOIN proctors p ON p.id = pa.proctor_id
      JOIN rooms r ON r.id = pa.room_id
      JOIN buildings b ON b.id = pa.building_id
      JOIN examination_sessions es ON es.id = pa.session_id
      LEFT JOIN senior_proctors sph ON sph.id = b.head_senior_proctor_id
      LEFT JOIN senior_proctors pa_sp ON pa_sp.id = pa.senior_proctor_id
      LEFT JOIN LATERAL (
        SELECT sp2.id, sp2.full_name
        FROM senior_room_assignments s2
        JOIN senior_proctors sp2 ON sp2.id = s2.senior_proctor_id
        WHERE s2.session_id = pa.session_id AND s2.room_id = pa.room_id AND s2.is_active = TRUE
        LIMIT 1
      ) sra_sp ON TRUE
      WHERE pa.status = 'ACTIVE'
        AND r.is_active = TRUE
        AND b.is_active = TRUE
        AND (${buildingIdFilter}::int IS NULL OR b.id = ${buildingIdFilter})
        AND (${sessionIdFilter}::int IS NULL OR es.id = ${sessionIdFilter})
      ORDER BY b.name ASC, es.exam_date ASC, es.id ASC,
               CASE r.room_category WHEN 'CONTROL_ROOM' THEN 0 WHEN 'ASSN_ROOM' THEN 1 ELSE 2 END,
               sheet_name ASC,
               CASE WHEN lower(pa.role_in_room) LIKE '%head%' THEN 0
                    WHEN lower(pa.role_in_room) LIKE '%senior%' THEN 1
                    WHEN lower(pa.role_in_room) LIKE '%roaming%' THEN 2
                    WHEN lower(pa.role_in_room) LIKE '%control%' THEN 3
                    ELSE 4 END,
               r.room_number ASC,
               p.full_name ASC
    `;

    const sheetMap = new Map();
    const seniorIds = new Set();

    for (const r of rows) {
      const key = `${r.building_id}|${r.session_id}|${r.sheet_name}`;
      if (!sheetMap.has(key)) {
        const isAssn =
          r.room_category === "ASSN_ROOM" ||
          String(r.sheet_name || "").toLowerCase().includes("assn") ||
          String(r.session_code || "").toLowerCase().includes("assn");
        const seniorId = r.responsible_senior_id || r.head_senior_proctor_id || null;
        if (seniorId) seniorIds.add(seniorId);

        sheetMap.set(key, {
          key,
          building_id: r.building_id,
          building_name: r.building_name,
          head_name: r.head_name || "—",
          session_id: r.session_id,
          session_code: r.session_code,
          session_name: r.session_name,
          exam_date: r.exam_date,
          est_type: r.est_type,
          sheet_name: r.sheet_name,
          room_category: r.room_category,
          is_assn: isAssn,
          senior_id: seniorId,
          senior_name: r.responsible_senior_name || r.head_name || "—",
          rows: [],
        });
      }
      sheetMap.get(key).rows.push({
        proctor_id: r.proctor_id,
        room_id: r.room_id,
        name: r.full_name,
        ptype: r.ptype || "Proctor",
        mobile: r.mobile || "",
        ipep: r.ipep || "",
        room: r.room_number || "",
      });
    }

    const tokenBySeniorId = new Map();
    await Promise.all(
      [...seniorIds].map(async (sid) => {
        tokenBySeniorId.set(sid, await issueSeniorBoardToken(sid, env));
      }),
    );

    const shortEntries = [...sheetMap.values()]
      .filter((s) => s.senior_id)
      .map((s) => ({
        seniorProctorId: s.senior_id,
        sessionId: s.session_id,
        sheetName: s.sheet_name,
      }));
    const shortCodeMap = await ensureBoardShortLinks(sql, env, shortEntries);

    const sheets = [...sheetMap.values()].map((s) => ({
      ...s,
      board_token: s.senior_id ? tokenBySeniorId.get(s.senior_id) || null : null,
      short_code: s.senior_id
        ? shortCodeMap.get(`${s.senior_id}|${s.session_id || 0}|${String(s.sheet_name || "").trim()}`) || null
        : null,
    }));

    return jsonResponse({
      buildings,
      sessions,
      sheets,
    });
  } catch (err) {
    return errorResponse(err);
  }
}

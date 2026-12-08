import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, readJson, requireInt, requireText, requireUser } from "../../lib/http.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN", "SENIOR"] });

    const rounds = await sql`
      SELECT ex.id, ex.code, ex.name, ex.round_label,
             ex.start_date::text AS start_date, ex.end_date::text AS end_date, ex.status,
             COUNT(DISTINCT pa.building_id) FILTER (WHERE pa.status = 'ACTIVE')::int AS center_count,
             COUNT(pa.id) FILTER (WHERE pa.status = 'ACTIVE')::int AS assignment_count
      FROM examinations ex
      LEFT JOIN examination_sessions es ON es.examination_id = ex.id
      LEFT JOIN proctor_assignments pa ON pa.session_id = es.id
      GROUP BY ex.id
      ORDER BY ex.start_date ASC, ex.id ASC
    `;

    return jsonResponse({ rounds });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);
    const name = requireText(body.name, "name", { min: 2, max: 120 });
    const startDate = String(body.start_date || new Date().toISOString().slice(0, 10)).slice(0, 10);
    const endDate = String(body.end_date || startDate).slice(0, 10);
    const code = String(body.code || `EST-${Date.now().toString(36).toUpperCase()}`).slice(0, 40);

    const ins = await sql`
      INSERT INTO examinations (code, name, round_label, start_date, end_date, status)
      VALUES (${code}, ${name}, ${name}, ${startDate}, ${endDate}, 'PLANNED')
      RETURNING id, code, name, round_label, start_date::text AS start_date, end_date::text AS end_date, status
    `;
    return jsonResponse({ ok: true, round: ins[0] }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

export async function onRequestPatch({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"], requireCsrf: true });
    const body = await readJson(request);
    const id = requireInt(body.id, "id");
    const name = requireText(body.name, "name", { min: 2, max: 120 });

    const upd = await sql`
      UPDATE examinations
      SET name = ${name}, round_label = ${name}
      WHERE id = ${id}
      RETURNING id, code, name, round_label
    `;
    if (upd.length === 0) return jsonResponse({ error: "Round not found" }, 404);
    return jsonResponse({ ok: true, round: upd[0] });
  } catch (err) {
    return errorResponse(err);
  }
}

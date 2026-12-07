import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, requireUser } from "../../../lib/http.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"] });
    const rows = await sql`
      SELECT id, filename, status, total_rows, valid_rows, warning_rows, error_rows,
             created_at::text AS created_at, confirmed_at::text AS confirmed_at
      FROM import_batches
      ORDER BY created_at DESC
      LIMIT 50
    `;
    return jsonResponse({ batches: rows });
  } catch (err) {
    return errorResponse(err);
  }
}

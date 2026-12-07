import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, readJson, requireInt, requireUser } from "../../../lib/http.mjs";
import { commitImportRecords } from "../../../lib/excel_importer.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });
    const body = await readJson(request);
    const batchId = requireInt(body.batch_id, "batch_id");

    const rows = await sql`
      SELECT id, filename, status, summary_json
      FROM import_batches
      WHERE id = ${batchId} AND uploaded_by_user_id = ${user.id}
      LIMIT 1
    `;
    if (rows.length === 0) return jsonResponse({ error: "Import batch not found" }, 404);
    if (rows[0].status !== "PREVIEW") {
      return jsonResponse({ error: `Import batch is already ${rows[0].status}` }, 409);
    }

    const preview =
      typeof rows[0].summary_json === "string"
        ? JSON.parse(rows[0].summary_json)
        : rows[0].summary_json;
    if (!preview || !Array.isArray(preview.records)) {
      return jsonResponse({ error: "Import batch payload is invalid" }, 422);
    }

    const result = await commitImportRecords(sql, env, preview, user.id);
    await sql`
      UPDATE import_batches
      SET status = 'CONFIRMED', confirmed_at = NOW()
      WHERE id = ${batchId}
    `;
    return jsonResponse({ ok: true, batch_id: batchId, ...result });
  } catch (err) {
    return errorResponse(err);
  }
}

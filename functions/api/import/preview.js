import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, readJson, requireUser } from "../../../lib/http.mjs";
import { parseAndValidateExcel } from "../../../lib/excel_importer.mjs";

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });

    const body = await readJson(request);
    const filename = String(body.filename || "import.xlsx");
    if (!/\.xlsx?$/i.test(filename)) return jsonResponse({ error: "Only .xls/.xlsx files are supported" }, 400);
    const sheets = Array.isArray(body.sheets) ? body.sheets : [];
    if (!sheets.length) return jsonResponse({ error: "Excel sheets payload is required" }, 400);

    const examName = String(body.exam_name || "EST December 2026 Examination");
    const examCode = String(body.exam_code || "EST-DEC-2026");
    const preview = parseAndValidateExcel(sheets, filename, { examName, examCode });

    const batchRows = await sql`
      INSERT INTO import_batches (
        filename, uploaded_by_user_id, status, total_rows, valid_rows,
        duplicate_rows, warning_rows, error_rows, summary_json
      ) VALUES (
        ${filename}, ${user.id}, 'PREVIEW', ${preview.summary.total_rows}, ${preview.summary.valid_rows},
        ${preview.summary.duplicate_rows}, ${preview.summary.warning_rows}, ${preview.summary.error_rows},
        ${JSON.stringify(preview)}::jsonb
      ) RETURNING id, created_at::text AS created_at
    `;

    return jsonResponse({
      batch_id: batchRows[0].id,
      created_at: batchRows[0].created_at,
      summary: preview.summary,
      sample_records: preview.records.slice(0, 25),
      total_preview_records: preview.records.length,
    }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

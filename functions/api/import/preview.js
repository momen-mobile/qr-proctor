import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, requireUser } from "../../../lib/http.mjs";
import { parseAndValidateExcel } from "../../../lib/excel_importer.mjs";

const MAX_FILE_BYTES = 8 * 1024 * 1024;

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN"] });

    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file === "string") return jsonResponse({ error: "Excel file is required" }, 400);
    if (file.size > MAX_FILE_BYTES) return jsonResponse({ error: "File is larger than 8 MB" }, 413);

    const filename = String(file.name || "import.xlsx");
    if (!/\.xlsx?$/i.test(filename)) return jsonResponse({ error: "Only .xls/.xlsx files are supported" }, 400);

    const arrayBuffer = await file.arrayBuffer();
    const examName = String(form.get("exam_name") || "EST December 2026 Examination");
    const examCode = String(form.get("exam_code") || "EST-DEC-2026");
    const preview = parseAndValidateExcel(arrayBuffer, filename, { examName, examCode });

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

import { getSql } from "../../../lib/db.mjs";
import { errorResponse, requireUser } from "../../../lib/http.mjs";
import {
  REPORT_TYPES,
  buildReportPayload,
  generateExcelBufferFromRows,
} from "../../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"] });
    const url = new URL(request.url);
    const type = String(url.searchParams.get("type") || "FULL_EXAM").toUpperCase();
    if (!REPORT_TYPES[type]) {
      return new Response(JSON.stringify({ error: "Unknown report type" }), {
        status: 400,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    const filters = {
      examination_id: url.searchParams.get("examination_id"),
      session_id: url.searchParams.get("session_id"),
      building_id: url.searchParams.get("building_id"),
      room_id: url.searchParams.get("room_id"),
      senior_id: url.searchParams.get("senior_id"),
    };
    const report = await buildReportPayload(sql, type, filters);
    const bytes = generateExcelBufferFromRows(report.title, report.rows);
    const filename = `${type.toLowerCase()}_report_${new Date().toISOString().slice(0, 10)}.xlsx`;

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

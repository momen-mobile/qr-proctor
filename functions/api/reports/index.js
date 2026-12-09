import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, requireUser } from "../../../lib/http.mjs";
import { REPORT_TYPES, buildReportPayload } from "../../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    await requireUser(request, sql, { roles: ["ADMIN"] });
    const url = new URL(request.url);
    const type = String(url.searchParams.get("type") || "FULL_EXAM").toUpperCase();
    if (!REPORT_TYPES[type]) return jsonResponse({ error: "Unknown report type" }, 400);

    const filters = {
      examination_id: url.searchParams.get("examination_id"),
      session_id: url.searchParams.get("session_id"),
      building_id: url.searchParams.get("building_id"),
      room_id: url.searchParams.get("room_id"),
      senior_id: url.searchParams.get("senior_id"),
    };
    const report = await buildReportPayload(sql, type, filters);
    return jsonResponse({ type, ...report, row_count: report.rows.length });
  } catch (err) {
    return errorResponse(err);
  }
}

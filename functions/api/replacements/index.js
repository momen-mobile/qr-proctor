import { getSql, jsonResponse } from "../../../lib/db.mjs";
import {
  errorResponse,
  getClientIp,
  readJson,
  requireInt,
  requireText,
  requireUser,
} from "../../../lib/http.mjs";
import { requestReplacement } from "../../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql);
    const url = new URL(request.url);
    const examIdParam = Number(url.searchParams.get("examination_id")) || null;
    const status = String(url.searchParams.get("status") || "").toUpperCase();
    const statusFilter = ["PENDING", "APPROVED_ASSIGNED", "REJECTED", "CANCELLED"].includes(status)
      ? status
      : null;

    let rows;
    if (user.role === "SENIOR") {
      rows = await sql`
        SELECT rr.id, rr.session_id, rr.building_id, rr.room_id, rr.missing_proctor_id,
               rr.reason, rr.status, rr.created_at::text AS created_at,
               rr.resolved_at::text AS resolved_at, rr.resolution_notes,
               es.session_name, es.exam_date::text AS exam_date,
               b.name AS building_name, r.room_number,
               mp.full_name AS missing_proctor_name,
               rp.full_name AS replacement_proctor_name
        FROM replacement_requests rr
        JOIN examination_sessions es ON es.id = rr.session_id
        JOIN buildings b ON b.id = rr.building_id
        JOIN rooms r ON r.id = rr.room_id
        JOIN proctors mp ON mp.id = rr.missing_proctor_id
        LEFT JOIN proctors rp ON rp.id = rr.replacement_proctor_id
        WHERE EXISTS (
            SELECT 1 FROM senior_room_assignments sra
            WHERE sra.session_id = rr.session_id
              AND sra.room_id = rr.room_id
              AND sra.senior_proctor_id = ${user.senior_proctor_id || 0}
              AND sra.is_active = TRUE
          )
          AND (${statusFilter}::text IS NULL OR rr.status = ${statusFilter}::text)
          AND (${examIdParam}::int IS NULL OR es.examination_id = ${examIdParam}::int)
        ORDER BY rr.created_at DESC
        LIMIT 500
      `;
    } else {
      rows = await sql`
        SELECT rr.id, rr.session_id, rr.building_id, rr.room_id, rr.missing_proctor_id,
               rr.reason, rr.status, rr.created_at::text AS created_at,
               rr.resolved_at::text AS resolved_at, rr.resolution_notes,
               es.session_name, es.exam_date::text AS exam_date,
               b.name AS building_name, r.room_number,
               mp.full_name AS missing_proctor_name,
               rp.full_name AS replacement_proctor_name
        FROM replacement_requests rr
        JOIN examination_sessions es ON es.id = rr.session_id
        JOIN buildings b ON b.id = rr.building_id
        JOIN rooms r ON r.id = rr.room_id
        JOIN proctors mp ON mp.id = rr.missing_proctor_id
        LEFT JOIN proctors rp ON rp.id = rr.replacement_proctor_id
        WHERE (${statusFilter}::text IS NULL OR rr.status = ${statusFilter}::text)
          AND (${examIdParam}::int IS NULL OR es.examination_id = ${examIdParam}::int)
        ORDER BY rr.created_at DESC
        LIMIT 500
      `;
    }
    return jsonResponse({ requests: rows });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function onRequestPost({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { csrf: true, roles: ["ADMIN", "SENIOR"] });
    const body = await readJson(request);
    const sessionId = requireInt(body.session_id, "session_id");
    const roomId = requireInt(body.room_id, "room_id");
    const missingProctorId = requireInt(body.missing_proctor_id, "missing_proctor_id");
    const reason = requireText(body.reason, "reason", { min: 3, max: 500 });

    const result = await requestReplacement(
      sql,
      user,
      sessionId,
      roomId,
      missingProctorId,
      reason,
      getClientIp(request),
    );
    return jsonResponse({ ok: true, ...result }, 201);
  } catch (err) {
    return errorResponse(err);
  }
}

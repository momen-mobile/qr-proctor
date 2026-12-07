import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireInt, requireUser } from "../../lib/http.mjs";
import { getRoomDashboardState, verifySeniorRoomAccess } from "../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const sessionId = requireInt(url.searchParams.get("session_id"), "session_id");
    const roomId = requireInt(url.searchParams.get("room_id"), "room_id");

    const sql = getSql(env);
    const user = await requireUser(request, sql);

    if (user.role === "SENIOR") {
      await verifySeniorRoomAccess(sql, user, sessionId, roomId);
    }

    const state = await getRoomDashboardState(sql, sessionId, roomId);

    let activeQr = null;
    if (state.attendance_session) {
      const qrRows = await sql`
        SELECT token_text AS token, jti, issued_at, expires_at
        FROM qr_tokens
        WHERE attendance_session_id = ${state.attendance_session.id}
          AND is_revoked = FALSE
          AND expires_at > NOW()
        ORDER BY issued_at DESC
        LIMIT 1
      `;
      if (qrRows.length > 0) activeQr = qrRows[0];
    }

    return jsonResponse({
      ...state,
      active_qr: activeQr,
      permissions: {
        can_manage: user.role === "ADMIN" || user.role === "SENIOR",
        can_reassign: user.role === "ADMIN",
        can_approve_replacements: user.role === "ADMIN",
        can_view_reports: user.role === "ADMIN",
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}


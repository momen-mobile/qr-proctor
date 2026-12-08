import { getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse, requireInt, requireUser } from "../../lib/http.mjs";
import { getMyBoardState } from "../../lib/services.mjs";

// GET /api/my-board?session_id=N
// Everything the signed-in user owns for one session: every room he heads,
// supervises or is assigned to, with its attendance state and live QR token.
export async function onRequestGet({ request, env }) {
  try {
    const url = new URL(request.url);
    const sessionId = requireInt(url.searchParams.get("session_id"), "session_id");
    const sql = getSql(env);
    const user = await requireUser(request, sql);
    const board = await getMyBoardState(sql, user, sessionId);
    return jsonResponse(board);
  } catch (err) {
    return errorResponse(err);
  }
}

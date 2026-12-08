import { getSql, jsonResponse } from "../../../lib/db.mjs";
import { errorResponse, requireInt, requireUser } from "../../../lib/http.mjs";
import { searchReplacementCandidates } from "../../../lib/services.mjs";

export async function onRequestGet({ request, env }) {
  try {
    const sql = getSql(env);
    const user = await requireUser(request, sql, { roles: ["ADMIN"] });
    const url = new URL(request.url);
    const sessionId = requireInt(url.searchParams.get("session_id"), "session_id");
    const roomId = requireInt(url.searchParams.get("room_id"), "room_id");
    const query = String(url.searchParams.get("q") || "").slice(0, 60);

    const candidates = await searchReplacementCandidates(sql, user, sessionId, roomId, query);
    return jsonResponse({ ok: true, candidates });
  } catch (err) {
    return errorResponse(err);
  }
}

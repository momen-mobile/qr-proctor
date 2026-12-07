import { getEnvValue, getSql, jsonResponse } from "../../lib/db.mjs";
import { errorResponse } from "../../lib/http.mjs";

export async function onRequestGet({ env }) {
  try {
    const sql = getSql(env);
    const rows = await sql`SELECT NOW()::text AS now`;
    return jsonResponse({
      status: "ok",
      service: "est-smart-proctor-attendance",
      database: "connected",
      time: rows[0].now,
      qr_secret_configured: Boolean(getEnvValue(env, "EST_QR_SECRET_KEY")),
    });
  } catch (err) {
    return errorResponse(err);
  }
}


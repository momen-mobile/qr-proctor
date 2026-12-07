import { getAuthenticatedUser, jsonResponse } from "./db.mjs";

export class HttpError extends Error {
  constructor(statusCode, message, code = null) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function getClientIp(request) {
  return (
    request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim() ||
    request.headers.get("EO-Connecting-IP") ||
    request.headers.get("CF-Connecting-IP") ||
    ""
  ).slice(0, 200);
}

export async function readJson(request) {
  const contentType = request.headers.get("Content-Type") || "";
  if (!contentType.includes("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "Invalid JSON request body");
  }
}

export async function requireUser(request, sql, { csrf = false, roles = null } = {}) {
  const user = await getAuthenticatedUser(request, sql, csrf);
  if (!user) throw new HttpError(401, "Authentication required");
  if (roles && !roles.includes(user.role)) throw new HttpError(403, "You do not have permission to perform this action");
  return user;
}

export function requireInt(value, fieldName) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${fieldName} must be a positive integer`);
  return n;
}

export function optionalInt(value, fieldName) {
  if (value === undefined || value === null || value === "") return null;
  return requireInt(value, fieldName);
}

export function requireText(value, fieldName, { min = 1, max = 5000 } = {}) {
  const text = String(value ?? "").trim();
  if (text.length < min) throw new HttpError(400, `${fieldName} is required`);
  if (text.length > max) throw new HttpError(400, `${fieldName} is too long`);
  return text;
}

export function errorResponse(err) {
  const status = Number(err && (err.statusCode || err.status)) || 500;
  const message = status >= 500 ? err.message || "Internal server error" : err.message || "Request failed";
  return jsonResponse({ error: message, code: err.code || undefined }, status);
}

export function methodNotAllowed(allowed) {
  return jsonResponse({ error: `Method not allowed. Use ${allowed.join(", ")}` }, 405, {
    Allow: allowed.join(", "),
  });
}

export function handleOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      Allow: "GET, POST, OPTIONS",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-CSRF-Token",
      "Access-Control-Max-Age": "86400",
    },
  });
}

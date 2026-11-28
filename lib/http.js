// Small helpers shared by the API routes (Vercel Node functions).
import { hasSession, hasToken } from "./auth.js";

export function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(body));
}

export function body(req) {
  const b = req.body;
  if (b == null || b === "") return {};
  if (typeof b === "string") {
    try { return JSON.parse(b); } catch { return { text: b }; }
  }
  if (Buffer.isBuffer(b)) {
    const s = b.toString("utf8");
    try { return JSON.parse(s); } catch { return { text: s }; }
  }
  return b;
}

// Allow either the dashboard cookie or the API token.
export function authed(req, res) {
  if (hasSession(req) || hasToken(req)) return true;
  send(res, 401, { error: "Sign in required" });
  return false;
}

export function methods(req, res, allowed) {
  if (allowed.includes(req.method)) return true;
  res.setHeader("Allow", allowed.join(", "));
  send(res, 405, { error: `Use ${allowed.join(" or ")}` });
  return false;
}

export async function guard(res, fn) {
  try {
    return await fn();
  } catch (e) {
    const status = e.status || 500;
    send(res, status, { error: status === 500 ? `Server error: ${e.message}` : e.message });
  }
}

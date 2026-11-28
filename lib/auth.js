// Two ways in:
//  - The dashboard: a passcode (STASH_PASSWORD) exchanged for a signed, HttpOnly cookie.
//  - Claude (MCP connector) and the iPhone Shortcut: STASH_API_TOKEN, sent as
//    "Authorization: Bearer <token>" or in the URL (/mcp/<token>, ?key=<token>).
import crypto from "node:crypto";

const COOKIE = "stash_session";
const MAX_AGE = 60 * 60 * 24 * 180; // 180 days

function secret() {
  const s = process.env.STASH_SESSION_SECRET
    || crypto.createHash("sha256").update(`${process.env.STASH_PASSWORD || ""}|${process.env.STASH_API_TOKEN || ""}`).digest("hex");
  return s;
}

function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(req) {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  const value = `${exp}.${sign(String(exp))}`;
  const secure = (req.headers["x-forwarded-proto"] || "").includes("https") || process.env.VERCEL ? "; Secure" : "";
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE}${secure}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function hasSession(req) {
  const v = cookies(req)[COOKIE];
  if (!v) return false;
  const [exp, sig] = v.split(".");
  if (!exp || !sig || Number(exp) * 1000 < Date.now()) return false;
  return safeEqual(sig, sign(exp));
}

export function tokenFrom(req) {
  const h = String(req.headers.authorization || "");
  if (h.toLowerCase().startsWith("bearer ")) return h.slice(7).trim();
  const q = req.query?.key;
  return Array.isArray(q) ? q[0] : q || "";
}

export function hasToken(req) {
  const t = process.env.STASH_API_TOKEN;
  return !!t && safeEqual(tokenFrom(req), t);
}

export function passwordOk(pw) {
  const p = process.env.STASH_PASSWORD;
  return !!p && safeEqual(pw, p);
}

export function configProblems() {
  const missing = [];
  if (!process.env.STASH_PASSWORD) missing.push("STASH_PASSWORD");
  if (!process.env.STASH_API_TOKEN) missing.push("STASH_API_TOKEN");
  return missing;
}

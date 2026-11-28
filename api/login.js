// POST /api/login {password}  -> sets the dashboard session cookie
// GET  /api/login             -> { signedIn, configured }
import { configProblems, hasSession, passwordOk, sessionCookie } from "../lib/auth.js";
import { body, methods, send } from "../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["GET", "POST"])) return;
  const missing = configProblems();
  if (req.method === "GET") return send(res, 200, { signedIn: hasSession(req), configured: !missing.length, missing });
  if (missing.length) return send(res, 503, { error: `Set ${missing.join(" and ")} in Vercel → Settings → Environment Variables, then redeploy.` });
  if (!passwordOk(body(req).password)) {
    await new Promise((r) => setTimeout(r, 800));
    return send(res, 401, { error: "Wrong passcode" });
  }
  res.setHeader("Set-Cookie", sessionCookie(req));
  send(res, 200, { signedIn: true });
}

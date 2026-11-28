import { clearCookie } from "../lib/auth.js";
import { methods, send } from "../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["POST"])) return;
  res.setHeader("Set-Cookie", clearCookie());
  send(res, 200, { signedIn: false });
}

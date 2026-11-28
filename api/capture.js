// POST /api/capture  — for the iPhone Shortcut (Share → STASH).
// Auth: Authorization: Bearer <STASH_API_TOKEN>, or ?key=<STASH_API_TOKEN>.
// Body: JSON {url, title?, note?, intent?, category?} or plain text containing a link.
// The post lands in the Inbox with needsSummary=true; Claude fills in the
// title, summary, takeaway, category and intent at the next pickup.
import { hasToken } from "../lib/auth.js";
import { addPost, PLATFORMS } from "../lib/posts.js";
import { body, guard, methods, send } from "../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["POST"])) return;
  if (!hasToken(req)) return send(res, 401, { error: "Missing or wrong token" });
  await guard(res, async () => {
    const b = body(req);
    const input = typeof b === "object" ? b : { text: String(b) };
    if (!input.url && input.text) input.url = input.text;
    const { post, duplicate } = await addPost({ ...input, needsSummary: true }, { source: "shortcut" });
    send(res, duplicate ? 200 : 201, {
      ok: true,
      duplicate,
      message: duplicate ? "Already in your STASH" : `Stashed from ${PLATFORMS[post.platform].name}`,
      id: post.id,
    });
  });
}

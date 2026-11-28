// PATCH  /api/posts/:id  -> change status, intent, note, summary...
// DELETE /api/posts/:id
import { removePost, updatePost } from "../../lib/posts.js";
import { authed, body, guard, methods, send } from "../../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["PATCH", "DELETE"]) || !authed(req, res)) return;
  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id;
  await guard(res, async () => {
    if (req.method === "DELETE") {
      await removePost(id, { day: req.query.day });
      return send(res, 200, { deleted: id });
    }
    send(res, 200, { post: await updatePost(id, body(req)) });
  });
}

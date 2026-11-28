// GET  /api/posts  -> { posts, sortDays }
// POST /api/posts  -> add a post from the dashboard's "Stash a post" form
import { addPost, listPosts, sortDays } from "../lib/posts.js";
import { authed, body, guard, methods, send } from "../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["GET", "POST"]) || !authed(req, res)) return;
  await guard(res, async () => {
    if (req.method === "GET") {
      const [posts, days] = await Promise.all([listPosts(), sortDays()]);
      return send(res, 200, { posts, sortDays: days });
    }
    const { post, duplicate } = await addPost(body(req), { source: "manual", requireIntent: true });
    send(res, duplicate ? 200 : 201, { post, duplicate });
  });
}

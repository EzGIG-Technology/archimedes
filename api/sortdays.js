// POST /api/sortdays {day:"YYYY-MM-DD"} -> record a day with an Inbox decision (sort streak)
import { markSortDay, sortDays } from "../lib/posts.js";
import { authed, body, guard, methods, send } from "../lib/http.js";

export default async function handler(req, res) {
  if (!methods(req, res, ["GET", "POST"]) || !authed(req, res)) return;
  await guard(res, async () => {
    if (req.method === "POST") await markSortDay(body(req).day);
    send(res, 200, { sortDays: await sortDays() });
  });
}

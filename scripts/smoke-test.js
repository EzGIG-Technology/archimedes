// End-to-end check against the local dev server (in-memory store): sign-in, the
// dashboard API, the Shortcut capture endpoint and the MCP connector.
//   npm test
import { spawn } from "node:child_process";
import assert from "node:assert/strict";

const PORT = 3999;
const BASE = `http://localhost:${PORT}`;
const env = { ...process.env, PORT: String(PORT), STASH_PASSWORD: "pw-test", STASH_API_TOKEN: "tok-test", KV_REST_API_URL: "", KV_REST_API_TOKEN: "", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" };
const srv = spawn(process.execPath, ["scripts/dev-server.js"], { env, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((r) => srv.stdout.once("data", r));

const j = async (method, path, data, headers = {}) => {
  const r = await fetch(BASE + path, { method, headers: { "Content-Type": "application/json", ...headers }, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
};
let n = 0;
const ok = (name) => console.log(`  ✓ ${++n}. ${name}`);

try {
  // Auth
  assert.equal((await j("GET", "/api/posts")).status, 401); ok("API refuses anonymous reads");
  assert.equal((await j("POST", "/api/login", { password: "nope" })).status, 401); ok("wrong passcode refused");
  const login = await j("POST", "/api/login", { password: "pw-test" });
  assert.equal(login.status, 200);
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const C = { Cookie: cookie }; ok("passcode sign-in sets a session cookie");

  // Dashboard API
  assert.equal((await j("POST", "/api/posts", { url: "https://www.threads.net/@a/post/1", title: "No intent" }, C)).status, 400); ok("dashboard save requires an intent");
  const add = await j("POST", "/api/posts", { url: "https://www.threads.net/@a/post/1?igshid=x", title: "Hook formulas", intent: "learn", category: "Marketing" }, C);
  assert.equal(add.status, 201); assert.equal(add.body.post.platform, "threads"); assert.equal(add.body.post.needsSummary, true); ok("dashboard save → Inbox, platform detected");
  const dup = await j("POST", "/api/posts", { url: "https://threads.net/@a/post/1", title: "again", intent: "learn" }, C);
  assert.equal(dup.body.duplicate, true); ok("same link (minus tracking params) is not duplicated");
  const id = add.body.post.id;
  const mv = await j("PATCH", `/api/posts/${id}`, { status: "todo", day: "2026-11-28" }, C);
  assert.equal(mv.body.post.status, "todo"); assert.ok(mv.body.post.actedAt); ok("move Inbox → To do sets actedAt");
  const list = await j("GET", "/api/posts", undefined, C);
  assert.equal(list.body.posts.length, 1); assert.deepEqual(list.body.sortDays, ["2026-11-28"]); ok("list returns posts and the sort day");

  // Shortcut capture
  assert.equal((await j("POST", "/api/capture", { url: "https://x.com/a/status/1" })).status, 401); ok("capture needs the token");
  const cap = await fetch(`${BASE}/api/capture?key=tok-test`, { method: "POST", headers: { "Content-Type": "text/plain" }, body: "look at this https://www.tiktok.com/@chef/video/123?is_from_webapp=1 wow" });
  const capBody = await cap.json();
  assert.equal(cap.status, 201); assert.match(capBody.message, /TikTok/); ok("Shortcut capture from shared text (token in URL)");

  // MCP
  const rpc = (method, params, id = 1, path = "/mcp/tok-test") => j("POST", path, { jsonrpc: "2.0", id, method, params });
  assert.equal((await rpc("initialize", {}, 1, "/mcp/wrong")).status, 401); ok("MCP refuses a wrong token");
  const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "0" } });
  assert.equal(init.body.result.serverInfo.name, "stash"); assert.equal(init.body.result.protocolVersion, "2025-06-18"); ok("MCP initialize");
  const note = await fetch(`${BASE}/mcp/tok-test`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
  assert.equal(note.status, 202); ok("MCP notification → 202");
  const tools = await rpc("tools/list", {});
  assert.deepEqual(tools.body.result.tools.map((t) => t.name), ["list_posts", "add_post", "update_post", "delete_post", "get_stats"]); ok("MCP lists 5 tools");
  const pending = await rpc("tools/call", { name: "list_posts", arguments: { needs_summary: true } });
  const pend = pending.body.result.structuredContent;
  assert.equal(pend.total, 2); ok("list_posts needs_summary finds both unsummarised posts");
  const tiktok = pend.posts.find((p) => p.platform === "TikTok");
  const upd = await rpc("tools/call", { name: "update_post", arguments: { id: tiktok.id, title: "15-min chicken rendang", summary: "A quick rendang.", takeaway: "Toast the kerisik first.", category: "Food", intent: "try" } });
  assert.equal(upd.body.result.structuredContent.post.needs_summary, false); ok("update_post fills summary and clears needs_summary");
  const bad = await rpc("tools/call", { name: "update_post", arguments: { id: tiktok.id, category: "Cars" } });
  assert.equal(bad.body.result.isError, true); ok("invalid category is reported as a tool error");
  const viaBearer = await j("POST", "/mcp", { jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "add_post", arguments: { url: "https://youtu.be/abc", title: "Talk", intent: "learn", summary: "s" } } }, { Authorization: "Bearer tok-test" });
  assert.equal(viaBearer.body.result.structuredContent.post.platform, "YouTube"); ok("add_post via Bearer header");
  const st = await rpc("tools/call", { name: "get_stats", arguments: {} });
  const s = st.body.result.structuredContent;
  assert.equal(s.total, 3); assert.equal(s.by_status.inbox, 2); assert.equal(s.by_status.todo, 1); ok("get_stats counts");
  const del = await j("DELETE", `/api/posts/${id}`, undefined, C);
  assert.equal(del.status, 200); ok("dashboard delete");

  // Static pages
  for (const p of ["/", "/login", "/manifest.webmanifest", "/icon.svg"]) assert.equal((await fetch(BASE + p)).status, 200);
  ok("static pages served");
  console.log(`\nAll ${n} checks passed.`);
} catch (e) {
  console.error("\nFAILED:", e);
  process.exitCode = 1;
} finally {
  srv.kill();
}

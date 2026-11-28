// Storage for STASH. Production uses Upstash Redis over its REST API (add it in
// Vercel → Storage → Upstash for Redis; that sets KV_REST_API_URL/KV_REST_API_TOKEN).
// Without those variables, outside production, an in-memory store is used so the
// app can run locally (data is lost on restart).
//
// Keys:
//   stash:posts     hash  id -> post JSON
//   stash:sortdays  set   "YYYY-MM-DD" days with at least one Inbox decision

const REST_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const REST_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const POSTS = "stash:posts";
const DAYS = "stash:sortdays";

const useMemory = !REST_URL || !REST_TOKEN;
const mem = globalThis.__stashMem || (globalThis.__stashMem = { posts: new Map(), days: new Set() });

export function storeReady() {
  return !useMemory || process.env.NODE_ENV !== "production";
}

async function redis(...args) {
  const r = await fetch(REST_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${REST_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || j.error) throw new Error(`Redis ${args[0]} failed: ${j.error || r.status}`);
  return j.result;
}

function assertReady() {
  if (!storeReady()) {
    throw new Error("No database configured. Add Upstash for Redis in Vercel → Storage and redeploy.");
  }
}

function parse(v) {
  try { return JSON.parse(v); } catch { return null; }
}

export async function getAllPosts() {
  assertReady();
  if (useMemory) return [...mem.posts.values()].map((p) => ({ ...p }));
  const flat = (await redis("HGETALL", POSTS)) || [];
  const out = [];
  for (let i = 0; i < flat.length; i += 2) {
    const p = parse(flat[i + 1]);
    if (p) out.push(p);
  }
  return out;
}

export async function getPost(id) {
  assertReady();
  if (useMemory) return mem.posts.has(id) ? { ...mem.posts.get(id) } : null;
  const v = await redis("HGET", POSTS, id);
  return v ? parse(v) : null;
}

export async function putPost(post) {
  assertReady();
  if (useMemory) { mem.posts.set(post.id, { ...post }); return post; }
  await redis("HSET", POSTS, post.id, JSON.stringify(post));
  return post;
}

export async function deletePost(id) {
  assertReady();
  if (useMemory) return mem.posts.delete(id);
  return (await redis("HDEL", POSTS, id)) > 0;
}

export async function addSortDay(day) {
  assertReady();
  if (useMemory) { mem.days.add(day); return; }
  await redis("SADD", DAYS, day);
}

export async function getSortDays() {
  assertReady();
  if (useMemory) return [...mem.days];
  return (await redis("SMEMBERS", DAYS)) || [];
}

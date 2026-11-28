// The STASH data model and the rules every writer (dashboard, Shortcut, Claude) goes through.
//
// Post: { id, platform, url, title, summary, takeaway, category, intent,
//         status, note, savedAt, actedAt, source, needsSummary, updatedAt }
import crypto from "node:crypto";
import * as store from "./store.js";

export const PLATFORMS = {
  threads: { name: "Threads", match: /threads\.(net|com)$/ },
  instagram: { name: "Instagram", match: /(^|\.)instagram\.com$|(^|\.)instagr\.am$/ },
  facebook: { name: "Facebook", match: /(^|\.)facebook\.com$|(^|\.)fb\.watch$|(^|\.)fb\.com$/ },
  tiktok: { name: "TikTok", match: /(^|\.)tiktok\.com$/ },
  x: { name: "X", match: /(^|\.)x\.com$|(^|\.)twitter\.com$/ },
  youtube: { name: "YouTube", match: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/ },
  linkedin: { name: "LinkedIn", match: /(^|\.)linkedin\.com$|(^|\.)lnkd\.in$/ },
  other: { name: "Web", match: /.^/ },
};
export const INTENTS = { try: "Try it", learn: "Learn", share: "Share", build: "Build", buy: "Buy", ref: "Reference" };
export const CATEGORIES = ["Business Ideas", "AI & Tech", "Marketing", "Finance", "Religion", "Productivity", "Food", "Travel", "Parenting", "Inspiration"];
export const STATUSES = ["inbox", "todo", "done", "archived"];
export const INBOX_LIMIT = 25;
export const STALE_DAYS = 30;
const DAY = 864e5;
const TZ = process.env.STASH_TIMEZONE || "Asia/Kuala_Lumpur";

export class InputError extends Error {
  constructor(msg, status = 400) { super(msg); this.status = status; }
}

const str = (v, max) => (v == null ? "" : String(v).trim().slice(0, max));

export function cleanUrl(u) {
  const s = str(u, 2000);
  let url;
  try { url = new URL(s); } catch { return ""; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  url.protocol = "https:";
  url.hash = "";
  return url.toString();
}

export function firstUrl(text) {
  const m = String(text || "").match(/https?:\/\/[^\s<>"']+/i);
  return m ? cleanUrl(m[0].replace(/[),.;!?]+$/, "")) : "";
}

export function detectPlatform(u) {
  let h;
  try { h = new URL(u).hostname.toLowerCase(); } catch { return "other"; }
  return Object.keys(PLATFORMS).find((k) => PLATFORMS[k].match.test(h)) || "other";
}

// Same post shared twice from an app often differs only in tracking params.
function urlKey(u) {
  try {
    const url = new URL(u);
    for (const k of [...url.searchParams.keys()]) {
      if (/^(utm_|igsh|igshid|si|s|t|fbclid|mibextid|ref|rdid|share_|is_from_webapp|sender_device|_r)/i.test(k)) url.searchParams.delete(k);
    }
    return (url.hostname.replace(/^(www|m)\./, "") + url.pathname.replace(/\/+$/, "") + (url.search || "")).toLowerCase();
  } catch { return u; }
}

function pickIntent(v) {
  if (v == null || v === "") return null;
  const s = String(v).trim().toLowerCase();
  if (INTENTS[s]) return s;
  const byLabel = Object.keys(INTENTS).find((k) => INTENTS[k].toLowerCase() === s);
  if (byLabel) return byLabel;
  throw new InputError(`intent must be one of: ${Object.keys(INTENTS).join(", ")}`);
}

function pickCategory(v) {
  if (v == null || v === "") return null;
  const s = String(v).trim().toLowerCase();
  const c = CATEGORIES.find((x) => x.toLowerCase() === s);
  if (!c) throw new InputError(`category must be one of: ${CATEGORIES.join(", ")}`);
  return c;
}

function pickStatus(v) {
  const s = String(v).trim().toLowerCase();
  if (!STATUSES.includes(s)) throw new InputError(`status must be one of: ${STATUSES.join(", ")}`);
  return s;
}

function pickTime(v, fallback) {
  if (v == null || v === "") return fallback;
  const n = typeof v === "number" ? v : Date.parse(v);
  if (!Number.isFinite(n)) throw new InputError("Dates must be ISO 8601 strings or millisecond timestamps");
  return n;
}

export function dayKey(t = Date.now()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}

export async function listPosts() {
  return (await store.getAllPosts()).sort((a, b) => b.savedAt - a.savedAt);
}

export async function findByUrl(url) {
  const k = urlKey(url);
  return (await store.getAllPosts()).find((p) => urlKey(p.url) === k) || null;
}

export async function addPost(input, { source = "manual", requireIntent = false } = {}) {
  const url = cleanUrl(input.url) || firstUrl(input.url) || firstUrl(input.text);
  if (!url) throw new InputError("A post link starting with https:// is required");
  const existing = await findByUrl(url);
  if (existing) return { post: existing, duplicate: true };

  const intent = pickIntent(input.intent);
  if (requireIntent && !intent) throw new InputError("Pick why you're saving it (intent)");
  const platform = PLATFORMS[input.platform] ? input.platform : detectPlatform(url);
  const summary = str(input.summary, 2000);
  const now = Date.now();
  const post = {
    id: crypto.randomUUID().replace(/-/g, "").slice(0, 16),
    platform,
    url,
    title: str(input.title, 200) || `Saved from ${PLATFORMS[platform].name}`,
    summary,
    takeaway: str(input.takeaway, 600),
    category: pickCategory(input.category) || "Inspiration",
    intent,
    status: input.status ? pickStatus(input.status) : "inbox",
    note: str(input.note, 1000),
    savedAt: pickTime(input.savedAt ?? input.saved_at, now),
    actedAt: null,
    source: str(input.source, 40) || source,
    needsSummary: input.needsSummary ?? input.needs_summary ?? !summary,
    updatedAt: now,
  };
  await store.putPost(post);
  return { post, duplicate: false };
}

const EDITABLE = ["title", "summary", "takeaway", "category", "intent", "status", "note", "url", "platform", "needsSummary", "savedAt"];

export async function updatePost(id, patch) {
  const post = await store.getPost(String(id));
  if (!post) throw new InputError("No post with that id", 404);
  const p = { ...patch };
  if ("needs_summary" in p && !("needsSummary" in p)) p.needsSummary = p.needs_summary;
  if ("saved_at" in p && !("savedAt" in p)) p.savedAt = p.saved_at;
  const prevStatus = post.status;
  for (const k of EDITABLE) {
    if (!(k in p) || p[k] === undefined) continue;
    const v = p[k];
    if (k === "title") post.title = str(v, 200) || post.title;
    else if (k === "summary") post.summary = str(v, 2000);
    else if (k === "takeaway") post.takeaway = str(v, 600);
    else if (k === "note") post.note = str(v, 1000);
    else if (k === "category") post.category = pickCategory(v) || post.category;
    else if (k === "intent") post.intent = pickIntent(v);
    else if (k === "status") post.status = pickStatus(v);
    else if (k === "needsSummary") post.needsSummary = !!v;
    else if (k === "savedAt") post.savedAt = pickTime(v, post.savedAt);
    else if (k === "platform") post.platform = PLATFORMS[v] ? v : post.platform;
    else if (k === "url") {
      const u = cleanUrl(v);
      if (!u) throw new InputError("url must start with https://");
      post.url = u;
      if (!("platform" in p)) post.platform = detectPlatform(u);
    }
  }
  if (("summary" in p || "takeaway" in p) && post.summary && !("needsSummary" in p)) post.needsSummary = false;
  if (post.status !== prevStatus) {
    post.actedAt = post.status === "inbox" ? null : Date.now();
    if (prevStatus === "inbox" && post.status !== "inbox") await store.addSortDay(p.day && /^\d{4}-\d{2}-\d{2}$/.test(p.day) ? p.day : dayKey());
  }
  post.updatedAt = Date.now();
  await store.putPost(post);
  return post;
}

export async function removePost(id, { day } = {}) {
  const post = await store.getPost(String(id));
  if (!post) throw new InputError("No post with that id", 404);
  await store.deletePost(post.id);
  if (post.status === "inbox") await store.addSortDay(day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : dayKey());
  return post;
}

export async function stats() {
  const posts = await store.getAllPosts();
  const days = new Set(await store.getSortDays());
  const acted = (x) => x.status === "todo" || x.status === "done";
  // Monday 00:00 in the configured timezone.
  const todayKey = dayKey();
  const todayStart = Date.parse(`${todayKey}T00:00:00Z`) - tzOffsetMs(todayKey);
  const dow = (new Date(`${todayKey}T12:00:00Z`).getUTCDay() + 6) % 7;
  const monday = todayStart - dow * DAY;
  const week = posts.filter((x) => x.savedAt >= monday);
  let streak = 0;
  let t = days.has(todayKey) ? todayStart : todayStart - DAY;
  while (days.has(dayKey(t + DAY / 2))) { streak++; t -= DAY; }
  const inbox = posts.filter((x) => x.status === "inbox");
  return {
    timezone: TZ,
    total: posts.length,
    by_status: Object.fromEntries(STATUSES.map((s) => [s, posts.filter((x) => x.status === s).length])),
    inbox_limit: INBOX_LIMIT,
    inbox_over_limit: inbox.length >= INBOX_LIMIT,
    expiring: inbox.filter((x) => Date.now() - x.savedAt >= STALE_DAYS * DAY).length,
    needs_summary: posts.filter((x) => x.needsSummary).length,
    this_week: { saved: week.length, acted_on: week.filter(acted).length, action_rate_pct: week.length ? Math.round((week.filter(acted).length / week.length) * 100) : null },
    sort_streak_days: streak,
    by_category: Object.fromEntries(CATEGORIES.map((c) => {
      const it = posts.filter((x) => x.category === c);
      return [c, { total: it.length, acted_on: it.filter(acted).length, in_inbox: it.filter((x) => x.status === "inbox").length }];
    })),
    by_intent: Object.fromEntries(Object.keys(INTENTS).map((k) => {
      const it = posts.filter((x) => x.intent === k);
      return [k, { total: it.length, acted_on: it.filter(acted).length }];
    })),
  };
}

function tzOffsetMs(key) {
  const noon = new Date(`${key}T12:00:00Z`);
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(noon).map((p) => [p.type, p.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return local - noon.getTime();
}

export async function sortDays() {
  return (await store.getSortDays()).sort().reverse().slice(0, 120);
}

export async function markSortDay(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ""))) throw new InputError("day must be YYYY-MM-DD");
  await store.addSortDay(day);
}

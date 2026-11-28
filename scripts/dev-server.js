// Local stand-in for Vercel: serves public/ and runs the api/ functions with the same
// req/res shape (req.query, parsed req.body). Uses the in-memory store unless
// KV_REST_API_URL/KV_REST_API_TOKEN are set.
//   STASH_PASSWORD=test STASH_API_TOKEN=devtoken npm run dev
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 3000;
process.env.STASH_PASSWORD ||= "test";
process.env.STASH_API_TOKEN ||= "devtoken";

const TYPES = { ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".json": "application/json" };

function route(pathname) {
  let m;
  if (pathname === "/mcp") return { file: "api/mcp.js", query: {} };
  if ((m = pathname.match(/^\/mcp\/([^/]+)$/))) return { file: "api/mcp.js", query: { key: decodeURIComponent(m[1]) } };
  if ((m = pathname.match(/^\/api\/posts\/([^/]+)$/))) return { file: "api/posts/[id].js", query: { id: decodeURIComponent(m[1]) } };
  if ((m = pathname.match(/^\/api\/([a-z]+)$/))) return { file: `api/${m[1]}.js`, query: {} };
  return null;
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const api = route(url.pathname);
  try {
    if (api) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString("utf8");
      req.query = { ...Object.fromEntries(url.searchParams), ...api.query };
      req.body = (req.headers["content-type"] || "").includes("json") && raw ? JSON.parse(raw) : raw;
      const mod = await import(pathToFileURL(path.join(root, api.file)).href);
      return await mod.default(req, res);
    }
    let p = url.pathname === "/" ? "/index.html" : url.pathname;
    if (!path.extname(p)) p += ".html";
    const file = path.join(root, "public", path.normalize(p));
    if (!file.startsWith(path.join(root, "public"))) throw Object.assign(new Error("bad path"), { code: "ENOENT" });
    const data = await fs.readFile(file);
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  } catch (e) {
    if (e.code === "ENOENT") { res.writeHead(404); return res.end("Not found"); }
    console.error(e);
    if (!res.headersSent) res.writeHead(500);
    res.end(String(e.message));
  }
}).listen(PORT, () => console.log(`STASH on http://localhost:${PORT}  (passcode: ${process.env.STASH_PASSWORD}, token: ${process.env.STASH_API_TOKEN})`));

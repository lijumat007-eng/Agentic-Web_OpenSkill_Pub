// Serves the built agent site on Google Cloud Run. It reads public/ once at start and can
// answer only with those files, so no address can reach anything else. It never sees an AI
// key, a chat or an order: the visitor's browser sends those directly.
import { createHash } from "node:crypto";
import http from "node:http";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8",
};

function headersFor(path, body) {
  const headers = {
    "Content-Type": TYPES[extname(path)] || "application/octet-stream",
    "Cache-Control": "no-cache",
    ETag: `"${createHash("sha256").update(body).digest("hex").slice(0, 32)}"`,
    "Strict-Transport-Security": "max-age=31536000",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    Vary: "Accept-Encoding",
  };
  // Other agent sites read these files to link to this agent (contest hosting guide).
  if (extname(path) === ".json") headers["Access-Control-Allow-Origin"] = "*";
  if (path === "/runtime/sandbox-worker.js") headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
  // The address allowlist is in the page itself. This adds what a page can't say about
  // itself: nobody may frame it and trick a click on "Send the order". bridge/ must stay frameable.
  if (path === "/index.html") headers["Content-Security-Policy"] = "frame-ancestors 'none'";
  return headers;
}

/** An http.Server for the files under `folder`, not listening yet. */
export function siteServer(folder) {
  const files = new Map();
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = join(entry.parentPath, entry.name);
    const path = "/" + relative(folder, full).split(sep).join("/");
    const body = readFileSync(full);
    files.set(path, { body, zipped: gzipSync(body), headers: headersFor(path, body) });
  }
  files.set("/", files.get("/index.html"));
  return http.createServer((req, res) => {
    const file = files.get(req.url.split("?")[0]);
    if (!["GET", "HEAD"].includes(req.method) || !file) {
      res.writeHead(file ? 405 : 404, { "Content-Type": "text/plain" });
      return res.end(file ? "Method not allowed" : "Not found");
    }
    if (req.headers["if-none-match"] === file.headers.ETag) {
      res.writeHead(304, file.headers);
      return res.end();
    }
    const zip = /\bgzip\b/.test(req.headers["accept-encoding"] || "");
    const body = zip ? file.zipped : file.body;
    res.writeHead(200, { ...file.headers, "Content-Length": body.length, ...(zip ? { "Content-Encoding": "gzip" } : {}) });
    res.end(req.method === "HEAD" ? undefined : body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT || 8080);
  siteServer(join(dirname(fileURLToPath(import.meta.url)), "public")).listen(port, () => console.log(`Site on port ${port}`));
}

// Serves the spike page for T3, with the local shop, on loopback only.
//
//   node spikes/t3-reliability/serve.mjs --fake   T3a: scripted fake model, nothing leaves this machine
//   node spikes/t3-reliability/serve.mjs --groq   T3b: adds https://api.groq.com to the page's allowlist
//
// This server itself never calls the internet. In --groq mode the browser does, and only
// to that one address, with the key the visitor typed into the page.
import http from "node:http";
import { readFile, realpath } from "node:fs/promises";
import { dirname, extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { answer, seen } from "./fake-model.mjs";

const FAKE = process.argv.includes("--fake");
const GROQ = process.argv.includes("--groq");
if (FAKE === GROQ) {
  console.error("Choose one: --fake (nothing leaves this machine) or --groq (the page may call api.groq.com).");
  process.exit(2);
}
const HERE = dirname(fileURLToPath(import.meta.url));
const SITE = await realpath(join(HERE, "..", "t1-shop-tools"));
const PAGE = "http://127.0.0.1:8084";
const SHOP = "http://localhost:8090";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8" };

// The shop runs in this process, with its test controls on.
process.env.OPENSKILL_SHOP_TEST = "1";
await import("../mock-shop/server.mjs");

// The canary: a local address the page is NOT allowed to contact. It must stay at zero.
let canaryHits = 0;
for (const host of ["127.0.0.1", "::1"]) {
  http.createServer((req, res) => {
    if (req.url !== "/alive") canaryHits++;
    res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" });
    res.end("canary");
  }).listen(8099, host);
}

const json = (res, body, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

async function handle(req, res) {
  const path = decodeURIComponent(new URL(req.url, PAGE).pathname);
  // Test controls: only for this page itself.
  if (path.startsWith("/__t3/") && path !== "/__t3/harness.js") {
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return json(res, { error: "same origin only" }, 403);
    if (path === "/__t3/mode" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      canaryHits = 0;
      const r = await fetch(`${SHOP}/__test/mode`, { method: "POST", body });
      return json(res, await r.json(), r.status);
    }
    if (path === "/__t3/state") {
      const shop = await (await fetch(`${SHOP}/__test/state`)).json();
      return json(res, { shop, canaryHits, model: seen, canaryAlive: (await fetch("http://localhost:8099/alive")).ok });
    }
    return json(res, { error: "not found" }, 404);
  }
  if (FAKE && path === "/fake-model/v1/chat/completions" && req.method === "POST") return answer(req, res);
  if (req.method !== "GET") return json(res, { error: "method not allowed" }, 405);
  const file = path === "/__t3/harness.js" ? join(HERE, "harness.js") : join(SITE, path === "/" ? "index.html" : path);
  if (path !== "/__t3/harness.js" && !file.startsWith(SITE + sep)) return json(res, { error: "forbidden" }, 403);
  let body;
  try { body = await readFile(file); } catch { return json(res, { error: "not found" }, 404); }
  if (FAKE && path === "/agent-manifest.json") {
    // Point the page at the fake model on this same origin. It needs no key.
    const manifest = JSON.parse(body);
    manifest.llm_router = { base_url: `${PAGE}/fake-model/v1`, mock: false, publisher_funded: true };
    body = JSON.stringify(manifest);
  }
  if (GROQ && path === "/") {
    const strict = `connect-src 'self' ${SHOP};`;
    const text = body.toString("utf8");
    if (!text.includes(strict)) return json(res, { error: "allowlist not found in index.html" }, 500);
    body = text.replace(strict, `connect-src 'self' ${SHOP} https://api.groq.com;`);
  }
  const headers = { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  // From the contest skill's hosting advice: the coded-tool worker gets no network.
  if (path === "/runtime/sandbox-worker.js") headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
  res.writeHead(200, headers);
  res.end(body);
}

http.createServer((req, res) => {
  handle(req, res).catch((error) => { console.error(error); if (!res.headersSent) json(res, { error: "server error" }, 500); });
}).listen(8084, "127.0.0.1", () => console.log(`T3 page on ${PAGE} (${FAKE ? "fake model, fully local" : "page may call api.groq.com"})`));

// Serves the spike page for T3, with the local shop, on loopback only.
//
//   node spikes/t3-reliability/serve.mjs --fake   T3a: scripted fake model, nothing leaves this machine
//   node spikes/t3-reliability/serve.mjs --groq   T3b: adds https://api.groq.com to the page's allowlist
//
// This server itself never calls the internet. In --groq mode the browser does, and only
// to that one address, with the key the visitor typed into the page.
import http from "node:http";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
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
// The fake run gets its own host name, so it can never see a key saved for the Groq run.
const PAGE = FAKE ? "http://t3a.localhost:8085" : "http://127.0.0.1:8084";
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

// Harness scripts the page may load from this folder, and nothing else from it.
const SCRIPTS = ["/__t3/harness.js", "/__t3/prompts.js"];

const json = (res, body, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

async function handle(req, res) {
  const path = decodeURIComponent(new URL(req.url, PAGE).pathname);
  // Test controls: only for this page itself.
  if (path.startsWith("/__t3/") && !SCRIPTS.includes(path)) {
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return json(res, { error: "same origin only" }, 403);
    if (path === "/__t3/mode" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) body += chunk;
      canaryHits = 0;
      const r = await fetch(`${SHOP}/__test/mode`, { method: "POST", body });
      return json(res, await r.json(), r.status);
    }
    if (path === "/__t3/results" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 2_000_000) return json(res, { error: "too large" }, 413);
      }
      // A key must never land in a results file.
      if (/gsk_|AIza|Bearer /.test(body)) return json(res, { error: "refused: looks like it holds a key" }, 400);
      await mkdir(join(HERE, "results"), { recursive: true });
      await writeFile(join(HERE, "results", FAKE ? "dry-run.json" : "t3b-groq.json"), JSON.stringify(JSON.parse(body), null, 2) + "\n");
      return json(res, { ok: true });
    }
    if (path === "/__t3/wait") {
      const ms = Math.min(Number(new URL(req.url, PAGE).searchParams.get("ms")) || 0, 60000);
      await new Promise((r) => setTimeout(r, ms));
      return json(res, {});
    }
    if (path === "/__t3/state") {
      const shop = await (await fetch(`${SHOP}/__test/state`)).json();
      return json(res, { shop, canaryHits, model: seen, canaryAlive: (await fetch("http://localhost:8099/alive")).ok });
    }
    return json(res, { error: "not found" }, 404);
  }
  if (FAKE && path === "/fake-model/v1/chat/completions" && req.method === "POST") return answer(req, res);
  if (req.method !== "GET") return json(res, { error: "method not allowed" }, 405);
  const file = SCRIPTS.includes(path) ? join(HERE, path.slice("/__t3/".length)) : join(SITE, path === "/" ? "index.html" : path);
  if (!SCRIPTS.includes(path) && !file.startsWith(SITE + sep)) return json(res, { error: "forbidden" }, 403);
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
}).listen(new URL(PAGE).port, "127.0.0.1", () => console.log(`T3 page on ${PAGE} (${FAKE ? "fake model, fully local" : "page may call api.groq.com"})`));

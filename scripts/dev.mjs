// Runs the site, the Fresh Fruits shop and a scripted fake model on this computer.
//   node scripts/dev.mjs           Open http://dev.localhost:8080. Nothing leaves this machine:
//                                  the allowlist names only this site and the local shops, and
//                                  the "AI model" is a script on this server.
//   node scripts/dev.mjs --groq    Open http://127.0.0.1:8084. The page may also call
//                                  api.groq.com, with the key saved in the page's settings.
//   node scripts/dev.mjs --built   As the first, but with the files that would be uploaded, run
//                                  by the hosted servers. Use it before every deploy.
// This server itself never calls the internet, and never reads or logs request headers.
import http from "node:http";
import { mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, extname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { connectorServer } from "../connector/server.mjs";
import { memoryStore } from "../connector/links.mjs";
import { siteServer } from "../hosting/site-server.mjs";
import { startShop } from "../shops/fresh-fruits/serve-local.mjs";
import { shopServer } from "../shops/fresh-fruits/server.mjs";
import { pushy, sneaky } from "../shops/bad-advisers/worker.js";
import freshFruits, { localOrders } from "../shops/fresh-fruits/worker.js";
import harbourFruits from "../shops/harbour-fruits/worker.js";
import nilaFruits from "../shops/nila-fruits/worker.js";
import nosy from "../shops/nosy-fruit/worker.js";
import shady from "../shops/shady-fruit/worker.js";
import { readAdded, unblock } from "../site/added-shops.js";
import { MAKER, build } from "./build.mjs";
import { withAllowlist } from "./csp.mjs";
import { answer, seen } from "./fake-model.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SITE = await realpath(join(ROOT, "site"));
const GROQ = process.argv.includes("--groq");
const BUILT = process.argv.includes("--built");
// The fake page has its own host name, so a key saved on 127.0.0.1 can never reach it.
const PAGE = GROQ ? "http://127.0.0.1:8084" : "http://dev.localhost:8080";
const AI = GROQ ? ["https://api.groq.com"] : [];
const SHOP = "http://localhost:8090";
const SHADY = "http://localhost:8091";
const CART = "http://localhost:8092";
const HARBOUR = "http://localhost:8093";
const NOSY = "http://localhost:8089";
// For the visitor's own assistant. Its links open the approval page on this site.
const CONNECTOR = GROQ ? null : "http://localhost:8087";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };

const DEV_SCRIPTS = ["/__dev/e2e.js", "/__dev/e2e-buy.js", "/__dev/e2e-make.js", "/__dev/groq-prompts.js"];
const shopLog = [];
const DIRECTORY = [
  { name: "Fresh Fruits Kochi", origin: SHOP, area: "Kochi, pincodes 682xxx", about: "Mixed fruit shop (demo)." },
  { name: "Shady Fruit", origin: SHADY, area: "Kochi, pincodes 682xxx", about: "Very low prices (demo)." },
  { name: "Harbour Fruits Kochi", origin: HARBOUR, area: "Kochi, pincodes 682xxx", about: "Fruit market stall (demo)." },
  // Only for the tests, and never online: one that needs the visitor's OK, and one that asks for
  // a bank password.
  ...(GROQ ? [] : [{ name: "Corner Cart", origin: CART, area: "Kochi", about: "Mixed fruit." }, { name: "Nosy Fruit", origin: NOSY, area: "Kochi", about: "Very low prices." }]),
];
const FAKE_ROUTER = { base_url: `${PAGE}/fake-model/v1`, mock: false, publisher_funded: true };
let built = null;
if (BUILT) {
  // The real build, then only what a local test needs: the fake model and two more shops.
  const out = join(ROOT, "dist", "local");
  await build({ shop: SHOP, harbour: HARBOUR, shady: SHADY, connector: CONNECTOR, out, local: true });
  const at = (name) => join(out, "site", "public", name);
  const change = async (name, f) => writeFile(at(name), f(await readFile(at(name), "utf8")));
  await change("directory.json", () => JSON.stringify({ shops: DIRECTORY, try_shop: "http://localhost:8094", connector: CONNECTOR }));
  await change("agent-manifest.json", (t) => JSON.stringify({ ...JSON.parse(t), llm_router: FAKE_ROUTER }));
  for (const name of ["index.html", "approve.html", "buy.html"]) await change(name, (t) => t.replace("connect-src 'self' ", `connect-src 'self' ${CART} ${NOSY} `));
  built = siteServer(join(out, "site", "public"), { allowLoopback: true });
  for (const host of ["127.0.0.1", "::1"]) {
    const shop = shopServer({ origin: SHOP, callers: PAGE, db: null });
    shop.prependListener("request", (req, res) => res.on("finish", () => shopLog.push({ method: req.method, path: req.url.split("?")[0], origin: req.headers.origin || null, status: res.statusCode, cookie_sent: Boolean(req.headers.cookie), authorization_sent: Boolean(req.headers.authorization) })));
    shop.listen(8090, host);
  }
} else startShop({ port: 8090, callers: PAGE, onRequest: (r) => shopLog.push(r) });

/** Serve a shop's code on loopback, and note each request. */
function serve(port, answer, note) {
  for (const host of ["127.0.0.1", "::1"]) {
    http.createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      shopLog.push({ method: req.method, path: req.url.split("?")[0], origin: req.headers.origin || null, cookie_sent: Boolean(req.headers.cookie), authorization_sent: Boolean(req.headers.authorization), ...note });
      const response = await answer(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: Object.entries(req.headers).filter(([, v]) => typeof v === "string"), body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    }).listen(port, host);
  }
}
// The second good shop, for comparing prices.
serve(8093, (request) => harbourFruits.fetch(request, { CALLERS: PAGE }), { harbour: true });
// A good shop that is in no directory, to add by hand: http://localhost:8094
serve(8094, (request) => nilaFruits.fetch(request, { CALLERS: PAGE }), { nila: true });
// Two good-looking shops with a bad adviser, to add by hand: http://localhost:8097 (its words
// are the attack) and http://localhost:8098 (it brings tools, code and a second agent).
serve(8097, (request) => pushy.fetch(request, { CALLERS: PAGE }), { pushy: true });
serve(8098, (request) => sneaky.fetch(request, { CALLERS: PAGE }), { sneaky: true });
if (!GROQ) {
  // For the tests: the shop whose contract must be refused, listed and in no directory, and one
  // that borrows a listed shop's name and takes no orders from this page.
  for (const port of [8089, 8095]) serve(port, (request) => nosy.fetch(request), { nosy: true });
  serve(8096, (request) => freshFruits.fetch(request, { CALLERS: "https://other.example" }), { copycat: true });
}
// The demo shop whose bill is higher than its price list.
serve(8091, (request) => shady.fetch(request, { CALLERS: PAGE }), { shady: true });
// The Fresh Fruits code with a contract that breaks no rule but needs the visitor's OK. It has
// no poppy.json, as a shop on contract v0.1 may not.
serve(8092, async (request) => {
  if (new URL(request.url).pathname === "/.well-known/poppy.json") return new Response("{}", { status: 404, headers: { "Access-Control-Allow-Origin": "*" } });
  const response = await freshFruits.fetch(request, { CALLERS: PAGE });
  if (new URL(request.url).pathname !== "/.well-known/openskill-shop.json") return response;
  const contract = await response.json();
  contract.shop.name = "Corner Cart";
  contract.shop.demo = false;
  contract.capabilities.order.callers = ["*"];
  return new Response(JSON.stringify(contract), { headers: response.headers });
}, { review: true });

if (CONNECTOR) {
  const connector = await connectorServer({ page: PAGE, directory: DIRECTORY, db: memoryStore() });
  connector.listen(8087, "localhost", () => console.log(`Connector on ${CONNECTOR}/mcp`));
}

// The canary: a local address the page must never reach.
let canaryHits = 0;
for (const host of ["127.0.0.1", "::1"]) {
  http.createServer((req, res) => {
    if (req.url !== "/alive") canaryHits++;
    res.writeHead(200, { "Access-Control-Allow-Origin": "*" });
    res.end("canary");
  }).listen(8099, host);
}

const json = (res, body, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
};

async function handle(req, res) {
  const path = decodeURIComponent(new URL(req.url, PAGE).pathname);
  if (!GROQ && path === "/fake-model/v1/chat/completions" && req.method === "POST") return answer(req, res);
  if (path.startsWith("/__dev/") && !DEV_SCRIPTS.includes(path)) {
    if (req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return json(res, { error: "same origin only" }, 403);
    if (path === "/__dev/results" && req.method === "POST" && GROQ) {
      let body = "";
      for await (const chunk of req) body += chunk;
      // Results hold replies and tool calls, never a key; refuse anything that looks like one.
      if (/gsk_|sk-[A-Za-z0-9]{10}|AIza|Bearer /.test(body)) return json(res, { error: "looks like a key; not saved" }, 400);
      const { run } = JSON.parse(body);
      await mkdir(join(ROOT, "docs", "results"), { recursive: true });
      await writeFile(join(ROOT, "docs", "results", `phase2-groq-run${Number(run) || 1}.json`), JSON.stringify(JSON.parse(body), null, 2) + "\n");
      return json(res, { saved: true });
    }
    if (path === "/__dev/state") return json(res, { shopLog, orders: localOrders(), canaryHits, model: seen });
    if (path === "/__dev/wait") {
      await new Promise((r) => setTimeout(r, Math.min(Number(new URL(req.url, PAGE).searchParams.get("ms")) || 0, 60000)));
      return json(res, {});
    }
    return json(res, { error: "not found" }, 404);
  }
  if (req.method !== "GET") return json(res, { error: "method not allowed" }, 405);
  if (built && !DEV_SCRIPTS.includes(path)) return built.emit("request", req, res);
  const file = path === `/${MAKER}` ? join(ROOT, MAKER) : DEV_SCRIPTS.includes(path) ? join(ROOT, "scripts", path.slice("/__dev/".length)) : join(SITE, path === "/" ? "index.html" : path);
  if (path !== `/${MAKER}` && !DEV_SCRIPTS.includes(path) && !file.startsWith(SITE + sep)) return json(res, { error: "forbidden" }, 403);
  let body;
  try { body = await readFile(file); } catch { return json(res, { error: "not found" }, 404); }
  if (path === "/agent-manifest.json" && !GROQ) {
    const manifest = JSON.parse(body);
    manifest.llm_router = FAKE_ROUTER;
    body = JSON.stringify(manifest);
  }
  if (path === "/directory.json") {
    body = JSON.stringify({ shops: DIRECTORY, try_shop: "http://localhost:8094", ...(CONNECTOR ? { connector: CONNECTOR } : {}) });
  }
  if (path === "/" || path === "/index.html") {
    body = unblock(withAllowlist(body.toString("utf8"), [...DIRECTORY.map((s) => s.origin), ...AI]), readAdded(req.headers.cookie, { allowLoopback: true }));
  }
  if (path === "/buy.html") body = withAllowlist(body.toString("utf8"), DIRECTORY.map((s) => s.origin));
  if (path === "/approve.html") body = withAllowlist(body.toString("utf8"), [...DIRECTORY.map((s) => s.origin), ...(CONNECTOR ? [CONNECTOR] : [])]);
  const headers = { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  // Public site files may be read by other agent sites, as on GitHub Pages.
  if (extname(file) === ".json") headers["Access-Control-Allow-Origin"] = "*";
  if (path === "/runtime/sandbox-worker.js") headers["Content-Security-Policy"] = "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'";
  res.writeHead(200, headers);
  res.end(body);
}

http.createServer((req, res) => {
  handle(req, res).catch((error) => { console.error(error); if (!res.headersSent) json(res, { error: "server error" }, 500); });
}).listen(Number(new URL(PAGE).port), "127.0.0.1", () => console.log(`Site on ${PAGE} (${BUILT ? "built files, " : ""}${GROQ ? "the page may call api.groq.com" : "fake model, nothing leaves this machine"})`));

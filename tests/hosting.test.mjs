// The hosted versions of the shop and the site, run on this computer. Firestore is a small
// local stand-in with its REST calls; nothing leaves the machine.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { siteServer } from "../hosting/site-server.mjs";
import { build } from "../scripts/build.mjs";
import { firestoreStore } from "../shops/fresh-fruits/firestore.mjs";
import { limiter, shopServer } from "../shops/fresh-fruits/server.mjs";

const AGENT = "https://agent.example";
const SHOP = "https://shop.example";
const open = [];
after(() => open.forEach((s) => { s.closeAllConnections(); s.close(); }));
const listen = (server) => new Promise((ok) => {
  open.push(server);
  server.listen(0, "127.0.0.1", () => ok(`http://127.0.0.1:${server.address().port}`));
});

/** Firestore's create, read and delete for single documents. */
async function fakeFirestore() {
  const docs = new Map();
  const address = await listen(http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = new URL(req.url, "http://x");
    const send = (status, value = {}) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
    if (req.headers.authorization !== "Bearer test-token") return send(401);
    const id = req.method === "POST" ? url.searchParams.get("documentId") : url.pathname.split("/").at(-1);
    if (req.method === "POST") {
      if (docs.has(id)) return send(409);
      docs.set(id, JSON.parse(body));
      return send(200, docs.get(id));
    }
    if (!docs.has(id)) return send(404);
    if (req.method === "DELETE") { docs.delete(id); return send(200); }
    return send(200, docs.get(id));
  }));
  const store = (keepSeconds = 3600) => firestoreStore({ project: "p", keepSeconds, api: address, token: async () => "test-token" });
  return { docs, store };
}

const order = (more = {}) => ({
  request_id: crypto.randomUUID(), items: [{ id: "apple-shimla", quantity: 2 }], customer_name: "Sam Tester",
  phone: "9000000000", address: "12 Demo Lane, Kochi", pincode: "682001", expected_total: 480, ...more,
});
const send = async (shop, body, headers = {}) => {
  const response = await fetch(`${shop}/order`, { method: "POST", headers: { Origin: AGENT, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  return { status: response.status, ...(await response.json()) };
};

test("an order is kept in Firestore without personal details, and survives a restart", async () => {
  const { docs, store } = await fakeFirestore();
  const first = await listen(shopServer({ origin: SHOP, callers: AGENT, db: store() }));
  const placed = await send(first, order());
  assert.equal(placed.ok, true);
  assert.equal(docs.size, 2);
  assert.doesNotMatch(JSON.stringify([...docs.values()]), /Sam Tester|9000000000|Demo Lane/);
  const second = await listen(shopServer({ origin: SHOP, callers: AGENT, db: store() }));
  const status = await (await fetch(`${second}/order-status?order_id=${placed.order_id}`)).json();
  assert.deepEqual([status.status, status.total], ["received", 480]);
});

test("the same request sent 8 times at once makes one order", async () => {
  const { docs, store } = await fakeFirestore();
  const shop = await listen(shopServer({ origin: SHOP, callers: AGENT, db: store() }));
  const body = order();
  const answers = await Promise.all(Array.from({ length: 8 }, () => send(shop, body)));
  assert.equal(new Set(answers.map((a) => a.order_id)).size, 1);
  assert.ok(answers.every((a) => a.ok === true && a.total === 480));
  assert.equal(answers.filter((a) => a.code === "duplicate").length, 7);
  assert.equal(docs.size, 2);
});

test("expired records no longer count", async () => {
  const { store } = await fakeFirestore();
  const db = store(-1);
  assert.equal(await db.create("order:X", { a: 1 }), true);
  assert.equal(await db.get("order:X"), null);
});

test("a Firestore failure is an error, never a confirmed order", async () => {
  const down = { get: async () => null, create: async () => { throw new Error("down"); }, drop: async () => {} };
  const shop = await listen(shopServer({ origin: SHOP, callers: AGENT, db: down }));
  const answer = await send(shop, order());
  assert.deepEqual([answer.status, answer.ok, answer.order_id], [500, false, undefined]);
});

test("the contract names the configured address, whatever the Host header says", async () => {
  const shop = await listen(shopServer({ origin: SHOP, callers: AGENT, db: null }));
  const { port } = new URL(shop);
  const text = await new Promise((ok) => http.get({ port, host: "127.0.0.1", path: "/.well-known/openskill-shop.json", headers: { Host: "evil.example" } }, async (res) => {
    let t = ""; for await (const c of res) t += c; ok(t);
  }));
  const contract = JSON.parse(text);
  assert.equal(contract.shop.origin, SHOP);
  assert.deepEqual(contract.capabilities.order.callers, [AGENT]);
});

test("limits: other sites, large bodies and too many orders are refused", async () => {
  const { docs, store } = await fakeFirestore();
  const shop = await listen(shopServer({ origin: SHOP, callers: AGENT, db: store() }));
  assert.equal((await send(shop, order(), { Origin: "https://evil.example" })).status, 403);
  assert.equal((await send(shop, order({ address: "x".repeat(30000) }))).status, 413);
  // A made-up X-Forwarded-For must not give a fresh allowance: Cloud Run adds the real one last.
  const statuses = [];
  for (let i = 0; i < 12; i++) statuses.push((await send(shop, order({ expected_total: 1 }), { "X-Forwarded-For": `10.0.0.${i}, 203.0.113.9` })).status);
  assert.deepEqual([statuses[0], statuses.at(-1)], [200, 429]);
  assert.equal(docs.size, 0);
  let time = 0;
  const over = limiter(() => time);
  assert.deepEqual([over("a", 1), over("a", 1)], [false, true]);
  time = 60000;
  assert.equal(over("a", 1), false);
});

test("the build holds only public files, and the site serves only those", async () => {
  const out = await mkdtemp(join(tmpdir(), "openskill-"));
  try {
    await assert.rejects(build({ shop: "http://localhost:8090", out }), /--shop/);
    await build({ shop: SHOP, out });
    const names = await readdir(out, { recursive: true });
    assert.deepEqual(names.filter((n) => /\.(docx|hocon|env)$|PLAN|spikes|results|e2e|fake-model|seller-desk|serve-local/i.test(n)), []);
    const site = await listen(siteServer(join(out, "site", "public")));
    const page = await fetch(site);
    const html = await page.text();
    assert.match(html, /connect-src 'self' https:\/\/shop\.example https:\/\/api\.groq\.com[^;]* https:\/\/api\.otari\.ai/);
    assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    // The page without AI places orders too, so it may not be framed, and it reaches the shops only.
    const buy = await fetch(`${site}/buy.html`);
    assert.equal(buy.headers.get("content-security-policy"), "frame-ancestors 'none'");
    assert.match(await buy.text(), /connect-src 'self' https:\/\/shop\.example;/);
    // Every page has the tab icon, and the way home.
    assert.equal((await fetch(`${site}/icon.svg`)).headers.get("content-type"), "image/svg+xml");
    for (const page of ["index", "buy", "make"]) {
      const html = await (await fetch(`${site}/${page}.html`)).text();
      assert.match(html, /<link rel="icon" href="icon.svg"/, page);
      // The first page is the buyer's. A shop owner has a page of their own, one click away.
      if (page === "index") assert.match(html, /Own a shop\? <a href="make.html">/);
      // Hidden until the page knows the connector's address (the browser tests check that).
      if (page === "index") assert.match(html, /<p class="owners" id="own-assistant" hidden>/);
      if (page === "make") assert.match(html, /<a href=".\/">OpenSkill<\/a> for shop owners/);
      if (page !== "index") assert.match(html, /<a href=".\/">OpenSkill<\/a>/, page);
    }
    // The page that makes a contract reaches nothing, and gets the shops' own file maker.
    const make = await fetch(`${site}/make.html`);
    assert.equal(make.headers.get("content-security-policy"), "frame-ancestors 'none'");
    assert.match(await make.text(), /connect-src 'none'/);
    assert.equal(await (await fetch(`${site}/shops/fresh-fruits/standards.js`)).text(), await readFile(new URL("../shops/fresh-fruits/standards.js", import.meta.url), "utf8"));
    assert.deepEqual(names.filter((n) => /^site.public.shops.fresh-fruits./.test(n)).length, 1);
    assert.equal((await (await fetch(`${site}/directory.json`)).json()).shops[0].origin, SHOP);
    assert.match((await fetch(`${site}/runtime/sandbox-worker.js`)).headers.get("content-security-policy"), /script-src blob:/);
    assert.equal((await fetch(`${site}/bridge/action-bridge.html`)).headers.get("content-security-policy"), null);
    for (const path of ["/server.mjs", "/../server.mjs", "/%2e%2e/server.mjs", "/..%5cserver.mjs", "/Dockerfile"]) {
      assert.equal((await fetch(site + path)).status, 404, path);
    }
    const same = await fetch(site, { headers: { "If-None-Match": page.headers.get("etag") } });
    assert.equal(same.status, 304);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

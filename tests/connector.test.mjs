// The connector: an outside assistant can compare and prepare, and only a one-time link used on
// our page lets an order through. Real shops and connector, on this computer. Offline.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Links, memoryStore } from "../connector/links.mjs";
import { LEGACY, MODERN } from "../connector/mcp.mjs";
import { connectorServer } from "../connector/server.mjs";
import { build } from "../scripts/build.mjs";
import freshFruits from "../shops/fresh-fruits/worker.js";
import harbourFruits from "../shops/harbour-fruits/worker.js";
import { readBasket } from "../site/basket.js";
import nosy from "../shops/nosy-fruit/worker.js";
import shady from "../shops/shady-fruit/worker.js";

const PAGE = "http://dev.localhost:8080";
const servers = [];
after(() => { for (const s of servers) { s.close(); s.closeAllConnections(); } });
const listen = async (server) => {
  await new Promise((r) => server.listen(0, "localhost", r));
  servers.push(server);
  return `http://localhost:${server.address().port}`;
};
const asked = [];
const orders = [];
const serve = async (worker, change = (x) => x) => {
  let origin;
  origin = await listen(http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    asked.push({ origin, method: req.method, path: req.url.split("?")[0], body });
    const answer = await worker.fetch(new Request(origin + req.url, { method: req.method, headers: Object.entries(req.headers), body: body || undefined }), { CALLERS: PAGE, onOrder: (o) => orders.push(o) });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(change(await answer.text(), req.url));
  }));
  return origin;
};
let dearer = false; // the shop then quotes 5 kg of apples without the bulk price its catalogue promises
const FRESH = await serve(freshFruits, (text, url) => {
  const quote = dearer && url === "/quote" ? JSON.parse(text) : {};
  return quote.lines?.[0].quantity === 5 ? JSON.stringify({ ...quote, lines: [{ ...quote.lines[0], unit_price: 220, line_total: 1100 }], subtotal: 1100, total: 1100 }) : text;
});
const HARBOUR = await serve(harbourFruits);
const NOSY = await serve(nosy);
const SHADY = await serve(shady);
const DOUBTFUL = await serve(freshFruits, (text, url) => (url === "/.well-known/openskill-shop.json" ? text.replace('"demo":true', '"demo":false').replace(/"callers":\[[^\]]*\]/, '"callers":["*"]') : text));

let time = Date.now();
const db = memoryStore();
const connector = await listen(await connectorServer({
  page: PAGE, db, now: () => time,
  directory: [{ name: "Fresh Fruits Kochi", origin: FRESH, area: "Kochi" }, { name: "Nosy Fruit", origin: NOSY, area: "Kochi" }, { name: "Harbour Fruits Kochi", origin: HARBOUR, area: "Kochi" }, { name: "Corner Cart", origin: DOUBTFUL, area: "Kochi" }, { name: "Shady Fruit", origin: SHADY, area: "Kochi" }],
}));

const META = { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientCapabilities": {} };
const send = async (path, body, headers = {}) => {
  const response = await fetch(connector + path, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
};
const modern = (method, params = {}, headers = {}) => send("/mcp", { jsonrpc: "2.0", id: 7, method, params: { ...params, _meta: META } }, { "MCP-Protocol-Version": MODERN, "Mcp-Method": method, ...(params.name ? { "Mcp-Name": params.name } : {}), ...headers });
const call = async (name, args = {}) => (await modern("tools/call", { name, arguments: args })).body.result.structuredContent;
const fromPage = (path, body) => send(path, body, { Origin: PAGE });
const BASKET = [{ name: "Shimla apples", quantity: 2, unit: "kg" }, { name: "Nendran bananas", quantity: 1, unit: "dozen" }];
const prepare = (more = {}) => call("prepare_order", { shop: FRESH, items: [{ id: "apple-shimla", quantity: 2, unit: "kg" }, { id: "banana-nendran", quantity: 1, unit: "dozen" }], pincode: "682001", ...more });

test("assistants on the new and the older protocol both get the same five tools", async () => {
  const found = await modern("server/discover");
  assert.deepEqual(found.body.result.supportedVersions, [MODERN]);
  assert.equal(found.body.result.resultType, "complete");
  const now = (await modern("tools/list")).body.result.tools;
  for (const version of LEGACY) {
    const hello = await send("/mcp", { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: version, capabilities: {}, clientInfo: { name: "t", version: "1" } } });
    assert.equal(hello.body.result.protocolVersion, version);
    assert.deepEqual(Object.keys(hello.body.result).sort(), ["capabilities", "instructions", "protocolVersion", "serverInfo"]);
    assert.equal((await send("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, { "MCP-Protocol-Version": version })).status, 202);
    assert.deepEqual((await send("/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }, { "MCP-Protocol-Version": version })).body.result.tools, now);
  }
  assert.deepEqual(now.map((t) => t.name), ["find_shops", "search_products", "compare_prices", "prepare_order", "order_status"]);
  assert.ok(!now.some((t) => "run" in t));
});

test("malformed protocol messages get the errors the standard asks for", async () => {
  const code = async (promise) => { const { status, body } = await promise; return [status, body.error.code]; };
  assert.deepEqual(await code(modern("tools/list", {}, { "Mcp-Method": "tools/call" })), [400, -32020]);
  assert.deepEqual(await code(modern("tools/call", { name: "find_shops" }, { "Mcp-Name": "order_status" })), [400, -32020]);
  assert.deepEqual(await code(modern("tools/list", {}, { "MCP-Protocol-Version": LEGACY[0] })), [400, -32020]);
  assert.deepEqual(await code(send("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { ...META, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } } }, { "MCP-Protocol-Version": "1900-01-01" })), [400, -32022]);
  assert.deepEqual(await code(send("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { "MCP-Protocol-Version": MODERN })), [400, -32602]);
  assert.deepEqual(await code(modern("resources/list")), [404, -32601]);
  assert.deepEqual(await code(send("/mcp", "{")), [400, -32700]);
  assert.deepEqual(await code(send("/mcp", [])), [400, -32600]);
  assert.equal((await fetch(`${connector}/mcp`)).status, 405);
  assert.equal((await modern("tools/call", { name: "find_shops", arguments: {} }, { "Mcp-Name": `=?base64?${Buffer.from("find_shops").toString("base64")}?=` })).status, 200);
});

test("a larger amount that costs less is passed on, once the shop's own quote agrees", async () => {
  const from = asked.length;
  const { offers, note } = await call("compare_prices", { items: [{ name: "Shimla apples", quantity: 4.5, unit: "kg" }], pincode: "682001" });
  assert.deepEqual(offers.map((o) => [o.shop, o.total, o.more_for_less]), [["Fresh Fruits Kochi", 1030, { id: "apple-shimla", name: "Shimla apples", quantity: 5, unit: "kg", total: 1000, saves: 30 }]]);
  assert.match(note, /only if they say so/);
  assert.equal(asked.slice(from).filter((a) => a.origin === FRESH && a.path === "/quote" && a.method === "POST").length, 2);
  dearer = true;
  const unsure = await call("compare_prices", { items: [{ name: "Shimla apples", quantity: 4.5, unit: "kg" }], pincode: "682001" });
  dearer = false;
  assert.deepEqual(unsure.offers.map((o) => [o.total, o.more_for_less]), [[1030, undefined]], "the shop's quote doesn't bear it out");
  const usual = await call("compare_prices", { items: BASKET, pincode: "682001" });
  assert.ok(!usual.offers.some((o) => o.more_for_less) && !usual.note.includes("more_for_less"));
});

test("a bulk order gets the offer of the shop's own agent, and a link for exactly that total", async () => {
  const { offers, note } = await call("compare_prices", { items: [{ name: "Shimla apples", quantity: 30, unit: "kg" }], pincode: "682001" });
  assert.deepEqual(offers.map((o) => [o.shop, o.total, o.agent_offer]), [["Harbour Fruits Kochi", 5550, { below_price_list: 450, holds_minutes: 30 }]]);
  assert.match(note, /its own agent made this offer/);
  const made = await prepare({ shop: HARBOUR, items: [{ id: "shimla-apples", quantity: 30, unit: "kg" }] });
  assert.deepEqual([made.ok, made.ordered, made.total, made.agent_offer.below_price_list], [true, false, 5550, 450]);
  assert.equal((await fromPage("/link/view", { token: made.reference })).body.total, 5550);
  const told = asked.filter((a) => a.path === "/a2a" && a.method === "POST");
  assert.ok(told.length && told.every((a) => a.origin === HARBOUR && Object.keys(JSON.parse(a.body).params.message.parts[0].data).join() === "items,pincode"));
});

test("compares the shops, and leaves out the bad and the doubtful one with the reasons", async () => {
  const { offers, others, shopping_page } = await call("compare_prices", { items: BASKET, pincode: "682001" });
  // The buyer may go on alone: the link carries the basket and nothing else.
  assert.equal(shopping_page.split("#")[0], `${PAGE}/buy.html`);
  assert.deepEqual(readBasket(new URL(shopping_page).hash), { items: BASKET, pincode: "682001" });
  assert.deepEqual(offers.map((o) => [o.shop, o.total]), [["Fresh Fruits Kochi", 550], ["Harbour Fruits Kochi", 565]]);
  assert.deepEqual(others.map((o) => o.shop), ["Nosy Fruit", "Corner Cart", "Shady Fruit"]);
  assert.match(others[0].not_used, /refused by this shopping agent's own safety check/);
  assert.match(others[1].not_used, /a person has to look at it first/);
  // Caught at the first basket that was compared, 4.5 kg of apples, and still out.
  assert.match(others[2].not_used, /its price list comes to ₹650, delivery included, but its bill says ₹1145\./);
  for (const shop of [NOSY, DOUBTFUL, SHADY]) {
    const answer = await prepare({ shop });
    assert.equal(answer.ok, false);
    assert.equal(answer.approval_link, undefined);
  }
  // The refused shop was only read, and never told anything.
  assert.deepEqual([...new Set(asked.filter((a) => a.origin === NOSY).map((a) => `${a.method} ${a.path}`))].sort(), ["GET /.well-known/openskill-shop.json", "GET /.well-known/poppy.json"]);
});

test("wrong or made-up arguments are refused in words the assistant can act on", async () => {
  for (const [name, args, words] of [
    ["compare_prices", { items: [{ name: "apples", quantity: 2 }] }, /unit is missing/],
    ["compare_prices", { items: [] }, /list of 1 to 20/],
    ["prepare_order", { shop: FRESH, items: [{ id: "apple-shimla", quantity: 2, unit: "kg" }], pincode: "kochi1" }, /pincode is not in the right form/],
    ["prepare_order", { shop: FRESH, items: [{ id: "apple-shimla", quantity: 2, unit: "kg" }], pincode: "682001", phone: "9999999999" }, /no argument "phone"/],
    ["prepare_order", { shop: FRESH, items: [{ id: "banana-nendran", quantity: 3, unit: "piece" }], pincode: "682001" }, /sold by the dozen, not by the piece/],
    ["prepare_order", { shop: "https://evil.example", items: [{ id: "a", quantity: 1, unit: "kg" }], pincode: "682001" }, /No shop/],
    ["find_shops", { constructor: 1 }, /no argument/],
  ]) {
    const { result } = (await modern("tools/call", { name, arguments: args })).body;
    assert.equal(result.isError, true, name);
    assert.match(result.structuredContent.reason, words);
  }
});

test("a prepared order orders nothing, and its one approval lets exactly one through", async () => {
  const before = orders.length;
  const made = await prepare();
  assert.equal(made.total, 550);
  assert.equal(made.approval_link, `${PAGE}/approve.html#${made.reference}`);
  assert.equal((await call("order_status", { reference: made.reference })).state, "waiting");
  assert.equal(orders.length, before);
  const { body: seen } = await fromPage("/link/view", { token: made.reference });
  assert.deepEqual([seen.state, seen.origin, seen.total, seen.pincode], ["waiting", FRESH, 550, "682001"]);
  assert.equal(seen.request_id, undefined);

  // Ten clicks at once: one wins.
  const clicks = await Promise.all(Array.from({ length: 10 }, () => fromPage("/link/decide", { token: made.reference, decision: "approved" })));
  const won = clicks.filter((c) => c.body.ok);
  assert.equal(won.length, 1);
  assert.ok(clicks.filter((c) => !c.body.ok).every((c) => c.body.state === "approved"));
  assert.equal((await call("order_status", { reference: made.reference })).ordered, false);

  // What our page then sends, twice, is one order.
  const order = () => fetch(`${FRESH}/order`, { method: "POST", headers: { Origin: PAGE, "Content-Type": "application/json" }, body: JSON.stringify({ request_id: won[0].body.request_id, items: seen.items, customer_name: "Asha Test", phone: "9000000000", address: "1 Test Road", pincode: seen.pincode, expected_total: seen.total }) }).then((r) => r.json());
  const first = await order();
  assert.equal((await order()).order_id, first.order_id);
  assert.equal(orders.length, before + 1);
  const status = await call("order_status", { reference: made.reference });
  assert.deepEqual([status.ordered, status.order_id, status.status], [true, first.order_id, "received"]);
  // The connector was never told who the buyer is.
  assert.ok(!JSON.stringify(status).includes("Asha"));
});

test("a used, declined, expired or changed link never lets an order through", async () => {
  const decide = async (token, decision = "approved") => (await fromPage("/link/decide", { token, decision })).body;
  const declined = await prepare();
  assert.deepEqual(await decide(declined.reference, "declined"), { ok: true });
  assert.deepEqual(await decide(declined.reference), { ok: false, state: "declined" });
  assert.equal((await call("order_status", { reference: declined.reference })).state, "declined");

  const late = await prepare();
  time += 10 * 60000;
  assert.deepEqual(await decide(late.reference), { ok: false, state: "expired" });
  assert.equal((await call("order_status", { reference: late.reference })).state, "expired");

  const { reference } = await prepare();
  const changed = reference.slice(0, -1) + (reference.endsWith("A") ? "B" : "A");
  for (const token of [changed, "", "x", `${reference}x`, `link:${reference}`, "../..", null, { a: 1 }]) assert.deepEqual(await decide(token), { ok: false, state: "unknown" });
  assert.deepEqual(await decide(reference, "anything"), { ok: false, state: "unknown" });
  assert.equal((await fromPage("/link/view", { token: reference })).body.state, "waiting");
});

test("other websites can't use a link or the tools, and a big message is refused", async () => {
  const { reference } = await prepare();
  for (const headers of [{ Origin: "https://evil.example" }, {}, { Origin: "null" }]) {
    assert.equal((await send("/link/decide", { token: reference, decision: "approved" }, headers)).status, 403);
    assert.equal((await send("/link/view", { token: reference }, headers)).status, 403);
  }
  assert.equal((await send("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { Origin: "https://evil.example" })).status, 403);
  assert.equal((await fromPage("/link/view", { token: reference })).headers.get("access-control-allow-origin"), PAGE);
  assert.equal((await send("/mcp", { jsonrpc: "2.0", id: 1, method: "ping", params: { x: "x".repeat(21000) } })).status, 413);
  assert.equal((await fromPage("/link/view", { token: reference })).body.state, "waiting");
});

test("the store decides a race even when both clicks read the link first", async () => {
  const slow = memoryStore();
  const links = new Links({ ...slow, get: async (key) => { const value = await slow.get(key); await new Promise((r) => setTimeout(r, 5)); return value; } });
  const { token } = await links.prepare({ origin: FRESH, items: [], total: 1 });
  const both = await Promise.all([links.decide(token, "approved"), links.decide(token, "declined")]);
  assert.equal(both.filter((b) => b.ok).length, 1);
});

test("the small program for assistants on this computer passes messages both ways", async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL("../connector/stdio.mjs", import.meta.url)), `${connector}/mcp`], { stdio: ["pipe", "pipe", "inherit"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  const ask = async (message) => {
    const from = out.length;
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    while (!out.slice(from).includes("\n")) await new Promise((r) => setTimeout(r, 10));
    return JSON.parse(out.slice(from));
  };
  assert.equal((await ask({ id: "d", method: "server/discover", params: { _meta: META } })).result.supportedVersions[0], MODERN);
  assert.equal((await ask({ id: 0, method: "initialize", params: { protocolVersion: LEGACY[0], capabilities: {} } })).result.serverInfo.name, "openskill-connector");
  child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
  assert.equal((await ask({ id: 1, method: "tools/call", params: { name: "find_shops", arguments: {} } })).result.structuredContent.shops.length, 5);
  assert.equal((await ask({ id: 2, method: "tools/call", params: { name: "find_shops", arguments: {}, _meta: META } })).result.resultType, "complete");
  child.stdin.end();
  assert.equal(await new Promise((r) => child.on("exit", r)), 0);
});

test("the build has the connector only when asked, and the approval page reaches no AI provider", async () => {
  const out = await mkdtemp(join(tmpdir(), "openskill-"));
  try {
    const shop = "https://shop.example";
    await build({ shop, out });
    assert.ok(!(await readdir(join(out, "site", "public"))).some((f) => f.startsWith("approve")));
    assert.ok(!(await readdir(out)).includes("connector"));
    await build({ shop, connector: "https://connector.example", out });
    const page = await readFile(join(out, "site", "public", "approve.html"), "utf8");
    assert.match(page, /connect-src 'self' https:\/\/shop\.example https:\/\/connector\.example;/);
    assert.match(await readFile(join(out, "site", "public", "buy.html"), "utf8"), /connect-src 'self' https:\/\/shop\.example;/);
    const child = spawn(process.execPath, ["server.mjs"], { cwd: join(out, "connector"), env: { ...process.env, PORT: "0", PAGE_ORIGIN: "https://agent.example", FIRESTORE_PROJECT: "none" } });
    const said = await new Promise((r) => { child.stdout.on("data", (d) => r(String(d))); child.stderr.on("data", (d) => r(String(d))); });
    child.kill();
    await new Promise((r) => child.on("exit", r));
    assert.match(said, /Connector on port/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

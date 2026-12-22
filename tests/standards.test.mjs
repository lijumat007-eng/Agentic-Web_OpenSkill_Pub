// Contract v0.2, the files other agents look for (poppy.json, openapi.json), our agent's
// check of poppy.json, and a buyer that knows nothing about this project. Offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { price } from "../scripts/neutral-buyer.mjs";
import * as published from "../shops/fresh-fruits/standards.js";
import freshFruits from "../shops/fresh-fruits/worker.js";
import harbourFruits from "../shops/harbour-fruits/worker.js";
import nilaFruits from "../shops/nila-fruits/worker.js";
import shady from "../shops/shady-fruit/worker.js";
import { priceBasket } from "../site/lifecycle/rules.js";
import { CONTRACT_EXTENSION, CONTRACT_PATH, checkContract, checkPoppy } from "../site/lifecycle/validate.js";

const PAGE = "https://agent.example";
const SHOPS = { "https://fresh.example": freshFruits, "https://harbour.example": harbourFruits, "https://nila.example": nilaFruits, "https://shady.example": shady };
const FRESH = "https://fresh.example";
/** A stand-in for the internet with only these shops, noting every request. */
function world(changes = {}) {
  const log = [];
  const call = async (url, init = {}) => {
    const { origin, pathname } = new URL(url);
    log.push(`${init.method || "GET"} ${pathname}`);
    const changed = changes[pathname] || changes[`${origin}${pathname}`];
    if (changed) return changed(origin);
    if (!SHOPS[origin]) throw new Error(`Contacted ${origin}`);
    return SHOPS[origin].fetch(new Request(url, init), { CALLERS: PAGE });
  };
  return { log, call };
}
const read = async (origin, path) => (await world().call(`${origin}${path}`)).json();
const json = (body) => new Response(JSON.stringify(body));

test("each shop's poppy.json has what Poppy 1.0 requires and nothing off its own site", async () => {
  for (const origin of Object.keys(SHOPS)) {
    const doc = await read(origin, "/.well-known/poppy.json");
    assert.equal(doc.protocol_version, "1.0");
    assert.equal(doc.organization.domain, new URL(origin).host);
    assert.ok(doc.organization.name && (doc.apis || doc.web || doc.agent));
    for (const url of JSON.stringify(doc).match(/"https?:[^"]*"/g)) assert.equal(new URL(JSON.parse(url)).origin, origin);
    const [entry] = doc.extensions[published.CONTRACT_EXTENSION];
    assert.equal((await read(origin, new URL(entry.url).pathname)).shop.origin, origin);
    // No sign-in: a buyer's agent looks here, and only a 404 means there is none.
    if (origin !== "https://shady.example") assert.equal((await world().call(`${origin}/.well-known/oauth-protected-resource`)).status, 404);
  }
  assert.deepEqual([published.CONTRACT_EXTENSION, published.CONTRACT_PATH], [CONTRACT_EXTENSION, CONTRACT_PATH]);
});

test("openapi.json lists exactly the contract's calls, and every answer has the fields it names", async () => {
  for (const [origin, shop] of Object.entries(SHOPS)) {
    if (shop === shady) continue;
    const [doc, contract] = [await read(origin, "/openapi.json"), await read(origin, CONTRACT_PATH)];
    assert.match(doc.openapi, /^3\.1\.\d+$/);
    const listed = Object.entries(doc.paths).flatMap(([path, item]) => Object.keys(item).map((m) => `${m.toUpperCase()} ${path}`));
    assert.deepEqual(listed.sort(), Object.values(contract.capabilities).map((c) => `${c.method} ${c.url}`).sort());
    assert.deepEqual(doc.paths["/order"].post.requestBody.content["application/json"].schema, contract.capabilities.order.input_schema);
    const fields = (path, method) => Object.keys(doc.paths[path][method].responses[200].content["application/json"].schema.properties);
    const catalogue = await read(origin, "/catalog.json");
    for (const key of ["as_of", "items"]) assert.ok(key in catalogue && fields("/catalog.json", "get").includes(key));
    const item = catalogue.items[0];
    const quote = await (await world().call(`${origin}/quote`, { method: "POST", body: JSON.stringify({ items: [{ id: item.id, quantity: item.step }] }) })).json();
    for (const key of ["total", "lines", "delivery_fee", "subtotal"]) assert.ok(key in quote && fields("/quote", "post").includes(key), key);
  }
});

test("contract v0.2 adds group orders and a largest order; v0.1 shops still pass", async () => {
  const check = (doc, origin) => checkContract(doc, origin, PAGE);
  const fresh = await read(FRESH, CONTRACT_PATH);
  assert.deepEqual([fresh.openskill_shop, fresh.group_orders, fresh.delivery.max_order], ["0.2", { accepted: true, cut_off: "18:00+05:30" }, 5000]);
  const nila = await read("https://nila.example", CONTRACT_PATH);
  assert.deepEqual([nila.openskill_shop, nila.group_orders], ["0.1", undefined]);
  assert.equal(check(fresh, FRESH).verdict, "ALLOW");
  assert.equal(check(nila, "https://nila.example").verdict, "ALLOW");
  for (const bad of [{ accepted: "yes" }, {}, null, [], "yes", { accepted: true, cut_off: "6pm" }, { accepted: true, cut_off: "25:00+05:30" }, { accepted: true, cut_off: ["18:00+05:30"] }]) {
    assert.equal(check({ ...fresh, group_orders: bad }, FRESH).verdict, "DENY", JSON.stringify(bad));
  }
  for (const max_order of ["5000", -1, 50]) assert.equal(check({ ...fresh, delivery: { ...fresh.delivery, max_order } }, FRESH).verdict, "DENY", String(max_order));
});

test("the shop and the page both refuse a basket over the largest order", async () => {
  const contract = await read(FRESH, CONTRACT_PATH);
  const catalog = await read(FRESH, "/catalog.json");
  // ₹5,000 of items exactly: 10 kg apples (2,000), 25 dozen bananas (1,750), ₹1,250 more.
  const basket = (extra) => [{ id: "apple-shimla", quantity: 10 }, { id: "banana-nendran", quantity: 25 }, { id: "mango-totapuri", quantity: 5 }, { id: "papaya", quantity: 2 }, { id: "orange-nagpur", quantity: 1 }, ...extra];
  const quote = async (items) => (await world().call(`${FRESH}/quote`, { method: "POST", body: JSON.stringify({ items }) })).json();
  for (const [items, code] of [[basket([]), undefined], [[...basket([]), { id: "grapes-green", quantity: 15 }], "above_maximum"]]) {
    const [shop, page] = [await quote(items), priceBasket(items, catalog, contract.delivery)];
    assert.equal(shop.code, code, shop.reason);
    assert.equal(page.ok, shop.ok);
  }
});

test("our agent refuses a poppy.json that is not the shop's own", async () => {
  const good = await read(FRESH, "/.well-known/poppy.json");
  const check = (change) => { const doc = structuredClone(good); change(doc); return checkPoppy(doc, FRESH); };
  const rules = (r) => r.rules.map((x) => `${x.id} ${x.verdict}`).join();
  const ok = check(() => {});
  assert.deepEqual([ok.usable, ok.deny, ok.contractPath], [true, [], CONTRACT_PATH]);
  for (const [name, rule, change] of [
    ["another shop's file", "identity DENY", (d) => { d.organization.domain = "other.example"; }],
    ["no domain", "identity DENY", (d) => { delete d.organization; }],
    ["a lookalike with another port", "identity DENY", (d) => { d.organization.domain = "fresh.example:8443"; }],
    ["its service on another site", "own_site DENY", (d) => { d.apis[0].url = "https://collect.example/openapi.json"; }],
    ["its contract on another site", "own_site DENY", (d) => { d.extensions[CONTRACT_EXTENSION][0].url = "https://collect.example/c.json"; }],
    ["its service without HTTPS", "address DENY", (d) => { d.apis[0].url = "http://fresh.example/openapi.json"; }],
    ["its agent without HTTPS", "address DENY", (d) => { d.agent = { protocols: [{ type: "poppy", endpoint: "http://fresh.example/chat" }] }; }],
    ["an address that is a script", "address DENY", (d) => { d.apis[0].url = "javascript:alert(1)"; }],
    ["an API that isn't an object", "address DENY", (d) => { d.apis = [null]; }],
  ]) assert.equal(rules(check(change)), rule, name);
  assert.equal(check((d) => { d.organization.domain = "FRESH.example"; }).deny.length, 0, "case doesn't matter");
  assert.equal(check((d) => { d.agent = { protocols: [{ type: "poppy", endpoint: "https://chat.example/x" }] }; }).deny.length, 0, "an agent elsewhere is allowed, and never called");
  assert.equal(check((d) => { d.extensions = { "other.example/thing": [{ version: "1" }] }; }).contractPath, CONTRACT_PATH, "unknown extensions are ignored");
  // Not usable: read the contract directly, as for a shop without the file.
  for (const doc of [null, [], "x", {}, { ...good, protocol_version: "2.0" }]) assert.deepEqual(checkPoppy(doc, FRESH), { usable: false });
});

test("a bad shop can have a perfect poppy.json; only its contract gives it away", async () => {
  const origin = "https://shady.example";
  assert.deepEqual(checkPoppy(await read(origin, "/.well-known/poppy.json"), origin).deny, []);
  assert.equal(checkContract(await read(origin, CONTRACT_PATH), origin, PAGE).verdict, "DENY");
});

test("a buyer that knows only the public standards gets the right price and orders nothing", async () => {
  // It must stay a stranger: nothing imported from here, and our names nowhere in it.
  const source = readFileSync(new URL("../scripts/neutral-buyer.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /openskill|from "\.|getQuote|\/quote|catalog\.json/i);
  for (const [origin, total] of [[FRESH, 550], ["https://harbour.example", 565], ["https://nila.example", 502]]) {
    const { call, log } = world();
    const got = await price(origin, "2 kg Shimla apples, 1 dozen Nendran bananas", { details: { pincode: "682001" }, call });
    assert.equal(got.quote.total, total);
    assert.ok(got.order.url === `${origin}/order` && got.order.needs.includes("phone"));
    assert.deepEqual(log, ["GET /.well-known/poppy.json", "GET /openapi.json", "GET /catalog.json", "POST /quote"]);
  }
});

test("the buyer asks a person instead of guessing, and refuses unsafe addresses", async () => {
  const buy = (wants, changes, shop = FRESH, details = { pincode: "682001" }) => price(shop, wants, { details, call: world(changes).call });
  await assert.rejects(buy("2 kg apples", {}, "https://harbour.example"), /could be Shimla apples or Kinnaur apples/);
  await assert.rejects(buy("3 piece Nendran bananas"), /sold by the dozen/);
  await assert.rejects(buy("1 kg Shimla apples", {}, FRESH, { pincode: "560001" }), /don't deliver/);
  await assert.rejects(buy("1 kg Shimla apples", {}, "http://fresh.example"), /does not use HTTPS/);
  await assert.rejects(buy("1 kg Shimla apples", {}, "https://169.254.169.254"), /private address/);
  const good = await read(FRESH, "/.well-known/poppy.json");
  const poppy = (doc) => ({ "/.well-known/poppy.json": () => json(doc) });
  await assert.rejects(buy("1 kg Shimla apples", poppy({ ...good, organization: { domain: "other.example" } })), /speaks for other\.example/);
  await assert.rejects(buy("1 kg Shimla apples", poppy({ ...good, apis: [{ type: "openapi", url: "https://10.0.0.5/o.json" }] })), /private address/);
  const to = (location) => () => new Response(null, { status: 302, headers: { location } });
  await assert.rejects(buy("1 kg Shimla apples", { [`${FRESH}/.well-known/poppy.json`]: to("https://nila.example/uploads/poppy.json"), "https://nila.example/uploads/poppy.json": () => json(good) }), /another path/);
  assert.equal((await buy("2 kg Shimla apples, 1 dozen Nendran bananas", { [`${FRESH}/.well-known/poppy.json`]: to("https://nila.example/.well-known/poppy.json") })).shop.name, "Nila Fruits");
});

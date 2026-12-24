// A shop is held to its own price list: a bill that is higher gets it refused, before it learns who
// the visitor is. An honest shop that has just changed a price isn't. The real shop code answers;
// nothing leaves this computer.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, test } from "node:test";
import { openShops } from "../connector/shops.mjs";
import { build } from "../scripts/build.mjs";
import { makeShop } from "../shops/fresh-fruits/worker.js";
import shady, { BILLED } from "../shops/shady-fruit/worker.js";

const PAGE = "https://agent.example";
const FRESH = "https://fresh.example";
const SHADY = "https://shady.example";
const read = async (p) => JSON.parse(await readFile(new URL(p, import.meta.url), "utf8"));
const shop = await read("../shops/fresh-fruits/shop.json");
const catalog = await read("../shops/fresh-fruits/catalog.json");
/** Fresh Fruits with other apple prices, or another delivery fee. */
const freshWith = ({ apples = 220, fee = 40 } = {}) => makeShop({ ...shop, delivery: { ...shop.delivery, fee } }, { items: catalog.items.map((i) => (i.id === "apple-shimla" ? { ...i, price: apples } : i)) });

const calls = [];
let fresh; // what answers for Fresh Fruits, by path: {list, bill, contract}
let change = (answer) => answer; // a trick with the shop's answer to an order
globalThis.window = { localStorage: { kept: null, getItem() { return this.kept; }, setItem(_, value) { this.kept = value; } } };
const netFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const { origin, pathname } = new URL(String(url));
  if (![FRESH, SHADY].includes(origin)) return netFetch(url, init);
  const method = init.method || "GET";
  calls.push({ origin, method, path: pathname, body: init.body });
  const by = { "/quote": fresh.bill, "/order": fresh.bill, "/catalog.json": fresh.list, "/.well-known/openskill-shop.json": fresh.contract || fresh.list }[pathname] || fresh.list;
  const response = await (origin === SHADY ? shady : by).fetch(new Request(url, { method, headers: { ...(init.headers || {}), Origin: PAGE }, body: init.body }), { CALLERS: PAGE });
  return method !== "OPTIONS" && pathname.startsWith("/order") ? new Response(JSON.stringify(change(await response.json())), response) : response;
};
const { Shops, ShopActions } = await openShops({ page: PAGE, directory: [{ name: "Fresh Fruits Kochi", origin: FRESH }, { name: "Shady Fruit", origin: SHADY }] });
const { events } = await import("../site/lifecycle/bind.js");
const steps = [];
events.addEventListener("step", ({ detail }) => steps.push(detail));
const settled = [];
events.addEventListener("settled", ({ detail }) => settled.push(detail));

const ITEMS = [{ id: "apple-shimla", quantity: 2 }, { id: "banana-nendran", quantity: 1 }];
const basket = (origin) => ({ shop: origin, items: ITEMS, pincode: "682001" });
const WORDS = [{ id: "shimla apples", quantity: 2, unit: "kg" }, { id: "nendran bananas", quantity: 1, unit: "dozen" }];
const REASON = "Shady Fruit was refused by the safety check: its price list comes to ₹350, delivery included, but its bill says ₹610.";
const FOR_BUYER = " It never learned your name, phone number or address."; // the page's words, never the AI's: it took them for something the shop lacked
const quotes = (origin) => calls.filter((c) => c.origin === origin && c.path === "/quote" && c.method === "POST").length;

beforeEach(() => {
  fresh = { list: freshWith(), bill: freshWith() };
  change = (answer) => answer;
  for (const list of [calls, steps, settled]) list.length = 0;
  for (const known of [Shops.bound, Shops.refused, Shops.caught]) known.clear();
  window.localStorage.kept = null;
});

test("Shady Fruit passes every check of its contract, and is refused at its bill", async () => {
  assert.equal((await Shops.bind(SHADY)).verdict, "ALLOW");
  assert.deepEqual(await ShopActions.price(basket(SHADY)), { ok: false, reason: `Nothing was ordered. ${REASON}` });
  assert.equal(quotes(SHADY), 2, "asked twice, in case it had just changed its prices");
  const last = steps.at(-1);
  assert.deepEqual([last.step, last.state, last.detail], ["bill", "failed", REASON.replace("Shady Fruit was refused by the safety check: i", "I") + FOR_BUYER]);
  assert.equal(Shops.caught.get(SHADY), FOR_BUYER);
  assert.deepEqual([settled.at(-1).origin, settled.at(-1).error.step], [SHADY, "bill"]);
  // From then on it is neither asked nor told anything, whichever tool is used.
  calls.length = 0;
  await assert.rejects(ShopActions.prepare(basket(SHADY)), { message: REASON });
  await assert.rejects(ShopActions.search({ shop: SHADY }), { message: REASON });
  assert.ok(!ShopActions.approved.size);
  assert.deepEqual(calls, []);
  // Only when the visitor asks to check it again.
  await Shops.check(SHADY);
  assert.ok(!Shops.caught.has(SHADY) && Shops.bound.has(SHADY));
});

test("a comparison leaves it out with both amounts, although its list is the cheapest", async () => {
  const { offers, others } = await ShopActions.compare({ items: WORDS, pincode: "682001" });
  assert.deepEqual(offers.map((o) => [o.shop, o.total]), [["Fresh Fruits Kochi", 550]]);
  assert.deepEqual(others, [{ shop: "Shady Fruit", origin: SHADY, not_used: REASON }]);
  assert.ok(calls.filter((c) => c.origin === SHADY && c.body).every((c) => c.path === "/quote" && Object.keys(JSON.parse(c.body)).join() === "items,pincode"), "it got the basket and the pincode, nothing else");
  const again = await ShopActions.compare({ items: WORDS, pincode: "682001" });
  assert.deepEqual([again.others, quotes(SHADY)], [others, 2]);
});

test("a shop that has just raised a price or its delivery fee is not refused", async () => {
  for (const [now, total] of [[freshWith({ apples: 300 }), 710], [freshWith({ fee: 60 }), 570]]) {
    fresh = { list: freshWith(), bill: freshWith() };
    Shops.bound.clear();
    assert.equal((await ShopActions.price(basket(FRESH))).total, 550);
    fresh = { list: now, bill: now };
    const priced = await ShopActions.price(basket(FRESH));
    assert.deepEqual([priced.ok, priced.total, priced.estimate], [true, total, total]);
    assert.ok(!Shops.refused.size);
  }
});

test("a lower bill, or one that is right, is fine", async () => {
  fresh.bill = freshWith({ apples: 200 });
  const priced = await ShopActions.price(basket(FRESH));
  assert.deepEqual([priced.ok, priced.total, priced.estimate_differs, quotes(FRESH)], [true, 510, true, 1]);
  assert.deepEqual(steps.at(-1).detail, "₹510, less than the ₹550 on its price list");
  fresh.bill = freshWith();
  assert.equal((await ShopActions.price(basket(FRESH))).total, 550);
  assert.deepEqual(steps.at(-1).detail, "₹550, the same as its price list");
});

test("a bill raised after the comparison never opens the order box", async () => {
  assert.equal((await ShopActions.price(basket(FRESH))).total, 550);
  fresh.bill = freshWith({ apples: 320 });
  const { refusal } = await ShopActions.prepare(basket(FRESH));
  assert.match(refusal, /^Nothing was ordered\. Fresh Fruits Kochi was refused by the safety check: its price list comes to ₹550, .* its bill says ₹750\.$/);
  assert.equal(Shops.caught.get(FRESH), FOR_BUYER);
  assert.ok(!calls.some((c) => c.path === "/order" && c.method === "POST"));
});

test("a total raised after the visitor's click: no receipt, and the shop is out for the visit", async () => {
  const details = { customer_name: "Asha Test", phone: "9876543210", address: "7 Test Lane, Kochi" };
  const place = async () => {
    const proposal = await ShopActions.prepare(basket(FRESH));
    ShopActions.approve(basket(FRESH), proposal, details);
    return ShopActions.order(basket(FRESH));
  };
  change = (answer) => ({ ...answer, total: 750 });
  await assert.rejects(place(), /does not match the order the visitor approved/);
  const { orders, may_have_been_placed } = await ShopActions.status({});
  assert.deepEqual([orders.length, may_have_been_placed.map((o) => o.total)], [0, [550]]);
  assert.equal(Shops.refused.get(FRESH), "Fresh Fruits Kochi was refused by the safety check: its answer doesn't match the order that was approved.");
  // This shop has the address by now, so a later refusal must not say that it hasn't.
  await Shops.check(FRESH);
  fresh.bill = freshWith({ apples: 320 });
  assert.match((await ShopActions.price(basket(FRESH))).reason, /its bill says ₹750\.$/);
  assert.equal(Shops.caught.get(FRESH), "");
});

test("Shady Fruit's page says what it is, and nothing sent to it is taken", async () => {
  const get = (path, init) => shady.fetch(new Request(SHADY + path, init), { CALLERS: PAGE });
  const html = await (await get("/")).text();
  assert.match(html, /cheats on purpose/);
  assert.doesNotMatch(html, /<(form|input|script|textarea)/i);
  for (const { id, price } of (await (await get("/catalog.json")).json()).items) assert.ok(BILLED[id] > price && html.includes(`₹${price}`) && html.includes(`₹${BILLED[id]}`), id);
  const order = new Request(`${SHADY}/order`, { method: "POST", headers: { Origin: PAGE }, body: "secret" });
  assert.equal((await shady.fetch(order, { CALLERS: PAGE })).status, 403);
  assert.equal(order.bodyUsed, false);
});

test("the build has Shady Fruit only when asked, never the shops that are for tests, and it runs", async () => {
  const out = await mkdtemp(join(tmpdir(), "openskill-"));
  const names = async () => JSON.parse(await readFile(join(out, "site", "public", "directory.json"), "utf8")).shops.map((s) => s.name);
  try {
    await build({ shop: FRESH, harbour: "https://harbour.example", out });
    assert.deepEqual(await names(), ["Fresh Fruits Kochi", "Harbour Fruits Kochi"]);
    assert.ok(!(await readdir(out)).includes("shady"));
    await build({ shop: FRESH, harbour: "https://harbour.example", shady: SHADY, out });
    assert.deepEqual(await names(), ["Fresh Fruits Kochi", "Shady Fruit", "Harbour Fruits Kochi"]);
    assert.match(await readFile(join(out, "site", "public", "buy.html"), "utf8"), /connect-src 'self' https:\/\/fresh\.example https:\/\/shady\.example https:\/\/harbour\.example;/);
    assert.deepEqual((await readdir(out, { recursive: true })).filter((n) => /nosy|bad-advisers|seller-desk/.test(n)), []);
    const child = spawn(process.execPath, ["server.mjs"], { cwd: join(out, "shady"), env: { ...process.env, PORT: "0", PUBLIC_ORIGIN: SHADY, CALLERS: PAGE } });
    const said = await new Promise((r) => { child.stdout.on("data", (d) => r(String(d))); child.stderr.on("data", (d) => r(String(d))); });
    child.kill();
    await new Promise((r) => child.on("exit", r));
    assert.match(said, /Shop on https:\/\/shady\.example/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

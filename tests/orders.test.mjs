// An order from the agent's request to the shop: who learns what, what is remembered, and what a
// short outage does. The real shop code answers; nothing leaves this computer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, test } from "node:test";
import { openShops } from "../connector/shops.mjs";
import { makeShop } from "../shops/fresh-fruits/worker.js";
import { OrderBook } from "../site/orders.js";

const PAGE = "https://agent.example";
const SHOP = "https://fresh.example";
const DAY = 24 * 3600 * 1000;
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const worker = makeShop(read("../shops/fresh-fruits/shop.json"), read("../shops/fresh-fruits/catalog.json"));

const calls = []; // {method, path, body} of every request to the shop
let trouble = () => null; // what goes wrong with a request, if anything
globalThis.fetch = async (url, init = {}) => {
  const { origin, pathname, search } = new URL(String(url));
  assert.equal(origin, SHOP, "only the shop is ever contacted");
  const call = { method: init.method || "GET", path: pathname + search, body: init.body };
  calls.push(call);
  const wrong = trouble(call);
  if (wrong) return wrong;
  return worker.fetch(new Request(url, { method: call.method, headers: { ...(init.headers || {}), Origin: PAGE }, body: init.body }), { CALLERS: PAGE });
};

/** A browser's storage. */
function storage() {
  const kept = new Map();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: (k) => void kept.delete(k), all: () => [...kept.values()].join() };
}
globalThis.window = { localStorage: storage() };
const { Shops, ShopActions } = await openShops({ page: PAGE, directory: [{ name: "Fresh Fruits Kochi", origin: SHOP }] });

const ORDER = { shop: SHOP, items: [{ id: "apple-shimla", quantity: 2 }, { id: "banana-nendran", quantity: 1 }], pincode: "682001" };
const DETAILS = { customer_name: "Asha Test", phone: "9876543210", address: "7 Secret Lane, Kochi", pincode: "682001" };
const PRIVATE = /Asha|9876543210|Secret Lane/;
const place = async (details = DETAILS) => {
  const proposal = await ShopActions.prepare(ORDER);
  ShopActions.approve(ORDER, proposal, details);
  return { proposal, result: await ShopActions.order(ORDER) };
};

beforeEach(() => {
  trouble = () => null;
  calls.length = 0;
  Shops.bound.clear();
  Shops.refused.clear();
  window.localStorage = storage();
});

test("the agent's order tool can't take a name, phone or address", () => {
  const { properties, additionalProperties, required } = ShopActions.orderAction().inputSchema;
  assert.deepEqual([Object.keys(properties), additionalProperties, required], [["shop", "items", "pincode"], false, ["shop", "items"]]);
});

test("without a pincode the agent is told to ask for that and nothing else", async () => {
  const { refusal } = await ShopActions.prepare({ shop: SHOP, items: ORDER.items });
  assert.match(refusal, /needs the delivery pincode\. Ask the visitor for that only/);
});

test("the shop gets what the visitor typed; the agent gets the order and not the details", async () => {
  const { proposal, result } = await place();
  assert.deepEqual([result.ok, result.total, result.earliest_delivery], [true, 550, "24 hours after ordering"]);
  const sent = JSON.parse(calls.find((c) => c.path === "/order" && c.method === "POST").body);
  assert.deepEqual(sent, ShopActions.orderBody(ORDER, proposal, DETAILS), "the dialog shows exactly this");
  assert.deepEqual([sent.customer_name, sent.phone, sent.address, sent.pincode], Object.values(DETAILS));
  assert.doesNotMatch(JSON.stringify([proposal.lines, result, await ShopActions.status({})]), PRIVATE);
  // Only what the contract says the shop receives, whatever else was typed.
  assert.ok(!("email" in ShopActions.orderBody(ORDER, proposal, { ...DETAILS, email: "asha@x.example" })));
});

test("an order without a needed detail, or without a click, is never sent", async () => {
  const { result } = await place({ ...DETAILS, phone: "" });
  assert.match(result.reason, /Nothing was sent: .* needs the visitor's phone/);
  assert.match((await ShopActions.order(ORDER)).reason, /has not approved/);
  assert.ok(!calls.some((c) => c.path === "/order" && c.method === "POST"));
});

test("orders outlive a reload, without personal details, and can still be asked about", async () => {
  const { result } = await place();
  assert.doesNotMatch(window.localStorage.all(), PRIVATE);
  // A reload forgets every shop. The order's own shop is asked for its status, and nothing else.
  Shops.bound.clear();
  calls.length = 0;
  const { orders } = await ShopActions.status({});
  assert.deepEqual(orders.map((o) => [o.order_id, o.status, o.total]), [[result.order_id, "received", 550]]);
  assert.deepEqual(calls.map((c) => c.path), [`/order-status?order_id=${result.order_id}`]);
});

test("an order that may have been placed is remembered as that", async () => {
  trouble = ({ method, path }) => { if (path.startsWith("/order") && method !== "OPTIONS") throw new TypeError("fetch failed"); };
  await assert.rejects(place(), /may or may not have the order/);
  const { orders, may_have_been_placed } = await ShopActions.status({});
  assert.deepEqual([orders.length, may_have_been_placed.map((o) => o.total)], [0, [550]]);
  assert.ok(may_have_been_placed[0].request_id);
});

test("the list keeps two days, ignores what isn't an order, and works without storage", () => {
  const order = { shop: "A", origin: SHOP, request_id: "r", order_id: "FFK-1", lines: [], total: 1 };
  let time = 10 * DAY;
  const place = storage();
  const book = () => new OrderBook(() => place, () => time);
  book().add(order);
  time += 2 * DAY - 1;
  assert.equal(book().read().length, 1);
  time += 1;
  assert.equal(book().read().length, 0);
  for (const junk of ["{", "null", "7", '{"a":1}', '[null,1,{}]', JSON.stringify([{ ...order, at: time, order_id: "<b>" }, { ...order, at: time, lines: [null] }, { ...order, at: time, total: "1" }])]) {
    place.setItem("openskill-orders-v1", junk);
    assert.deepEqual(book().read(), [], junk);
  }
  for (let i = 0; i < 25; i++) book().add({ ...order, order_id: `FFK-${i}` });
  assert.deepEqual([book().read().length, book().read().at(-1).order_id], [20, "FFK-24"]);
  book().clear();
  assert.deepEqual(book().read(), []);
  const none = new OrderBook(() => { throw new Error("blocked"); });
  none.add(order);
  assert.equal(none.read().length, 1);
});

test("a shop that is busy or down for a moment is used again as soon as it answers", async () => {
  for (const [name, answer] of [["too busy", () => new Response("{}", { status: 429 })], ["an error", () => new Response("{}", { status: 503 })], ["no answer", () => { throw new TypeError("fetch failed"); }]]) {
    for (const path of ["/.well-known/openskill-shop.json", "/catalog.json"]) {
      Shops.bound.clear();
      trouble = (call) => (call.path === path ? answer() : null);
      await assert.rejects(Shops.bind(SHOP), /can't be used right now.*tried again later/, `${name}, ${path}`);
      trouble = () => null;
      assert.equal((await Shops.bind(SHOP)).verdict, "ALLOW", `${name}, ${path}`);
    }
  }
  // One lost question about ordering must not close the shop's order counter for the whole visit.
  Shops.bound.clear();
  let lost = 0;
  trouble = ({ method, path }) => { if (method === "OPTIONS" && path === "/order" && !lost++) throw new TypeError("fetch failed"); };
  assert.equal((await Shops.bind(SHOP)).endpoints.order, "direct");
});

test("a shop without a contract stays out for the visit", async () => {
  trouble = ({ path }) => (path === "/.well-known/openskill-shop.json" ? new Response("{}", { status: 404 }) : null);
  await assert.rejects(Shops.bind(SHOP), /no readable contract/);
  trouble = () => null;
  await assert.rejects(Shops.bind(SHOP), /no readable contract/);
});

test("the earliest delivery is told wherever a price is", async () => {
  const late = "24 hours after ordering";
  assert.match((await ShopActions.search({ shop: SHOP })).delivery_rule, /free from ₹1000\. It comes 24 hours after ordering at the earliest\.$/);
  assert.equal((await ShopActions.quoteAction().execute(ORDER)).earliest_delivery, late);
  const { offers } = await ShopActions.compare({ items: [{ id: "shimla apples", quantity: 2, unit: "kg" }], pincode: "682001" });
  assert.deepEqual(offers.map((o) => o.earliest_delivery), [late]);
});

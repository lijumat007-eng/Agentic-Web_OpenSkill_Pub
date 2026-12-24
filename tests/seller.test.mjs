// The shop's pages for people: the front page agrees with what agents read, and the order
// desk is closed to other websites and absent from the hosted shop.
import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import { startShop } from "../shops/fresh-fruits/serve-local.mjs";
import { shopServer } from "../shops/fresh-fruits/server.mjs";
import { readFile } from "node:fs/promises";
import { storefront } from "../shops/fresh-fruits/storefront.js";

const PORT = 18090;
const SHOP = `http://localhost:${PORT}`;
const AGENT = "http://agent.localhost:8080";
const servers = startShop({ port: PORT, callers: AGENT });
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));
await Promise.all(servers.map((s) => s.listening || new Promise((ok) => s.once("listening", ok))));

const post = (path, body, origin) => fetch(SHOP + path, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const place = async (more = {}) => (await post("/order", { request_id: crypto.randomUUID(), items: [{ id: "apple-shimla", quantity: 2 }], customer_name: "Sam", phone: "9000000000", address: "12 Demo Lane, Kochi", pincode: "682001", expected_total: 480, ...more }, AGENT)).json();
const desk = async () => (await (await fetch(`${SHOP}/seller/orders.json`)).json()).orders;

test("the front page shows every item and price agents get", async () => {
  const html = await (await fetch(SHOP)).text();
  const { items } = await (await fetch(`${SHOP}/catalog.json`)).json();
  for (const item of items) {
    assert.ok(html.includes(`<h3>${item.name}</h3>`), item.name);
    assert.ok(html.includes(`₹${item.price} <small>per ${item.unit}</small>`), item.name);
  }
  assert.match(html, /Try Totapuri mangoes instead/);
  const nasty = storefront({ name: "<img src=x>", delivery: { areas: [], fee: 0, free_over: 0, min_order: 0, lead_time_hours: 1 } }, [{ id: "x", name: "<img src=x onerror=alert(1)>", unit: "kg", price: 1, stock: 5, available: true }]);
  assert.doesNotMatch(nasty, /<img/);
});

test("every shop's page shows its contract in plain words, and links to the real files", async () => {
  const html = await (await fetch(SHOP)).text();
  assert.match(html, /<nav[^>]*>.*<a href="#contract">Our shop contract<\/a>/);
  for (const [, path] of html.matchAll(/href="(\/(?:\.well-known\/[a-z-]+|openapi)\.json)"/g)) assert.equal((await fetch(SHOP + path)).status, 200, path);
  // What the page says is needed is what the contract says is received.
  const doc = await (await fetch(`${SHOP}/.well-known/openskill-shop.json`)).json();
  assert.deepEqual(doc.capabilities.order.data_received, ["items", "customer_name", "phone", "address", "pincode"]);
  assert.match(html, /The fruit you want, your name, phone number, address and pincode\. Nothing else/);
  // Only a shop with its own agent mentions one.
  assert.doesNotMatch(html, /Our own adviser/);
  const harbour = JSON.parse(await readFile(new URL("../shops/harbour-fruits/shop.json", import.meta.url), "utf8"));
  assert.match(storefront(harbour, []), /Our own adviser/);
});

test("a shop's page leads to the buyer site its contract allows, and says when fruit can come", async () => {
  const html = await (await fetch(SHOP)).text();
  assert.ok(html.includes(`<a href="${AGENT}/">Order through OpenSkill</a>`));
  assert.match(html, /<dt>Earliest delivery<\/dt><dd>24 hours after ordering<\/dd>/);
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,/);
  // The contract sends buyers with a question here, so there must be an answer to find.
  const doc = await (await fetch(`${SHOP}/.well-known/openskill-shop.json`)).json();
  assert.match(await (await fetch(SHOP + doc.shop.contact_url)).text(), /<section id="contact"/);
  const shop = { name: "X", delivery: { areas: [], fee: 0, min_order: 0, lead_time_hours: 0 } };
  for (const callers of [[], ["*"], ["javascript:alert(1)"]]) assert.doesNotMatch(storefront(shop, [], { callers }), /through OpenSkill|javascript:|Earliest delivery/);
});

test("the shop refuses details nobody could deliver to", async () => {
  const before = (await desk()).length;
  for (const bad of [{ phone: "abcdefghij" }, { phone: "12345     6" }, { phone: "----------" }, { customer_name: " " }, { customer_name: "123" }, { address: "     " }]) {
    const { ok, code } = await place(bad);
    assert.deepEqual([ok, code], [false, "invalid_input"], JSON.stringify(bad));
  }
  assert.equal((await desk()).length, before);
  for (const good of [{ phone: "+91 98765 43210" }, { phone: "(0484) 2345678" }, { customer_name: "ആശ" }]) assert.equal((await place(good)).ok, true, JSON.stringify(good));
});

test("the seller sees a new order with its delivery details, once", async () => {
  const request_id = crypto.randomUUID();
  const placed = await place({ request_id });
  await place({ request_id });
  const mine = (await desk()).filter((o) => o.order_id === placed.order_id);
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].contact, { customer_name: "Sam", phone: "9000000000", address: "12 Demo Lane, Kochi", pincode: "682001" });
  // The buyer's own answer and the public status never carry them.
  assert.doesNotMatch(JSON.stringify(placed), /Demo Lane/);
});

test("the buyer's assistant sees each status the seller sets, and steps can't be skipped", async () => {
  const { order_id } = await place();
  const status = async () => (await (await fetch(`${SHOP}/order-status?order_id=${order_id}`)).json()).status;
  assert.equal((await post("/seller/status", { order_id, status: "delivered" }, SHOP)).status, 409);
  for (const next of ["confirmed", "out_for_delivery", "delivered"]) {
    assert.equal((await post("/seller/status", { order_id, status: next }, SHOP)).status, 200);
    assert.equal(await status(), next);
  }
  assert.equal((await post("/seller/status", { order_id, status: "rejected" }, SHOP)).status, 409);
  assert.equal((await post("/seller/status", "nonsense", SHOP)).status, 409);
});

test("other websites can't read the desk or move an order", async () => {
  const { order_id } = await place();
  assert.equal((await post("/seller/status", { order_id, status: "confirmed" }, AGENT)).status, 403);
  const read = await fetch(`${SHOP}/seller/orders.json`, { headers: { Origin: AGENT } });
  assert.equal(read.headers.get("access-control-allow-origin"), null);
  const renamed = await new Promise((ok) => http.get({ host: "127.0.0.1", port: PORT, path: "/seller/orders.json", headers: { Host: `evil.example:${PORT}` } }, (res) => { res.resume(); ok(res.statusCode); }));
  assert.equal(renamed, 403);
});

test("the hosted shop has the front page but no order desk", async () => {
  const hosted = shopServer({ origin: "https://shop.example", callers: AGENT, db: null });
  await new Promise((ok) => hosted.listen(0, "127.0.0.1", ok));
  const address = `http://127.0.0.1:${hosted.address().port}`;
  try {
    const html = await (await fetch(address)).text();
    assert.match(html, /Shimla apples/);
    assert.doesNotMatch(html, /seller/);
    for (const path of ["/seller", "/seller/orders.json", "/seller/desk.js"]) assert.equal((await fetch(address + path)).status, 404);
  } finally {
    hosted.closeAllConnections(); hosted.close();
  }
});

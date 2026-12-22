// Comparing shops: which of a shop's items match what was asked, and what the basket costs.
// Offline. Run: node --test tests/
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { build } from "../scripts/build.mjs";
import freshFruits from "../shops/fresh-fruits/worker.js";
import harbourFruits from "../shops/harbour-fruits/worker.js";
import { cleanCatalog, matches, pickItems, priceBasket } from "../site/lifecycle/rules.js";
import { checkContract } from "../site/lifecycle/validate.js";

const PAGE = "https://agent.example";
const read = async (shop, path) => (await shop.fetch(new Request(`https://shop.example${path}`), { CALLERS: PAGE })).json();
const load = async (shop) => ({ contract: await read(shop, "/.well-known/openskill-shop.json"), catalog: cleanCatalog(await read(shop, "/catalog.json")) });
const fresh = await load(freshFruits);
const harbour = await load(harbourFruits);
const total = ({ contract, catalog }, basket) => {
  const picked = pickItems(basket, catalog);
  return picked.ok ? priceBasket(picked.items, catalog, contract.delivery).total : picked.reason;
};
const basket = (kg) => [{ id: "apples", quantity: kg, unit: "kg" }, { id: "nendran bananas", quantity: 1, unit: "dozen" }];

test("the second shop passes every trust rule, and its own quote agrees with the page", async () => {
  assert.equal(checkContract(harbour.contract, "https://shop.example", PAGE).verdict, "ALLOW");
  assert.equal(harbour.contract.shop.name, "Harbour Fruits Kochi");
  const { items } = pickItems(basket(4), harbour.catalog);
  const quote = await (await harbourFruits.fetch(new Request("https://shop.example/quote", { method: "POST", body: JSON.stringify({ items, pincode: "682001" }) }))).json();
  assert.equal(quote.total, total(harbour, basket(4)));
});

test("the lowest price per kilo isn't always the lowest total", () => {
  assert.deepEqual([total(fresh, basket(2)), total(harbour, basket(2))], [550, 565]);
  assert.deepEqual([total(fresh, basket(4)), total(harbour, basket(4))], [990, 965]);
});

test("items match by whole words, in any usual form", () => {
  const item = (name, category) => ({ id: name.toLowerCase().replaceAll(" ", "-"), name, category });
  for (const [name, wanted] of [["Shimla apples", "apple"], ["Shimla apples", "Apples"], ["Shimla apples", "shimla apple"], ["Alphonso mangoes", "mango"], ["Alphonso mangoes", "mangoes"], ["Red cherries", "cherry"], ["White peaches", "peach"], ["Papaya", "papayas"], ["നേന്ത്രപ്പഴം", "നേന്ത്രപ്പഴം"]]) assert.ok(matches(item(name), wanted), `${wanted} → ${name}`);
  for (const [name, wanted] of [["Pineapple", "apple"], ["Grapefruit", "grapes"], ["Shimla apples", "kashmir apples"], ["Shimla apples", ""], ["Shimla apples", "!!"], ["Custard apples", "custard"]]) assert.equal(matches(item(name), wanted), name === "Custard apples", `${wanted} → ${name}`);
});

test("picks the cheapest kind that can be ordered, in the shop's own unit", () => {
  const pick = (shop, id, quantity, unit) => { const p = pickItems([{ id, quantity, unit }], shop.catalog); return p.ok ? p.items[0] : p.reason; };
  assert.deepEqual(pick(harbour, "apple", 2, "kg"), { id: "shimla-apples", quantity: 2 });
  assert.deepEqual(pick(harbour, "kinnaur-apples", 2, "kg"), { id: "kinnaur-apples", quantity: 2 });
  assert.deepEqual(pick(harbour, "banana", 24, "piece"), { id: "nendran", quantity: 2 });
  assert.deepEqual(pick(harbour, "banana", 500, "g"), { id: "robusta", quantity: 0.5 });
  assert.deepEqual(pick(fresh, "mango", 1, "kg"), { id: "mango-totapuri", quantity: 1 }, "Alphonso is out of season");
});

test("says why a shop can't supply something, and never turns kilos into dozens", () => {
  const why = (shop, id, quantity, unit) => pickItems([{ id, quantity, unit }], shop.catalog).reason;
  assert.match(why(fresh, "banana", 1, "kg"), /by the dozen, so it can't be compared by the kg/);
  assert.match(why(harbour, "papaya", 1, "piece"), /no "papaya"/);
  assert.match(why(harbour, "banana", 3, "piece"), /steps of 1 dozen/);
  assert.match(why(fresh, "alphonso mango", 1, "kg"), /out of season/);
  assert.match(why(fresh, "apples", 200, "kg"), /at most 10 kg/);
  for (const unit of [undefined, "constructor", "box"]) assert.equal(pickItems([{ id: "apple", quantity: 1, unit }], fresh.catalog).ok, false, String(unit));
});

test("two shops sharing a database never see each other's orders", async () => {
  const records = new Map();
  const DB = { get: async (k) => records.get(k) || null, create: async (k, v) => !records.has(k) && Boolean(records.set(k, v)), drop: async (k) => void records.delete(k) };
  const send = async (shop, path, init) => (await shop.fetch(new Request(`https://shop.example${path}`, init), { CALLERS: PAGE, DB })).json();
  const request_id = crypto.randomUUID();
  const body = (items, expected_total) => ({ method: "POST", headers: { Origin: PAGE, "Content-Type": "application/json" }, body: JSON.stringify({ request_id, items, expected_total, customer_name: "Sam", phone: "9000000000", address: "1 Test Road", pincode: "682001" }) });
  const first = await send(freshFruits, "/order", body([{ id: "apple-shimla", quantity: 2 }], 480));
  assert.match(first.order_id, /^FFK-/, JSON.stringify(first));
  assert.equal((await send(harbourFruits, `/order-status?order_id=${first.order_id}`)).status, "unknown_request");
  assert.equal((await send(harbourFruits, `/order-status?request_id=${request_id}`)).status, "unknown_request");
  // The same request number at the other shop is a new order there, not a repeat.
  const second = await send(harbourFruits, "/order", body([{ id: "shimla-apples", quantity: 2 }], 490));
  assert.match(second.order_id, /^HFK-/, JSON.stringify(second));
  assert.equal((await send(freshFruits, `/order-status?order_id=${first.order_id}`)).total, 480);
});

test("the build makes the other shops from their own two data files", async () => {
  const out = await mkdtemp(join(tmpdir(), "openskill-"));
  try {
    await build({ shop: "https://fresh.example", harbour: "https://harbour.example", nila: "https://nila.example", out });
    const { default: built } = await import(pathToFileURL(join(out, "harbour", "worker.js")).href);
    assert.deepEqual((await read(built, "/.well-known/openskill-shop.json")).shop.name, "Harbour Fruits Kochi");
    const { default: nila } = await import(pathToFileURL(join(out, "nila", "worker.js")).href);
    assert.equal((await read(nila, "/.well-known/openskill-shop.json")).shop.name, "Nila Fruits");
    // Nila is offered as an example, but is not a listed shop and stays blocked until added.
    const directory = JSON.parse(await readFile(join(out, "site", "public", "directory.json"), "utf8"));
    assert.deepEqual([directory.shops.map((s) => s.origin), directory.try_shop], [["https://fresh.example", "https://harbour.example"], "https://nila.example"]);
    assert.doesNotMatch(await readFile(join(out, "site", "public", "index.html"), "utf8"), /nila/);
    assert.equal((await read(nila, "/.well-known/poppy.json")).organization.name, "Nila Fruits");
    assert.deepEqual((await readdir(join(out, "harbour"))).sort(), (await readdir(join(out, "shop"))).sort());
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

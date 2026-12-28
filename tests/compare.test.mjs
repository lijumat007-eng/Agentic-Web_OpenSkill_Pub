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
import { cleanCatalog, matches, moreForLess, pickItems, priceBasket } from "../site/lifecycle/rules.js";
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

const more = ({ contract, catalog }, items, delivery = contract.delivery) => moreForLess(items, catalog, delivery, "682001");

test("more for less: half a kilo more brings the bulk price and free delivery", () => {
  assert.deepEqual(more(fresh, [{ id: "apple-shimla", quantity: 4.5 }]), { id: "apple-shimla", items: [{ id: "apple-shimla", quantity: 5 }], total: 1000 });
  assert.equal(priceBasket([{ id: "apple-shimla", quantity: 4.5 }], fresh.catalog, fresh.contract.delivery).total, 1030);
  assert.equal(more(harbour, [{ id: "nendran", quantity: 19 }]).total, 1500);
  // Free delivery that costs more than it saves is not a tip, and neither is an amount the shop won't sell.
  assert.equal(more(fresh, [{ id: "apple-shimla", quantity: 2 }, { id: "banana-nendran", quantity: 1 }]), null);
  assert.equal(more(fresh, [{ id: "apple-shimla", quantity: 4.5 }], { ...fresh.contract.delivery, max_order: 995 }), null);
  assert.equal(more(fresh, [{ id: "apple-shimla", quantity: 11 }]), null);
  assert.equal(more(fresh, [{ id: "alphonso", quantity: 1 }]), null);
  // Without any delivery rules, 5 kg at the bulk price is ₹1,000 against ₹990: no tip.
  assert.equal(moreForLess([{ id: "apple-shimla", quantity: 4.5 }], fresh.catalog), null);
});

test("more for less needs a lower total, and counts a bulk price together with free delivery", () => {
  const shop = (item, delivery) => ({ contract: { delivery }, catalog: { items: [{ id: "a", name: "A", unit: "kg", step: 1, available: true, ...item }] } });
  // 9 kg + ₹10 delivery and 10 kg delivered free both cost ₹100: more fruit, but no saving.
  assert.equal(more(shop({ price: 10 }, { fee: 10, free_over: 100 }), [{ id: "a", quantity: 9 }]), null);
  // The bulk price starts at 5 kg and is free from 12 kg (₹96), which the usual price would put at 10.
  assert.deepEqual(more(shop({ price: 10, tiers: [{ min_quantity: 5, price: 8 }] }, { fee: 30, free_over: 96 }), [{ id: "a", quantity: 10 }]), { id: "a", items: [{ id: "a", quantity: 12 }], total: 96 });
});

test("more for less finds exactly what trying every larger amount finds", () => {
  let found = 0;
  let tried = 0;
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const madeUp = Array.from({ length: 30 }, () => ({
    contract: { delivery: { fee: 10 * random(12), free_over: 100 + 50 * random(20) } },
    catalog: { items: ["a", "b", "c"].map((id) => { const price = 20 + 5 * random(40); const first = 2 + random(6); return { id, name: id, unit: "kg", step: [0.5, 1][random(2)], price, available: true, tiers: [{ min_quantity: first, price: price - random(10) }, { min_quantity: first + 1 + random(6), price: price - 10 - random(10) }] }; }) },
  }));
  for (const { contract: { delivery }, catalog } of [fresh, harbour, ...madeUp]) {
    const goods = catalog.items.filter((i) => i.available);
    for (let n = 0; n < (madeUp[0].catalog.items.length === goods.length ? 40 : 600); n++) {
      const items = [...new Set([random(goods.length), random(goods.length), random(goods.length)])].slice(0, 1 + random(3)).map((k) => ({ id: goods[k].id, quantity: goods[k].step * (1 + random(24)) }));
      const now = priceBasket(items, catalog, delivery, "682001");
      if (!now.ok) { assert.equal(moreForLess(items, catalog, delivery, "682001"), null); continue; }
      tried++;
      let best = now.total;
      for (const { id, quantity } of items) {
        const { step } = goods.find((g) => g.id === id);
        for (let k = 1; k <= 120; k++) {
          const larger = priceBasket(items.map((i) => (i.id === id ? { id, quantity: quantity + k * step } : i)), catalog, delivery, "682001");
          if (larger.ok) best = Math.min(best, larger.total);
        }
      }
      const tip = moreForLess(items, catalog, delivery, "682001");
      assert.equal(tip ? tip.total : now.total, best, JSON.stringify(items));
      if (tip) { found++; assert.ok(tip.total < now.total && tip.items.length === items.length); }
    }
  }
  assert.ok(tried > 1500 && found > 100, `${tried} baskets, ${found} tips`);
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

test("the build makes the other shops from their own data files", async () => {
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
    // What Harbour's agent decides with goes to Harbour's own server, and nowhere else.
    const secret = JSON.stringify(JSON.parse(await readFile(join(out, "harbour", "private.json"), "utf8")).items);
    assert.match(secret, /lowest/);
    const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((f) => f.isFile() && !join(f.parentPath, "x").startsWith(join(out, "harbour")));
    assert.ok(files.length > 50);
    for (const f of files) if (/json$/.test(f.name)) assert.doesNotMatch(await readFile(join(f.parentPath, f.name), "utf8"), /"lowest"/, f.name);
    assert.ok(!files.some((f) => f.name === "private.json" && f.parentPath.includes("public")));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

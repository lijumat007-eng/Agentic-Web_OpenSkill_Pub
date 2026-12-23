// The basket behind the page without AI: the list of fruit, and a basket carried in a link.
// Offline. Run: node --test tests/
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fruitList, readBasket, writeBasket } from "../site/basket.js";
import { cleanCatalog } from "../site/lifecycle/rules.js";

const catalog = async (shop) => cleanCatalog(JSON.parse(await readFile(new URL(`../shops/${shop}/catalog.json`, import.meta.url), "utf8")));

test("one list for all shops, with the smallest step and the price range", async () => {
  const list = fruitList([await catalog("fresh-fruits"), await catalog("harbour-fruits")]);
  const named = (name) => list.find((f) => f.name === name);
  assert.deepEqual(named("Shimla apples"), { name: "Shimla apples", unit: "kg", step: 0.5, low: 200, high: 220, shops: 2 });
  assert.equal(named("Papaya").shops, 1);
  assert.equal(named("Alphonso mangoes"), undefined, "out of season");
  assert.equal(new Set(list.map((f) => `${f.name}|${f.unit}`)).size, list.length);
  // The same name by another unit is another choice, never added together.
  const items = (unit) => ({ items: [{ name: "Bananas", unit, price: 50, available: true, stock: 5 }] });
  assert.equal(fruitList([items("kg"), items("dozen")]).length, 2);
});

test("a basket survives the trip through a link", () => {
  const items = [{ name: "Shimla apples", quantity: 2.5, unit: "kg" }, { name: "A&B = 50% #1 നേന്ത്ര", quantity: 1, unit: "dozen" }];
  assert.deepEqual(readBasket(`#${writeBasket(items, "682001")}`), { items, pincode: "682001" });
  assert.deepEqual(readBasket(""), { items: [], pincode: "" });
});

test("whatever doesn't fit in a link's basket is left out", () => {
  for (const item of ["-1 kg apples", "0 kg apples", "1e9 kg apples", "2 box apples", "2 constructor apples", "2 kg", "apples", `2 kg ${"x".repeat(81)}`]) {
    assert.deepEqual(readBasket(`#${new URLSearchParams({ item })}`).items, [], item);
  }
  assert.equal(readBasket("#pincode=68200x").pincode, "");
  assert.equal(readBasket(`#${"item=1+kg+a&".repeat(100)}`).items.length, 20);
  assert.deepEqual(readBasket("#%E0%A4%A&item=1+kg+apples").items, [{ name: "apples", quantity: 1, unit: "kg" }]);
});

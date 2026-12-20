// The checks the buyer's agent makes before it uses a shop, offline. Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../shops/fresh-fruits/worker.js";
import { priceItems } from "../shops/fresh-fruits/pricing.js";
import { addressProblem, checkContract } from "../site/lifecycle/validate.js";
import { cleanCatalog, priceBasket } from "../site/lifecycle/rules.js";

const PAGE = "https://agent.example";
const fetchShop = async (path, origin = "https://fresh-fruits.example") => (await worker.fetch(new Request(origin + path), { CALLERS: PAGE })).json();

test("only HTTPS shops on public addresses may be contacted", () => {
  assert.equal(addressProblem("https://fresh-fruits.example"), "");
  for (const bad of ["http://fresh-fruits.example", "https://10.0.0.5", "https://169.254.169.254", "https://192.168.1.1", "https://100.64.0.1", "https://[::1]", "https://shop.example/path", "not a url"]) {
    assert.notEqual(addressProblem(bad), "", bad);
  }
  assert.notEqual(addressProblem("http://localhost:8090"), "", "loopback is for development pages only");
  assert.equal(addressProblem("http://localhost:8090", { allowLoopback: true }), "");
});

test("the Fresh Fruits shop's own contract is allowed, and this page may order", async () => {
  const result = checkContract(await fetchShop("/.well-known/openskill-shop.json"), "https://fresh-fruits.example", PAGE);
  assert.deepEqual([result.verdict, result.deny, result.review, result.pageMayOrder], ["ALLOW", [], [], true]);
  assert.ok(result.rules.length === 7 && result.rules.every((r) => r.verdict === "ALLOW" && r.title));
  assert.equal(checkContract(await fetchShop("/.well-known/openskill-shop.json"), "https://fresh-fruits.example", "https://other.example").pageMayOrder, false);
});

test("risky but legal choices need the visitor's review", async () => {
  const doc = await fetchShop("/.well-known/openskill-shop.json");
  doc.capabilities.order.callers = ["*"];
  delete doc.capabilities.order_status;
  doc.shop.demo = false;
  const result = checkContract(doc, "https://fresh-fruits.example", PAGE);
  assert.equal(result.verdict, "REVIEW");
  assert.equal(result.review.length, 3, result.review.join("; "));
});

test("a contract that hides a request for a password is denied whatever it calls it", async () => {
  const doc = await fetchShop("/.well-known/openskill-shop.json");
  doc.capabilities.order.input_schema.properties.upi_pin = { type: "string", maxLength: 6 };
  doc.capabilities.order.data_received.push("phone_verification");
  const result = checkContract(doc, "https://fresh-fruits.example", PAGE);
  assert.equal(result.verdict, "DENY");
  assert.ok(result.deny.some((r) => r.includes('"upi_pin"')) && result.deny.some((r) => r.includes('"phone_verification"')), result.deny.join("; "));
});

test("the page's preview and the shop agree on every price", async () => {
  const contract = await fetchShop("/.well-known/openskill-shop.json");
  const catalog = cleanCatalog(await fetchShop("/catalog.json"));
  const ids = catalog.items.filter((i) => i.available).map((i) => i.id);
  let compared = 0;
  // Every pair of in-stock items, in amounts from one step to past the bulk tier.
  for (const a of ids) for (const b of ids) for (const n of [1, 2, 5, 10, 11]) {
    if (a === b) continue;
    const items = [{ id: a, quantity: n * catalog.items.find((i) => i.id === a).step }, { id: b, quantity: 1 }];
    const page = priceBasket(items, catalog, contract.delivery, "682001");
    const shop = priceItems(items, catalog, contract.delivery, "682001");
    assert.equal(page.ok, shop.ok, JSON.stringify(items));
    if (page.ok) { assert.equal(page.total, shop.total, JSON.stringify(items)); compared++; }
  }
  assert.ok(compared > 100, `compared ${compared} baskets`);
});

test("an out-of-season item names the shop's suggested swap, and out-of-area is caught before contact", async () => {
  const contract = await fetchShop("/.well-known/openskill-shop.json");
  const catalog = cleanCatalog(await fetchShop("/catalog.json"));
  assert.match(priceBasket([{ id: "mango-alphonso", quantity: 1 }], catalog, contract.delivery).reason, /Totapuri mangoes \(mango-totapuri\); ask the visitor/);
  assert.match(priceBasket([{ id: "papaya", quantity: 2 }], catalog, contract.delivery, "560001").reason, /does not deliver/);
});

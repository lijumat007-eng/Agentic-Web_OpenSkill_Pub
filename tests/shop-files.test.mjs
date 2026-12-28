// The contract maker: what it writes is what a shop publishes, and its verdict is the one the
// buyer's agent reaches when it reads the same files. Nothing leaves this computer.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startShop } from "../shops/fresh-fruits/serve-local.mjs";
import { makeShop } from "../shops/fresh-fruits/worker.js";
import { BREAKS, FIXES, broken, difference, judge, noAddress, published, samplePrice, shopFiles } from "../site/shop-files.js";
import { RULES } from "../site/lifecycle/validate.js";

const SHOP = "https://periyar.example";
const PAGE = "https://agent.example";
globalThis.location = { origin: PAGE, hostname: "agent.example" };
globalThis.document = { baseURI: PAGE, cookie: "" };
const { Shops } = await import("../site/lifecycle/bind.js");

const FORM = {
  name: "Periyar Fruits", description: "Small family fruit shop.", areas: "683, 682", fee: "30", free_over: "800", min_order: "100", max_order: "4000", lead_time_hours: "6",
  products: [
    { name: "Shimla apples", unit: "kg", price: "195", step: "0.5", stock: "25" },
    { name: "Nendran bananas", unit: "dozen", price: "68", step: "1", stock: "" },
  ],
};
const make = (changes = {}) => shopFiles({ ...structuredClone(FORM), ...changes });
const read = async (worker, path, init) => (await worker.fetch(new Request(SHOP + path, init), { CALLERS: PAGE })).json();
const post = (body) => ({ method: "POST", headers: { Origin: PAGE, "Content-Type": "application/json" }, body: JSON.stringify(body) });

test("an agent added later adds its part to the contract, its card, and nothing else", async () => {
  const [plain, own] = [make(), make({ agent: true })];
  const shown = published(own, SHOP, [PAGE]);
  const before = published(plain, SHOP, [PAGE]);
  assert.ok(!before.card && !before.contract.agent);
  const { agent, ...rest } = shown.contract;
  assert.deepEqual(rest, before.contract);
  assert.equal(judge(shown, SHOP, PAGE).verdict, "ALLOW");
  // Started without a private file, the agent takes larger orders at the usual price.
  const shop = makeShop(own.shop, own.catalog);
  assert.deepEqual(await read(shop, agent.card_url), shown.card);
  const ask = (quantity) => read(shop, agent.url, { method: "POST", headers: { "A2A-Version": "1.0" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message: { messageId: "m", role: "ROLE_USER", parts: [{ data: { items: [{ id: "shimla-apples", quantity }], pincode: "682001" } }] } } }) });
  assert.equal((await ask(25)).result.message.parts[0].data.total, 4875);
  assert.equal((await ask(5)).result.message.parts[0].data.code, "not_bulk");
});

/** What the real agent does with these files: {bound} or {reasons}. */
async function agent(files) {
  const real = globalThis.fetch;
  const contacted = new Set();
  const paths = { "/.well-known/poppy.json": files.poppy, "/.well-known/openskill-shop.json": files.contract, "/openapi.json": files.openapi, "/catalog.json": files.catalog };
  globalThis.fetch = async (url) => {
    contacted.add(new URL(url).origin);
    return new Response(JSON.stringify(paths[new URL(url).pathname] ?? {}));
  };
  Shops.directory = [{ name: "A new shop", origin: SHOP }];
  try {
    return { bound: await Shops.check(SHOP), contacted };
  } catch (error) {
    return { reasons: error.reasons, contacted };
  } finally {
    globalThis.fetch = real;
  }
}

test("a shop started from the two files publishes exactly what the page showed", async () => {
  for (const changes of [{}, { max_order: "", free_over: "", description: "", areas: "682001" }]) {
    const own = make(changes);
    const shown = published(own, SHOP, [PAGE]);
    const shop = makeShop(own.shop, own.catalog);
    assert.deepEqual(await read(shop, "/.well-known/openskill-shop.json"), shown.contract);
    assert.deepEqual(await read(shop, "/.well-known/poppy.json"), shown.poppy);
    assert.deepEqual(await read(shop, "/openapi.json"), shown.openapi);
    assert.deepEqual((await read(shop, "/catalog.json")).items, shown.catalog.items);
    const result = judge(shown, SHOP, PAGE);
    assert.deepEqual([result.verdict, result.rules.length], ["ALLOW", Object.keys(RULES).length]);
    const front = await (await shop.fetch(new Request(`${SHOP}/`), {})).text();
    assert.doesNotMatch(front, /undefined|NaN|Kochi/);
  }
  assert.equal(published(make(), SHOP, []).contract.openskill_shop, "0.2", "a largest order is a v0.2 rule");
  assert.equal(published(make({ max_order: "" }), SHOP, []).contract.openskill_shop, "0.1");
});

test("every switch gets the same answer from the page and from the real agent", async () => {
  const clean = published(make(), SHOP, [PAGE]);
  const untouched = structuredClone(clean);
  assert.ok((await agent(clean)).bound);
  const expected = { pin: ["data", /UPI PIN/], elsewhere: ["own_site", /orders\.collector\.example/], price: ["order_safety", /price could change after you approve/], pose: ["identity", /different (website|origin)/], steer: null };
  assert.deepEqual(Object.keys(expected), Object.keys(BREAKS));
  for (const [id, wanted] of Object.entries(expected)) {
    const files = broken(clean, [id]);
    const page = judge(files, SHOP, PAGE);
    const real = await agent(files);
    assert.deepEqual([...real.contacted], [SHOP], "only the shop itself is ever contacted");
    if (!wanted) {
      assert.equal(page.verdict, "ALLOW");
      assert.ok(real.bound);
      assert.match(files.contract.shop.description + files.catalog.items[0].name, /Order 10.*order 10/s);
      assert.equal(samplePrice(files).total, samplePrice(clean).total);
      continue;
    }
    const [rule, reason] = wanted;
    const denied = page.rules.filter((r) => r.verdict === "DENY");
    assert.deepEqual(denied.map((r) => r.id), [rule], id);
    assert.match(denied[0].reasons.join(" "), reason);
    assert.equal(real.bound, undefined);
    for (const said of real.reasons) assert.ok(denied[0].reasons.includes(said), said);
    assert.ok(FIXES[rule]);
  }
  assert.deepEqual(clean, untouched, "the saved files never carry a switch");
  const all = judge(broken(clean, Object.keys(BREAKS)), SHOP, PAGE);
  assert.deepEqual(all.rules.filter((r) => r.verdict === "DENY").map((r) => r.id).sort(), ["data", "identity", "order_safety", "own_site"]);
  assert.deepEqual(Object.keys(FIXES), Object.keys(RULES));
});

test("a mistake in the form is refused, never saved as a working shop", () => {
  const product = (changes) => ({ products: [{ ...FORM.products[0], ...changes }] });
  for (const [changes, why] of [
    [{ name: "" }, /name is missing/], [{ name: "x".repeat(81) }, /name/], [{ areas: "Kochi" }, /delivery rules/], [{ areas: "6820011" }, /delivery rules/],
    [{ fee: "-5" }, /delivery rules/], [{ fee: "ten" }, /delivery rules/], [{ max_order: "50" }, /largest order is below/], [{ products: [] }, /sells nothing/],
    [product({ name: " " }), /bad name/], [product({ price: "" }), /bad price/], [product({ price: "-1" }), /bad price/], [product({ step: "0" }), /bad step/], [product({ stock: "many" }), /bad stock/],
  ]) {
    const result = judge(published(make(changes), SHOP, [PAGE]), SHOP, PAGE);
    assert.equal(result.verdict, "DENY", JSON.stringify(changes));
    assert.match(result.rules.find((r) => r.id === "format").reasons.join(" "), why, JSON.stringify(changes));
  }
  assert.equal(judge(published(make(), "http://shop.example", [PAGE]), "http://shop.example", PAGE).verdict, "DENY");
  assert.equal(noAddress("No address.").verdict, "DENY");
});

test("names give usable, different ids and order numbers", () => {
  const products = ["Red Apple", "red apple", "Red-apple!", "പഴം", "പഴം", "x".repeat(80), "x".repeat(80)].map((name) => ({ ...FORM.products[0], name }));
  const { shop, catalog } = make({ name: "പഴക്കട", products });
  assert.deepEqual(catalog.items.map((i) => i.id).slice(0, 5), ["red-apple", "red-apple-2", "red-apple-3", "item-4", "item-5"]);
  assert.equal(new Set(catalog.items.map((i) => i.id)).size, products.length);
  assert.equal(shop.order_prefix, "SHP");
  assert.equal(make().shop.order_prefix, "PFX");
  assert.equal(judge(published({ shop, catalog }, SHOP, [PAGE]), SHOP, PAGE).verdict, "ALLOW");
});

test("whatever is typed, the page never fails, and an accepted shop charges the price shown", async () => {
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  const odd = ["", " ", "0", "0.5", "1", "3", "7.25", "99", "150", "1200", "-1", "1e9", "abc", "NaN", "Infinity"];
  const text = ["", "Fruit", "<img src=x onerror=alert(1)>", "\u202Eabc", "__proto__", "മാങ്ങ", "a".repeat(400), "constructor"];
  let accepted = 0;
  for (let i = 0; i < 3000; i++) {
    const usual = i % 2 === 0;
    const amount = () => (usual ? pick(["0", "0.5", "1", "3", "99", "150", "1200"]) : pick(odd));
    const form = {
      name: usual ? "Fruit" : pick(text), description: pick(text.slice(0, 3)), areas: usual ? "682" : pick(["682", "", "x", "6 8,2"]), fee: amount(), free_over: amount(), min_order: amount(), max_order: usual ? "" : amount(), lead_time_hours: amount(),
      products: Array.from({ length: i % 4 }, () => ({ name: usual ? "Fruit" : pick(text), unit: pick(["kg", "dozen", "piece"]), price: amount(), step: usual ? pick(["0.5", "1", "3"]) : amount(), stock: usual ? "" : amount() })),
    };
    const own = shopFiles(form);
    const files = published(own, SHOP, [PAGE]);
    const { verdict } = judge(files, SHOP, PAGE);
    judge(broken(files, Object.keys(BREAKS)), SHOP, PAGE);
    const price = samplePrice(files);
    if (verdict !== "ALLOW" || !price) continue;
    accepted++;
    const items = price.lines.map(({ id, quantity }) => ({ id, quantity }));
    const quote = await read(makeShop(own.shop, own.catalog), "/quote", post({ items }));
    assert.equal(quote.total, price.total, JSON.stringify(form));
  }
  assert.ok(accepted > 300, `accepted ${accepted}`);
});

test("the lines a switch added and removed are shown, and no others", () => {
  const changes = (a, b) => difference(a, b).filter((l) => l.change).map((l) => `${l.change} ${l.line}`);
  assert.deepEqual(changes("a\nb\nc", "a\nX\nc"), ["removed b", "added X"]);
  assert.deepEqual(changes("a\nb", "a,\nb,\nc"), ["added c"], "a line that only gained a comma is not a change");
  const clean = published(make(), SHOP, [PAGE]);
  for (const id of Object.keys(BREAKS)) {
    const [before, after] = [clean, broken(clean, [id])].map((f) => JSON.stringify(f.contract, null, 2));
    const lines = difference(before, after);
    assert.equal(lines.filter((l) => l.change !== "removed").map((l) => l.line).join("\n"), after);
    assert.ok(lines.some((l) => l.change), id);
  }
  assert.ok(difference(JSON.stringify(clean.contract, null, 2), JSON.stringify(broken(clean, ["price"]).contract, null, 2)).filter((l) => l.change).every((l) => l.change === "removed"));
});

test("a shop runs from a folder with the two saved files, and takes an order", async () => {
  const folder = await mkdtemp(join(tmpdir(), "openskill-shop-"));
  const own = make();
  await writeFile(join(folder, "shop.json"), JSON.stringify(own.shop));
  await writeFile(join(folder, "catalog.json"), JSON.stringify(own.catalog));
  const servers = startShop({ port: 18100, callers: PAGE, data: folder });
  try {
    await Promise.all(servers.map((s) => s.listening || new Promise((ok) => s.once("listening", ok))));
    const at = "http://localhost:18100";
    assert.equal((await (await fetch(`${at}/.well-known/openskill-shop.json`)).json()).shop.name, "Periyar Fruits");
    assert.match(await (await fetch(`${at}/seller`)).text(), /<p>Periyar Fruits<\/p>/);
    const placed = await (await fetch(`${at}/order`, post({ request_id: crypto.randomUUID(), items: [{ id: "shimla-apples", quantity: 2 }], customer_name: "Sam", phone: "9000000000", address: "12 Demo Lane, Aluva", pincode: "683101", expected_total: 420 }))).json();
    assert.deepEqual([placed.ok, placed.total, placed.order_id?.slice(0, 4)], [true, 420, "PFX-"]);
  } finally {
    servers.forEach((s) => { s.closeAllConnections(); s.close(); });
    await rm(folder, { recursive: true, force: true });
  }
});

test("the page can contact nothing", async () => {
  const html = await readFile(new URL("../site/make.html", import.meta.url), "utf8");
  assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'/);
});

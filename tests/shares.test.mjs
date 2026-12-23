// Buy Together's cost sharing, checked against the shops' own code. Offline, no randomness:
// the made-up groups come from a fixed seed. Run: node --test tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import freshFruits from "../shops/fresh-fruits/worker.js";
import harbourFruits from "../shops/harbour-fruits/worker.js";
import nilaFruits from "../shops/nila-fruits/worker.js";
import { cleanCatalog } from "../site/lifecycle/rules.js";
import { MAX_PEOPLE, approvalOf, divideQuote, mergeBaskets, mustApprove, planGroup } from "../site/shares.js";

const PIN = "682001";
const ask = async (shop, path, body) => (await shop.fetch(new Request(`https://shop.example${path}`, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}), {})).json();
const load = async (worker) => ({ worker, catalog: cleanCatalog(await ask(worker, "/catalog.json")), delivery: (await ask(worker, "/.well-known/openskill-shop.json")).delivery });
const fresh = await load(freshFruits);
const shops = [fresh, await load(harbourFruits), await load(nilaFruits)];

const person = (id, basket) => ({ id, items: Object.entries(basket).map(([item, quantity]) => ({ id: item, quantity })) });
const asha = person("asha", { "apple-shimla": 3 });
const ben = person("ben", { "banana-nendran": 2 });
const chitra = person("chitra", { "apple-shimla": 2, "banana-nendran": 1 });
const sum = (people) => people.reduce((n, p) => n + Math.round(p.share * 100), 0) / 100;
const rows = (plan) => plan.people.map((p) => [p.id, p.alone, p.share]);

test("the plan's example: three neighbours, mixed items, everyone saves", () => {
  const plan = planGroup([asha, ben, chitra], fresh, PIN);
  assert.equal(plan.total, 1210);
  assert.deepEqual(rows(plan), [["asha", 700, 600], ["ben", 180, 140], ["chitra", 550, 470]]);
  assert.deepEqual([plan.left_out, plan.next], [[], []]);
});

test("when someone drops out, only those whose share went up are asked again", () => {
  const before = planGroup([asha, ben, chitra], fresh, PIN);
  const approvals = Object.fromEntries([asha, ben, chitra].map((p, i) => [p.id, approvalOf(p, before.people[i].share)]));
  // Without Chitra the bulk price and the free delivery are both gone.
  const after = planGroup([asha, ben], fresh, PIN);
  assert.deepEqual(rows(after), [["asha", 700, 693], ["ben", 180, 147]]);
  assert.equal(sum(after.people), after.total);
  assert.ok([asha, ben].every((p, i) => mustApprove(p, after.people[i].share, approvals[p.id])));
  // She comes back, and nobody who agreed to the higher share has to be asked.
  const higher = [asha, ben].map((p, i) => approvalOf(p, after.people[i].share));
  assert.ok(![asha, ben].some((p, i) => mustApprove(p, before.people[i].share, higher[i])));
});

test("an approval is for one basket and one highest amount", () => {
  const yes = approvalOf(chitra, 470);
  assert.equal(mustApprove(chitra, 470, yes), false);
  assert.equal(mustApprove({ ...chitra, items: [...chitra.items].reverse() }, 470, yes), false);
  assert.equal(mustApprove(chitra, 470.01, yes), true);
  assert.equal(mustApprove(person("chitra", { "apple-shimla": 1, "banana-nendran": 1 }), 270, yes), true);
  for (const [share, approval] of [[470, undefined], [NaN, yes], [undefined, yes]]) assert.equal(mustApprove(chitra, share, approval), true);
});

test("says what would unlock the next saving", () => {
  assert.deepEqual(planGroup([asha, ben], fresh, PIN).next, [
    { kind: "free_delivery", more: 200, saves: 40 },
    { kind: "bulk_price", id: "apple-shimla", name: "Shimla apples", more: 2, unit: "kg", price: 200, instead_of: 220 },
  ]);
  // Not when the shop could not sell that much.
  const scarce = { ...fresh, catalog: { ...fresh.catalog, items: fresh.catalog.items.map((i) => ({ ...i, stock: 4 })) } };
  assert.deepEqual(planGroup([asha, ben], scarce, PIN).next.map((n) => n.kind), ["free_delivery"]);
});

test("a basket too small to order alone can join", () => {
  const plan = planGroup([asha, person("dev", { "banana-nendran": 1 })], fresh, PIN);
  assert.deepEqual([plan.people[1].alone, plan.people[1].saving], [null, null]);
  assert.equal(sum(plan.people), plan.total);
});

test("whoever would pay more than alone is left out", () => {
  // A strange shop, where a larger amount costs more for each kilo.
  const strange = { catalog: { items: [{ id: "a", name: "A", unit: "kg", step: 1, price: 100, available: true, tiers: [{ min_quantity: 5, price: 150 }] }, { id: "b", name: "B", unit: "kg", step: 1, price: 100, available: true }] }, delivery: { fee: 30 } };
  const plan = planGroup([person("one", { a: 4 }), person("two", { a: 2, b: 1 }), person("three", { b: 2 })], strange, PIN);
  assert.deepEqual(plan.left_out, ["one"]);
  assert.ok(plan.people.every((p) => p.share <= p.alone));
  assert.equal(sum(plan.people), plan.total);
});

test("refuses what the shop would refuse, and names whose basket it is", () => {
  const no = (people, pin = PIN) => { const { ok, reason, person: who } = planGroup(people, fresh, pin); assert.equal(ok, false); return `${who}: ${reason}`; };
  assert.match(no([asha, person("x", { "apple-shimla": 0.3 })]), /^x: .*steps of 0.5/);
  assert.match(no([asha, person("x", { nothing: 1 })]), /^x: .*no item/);
  assert.match(no([asha, person("x", {})]), /^x: Choose/);
  for (const quantity of [0, -1, NaN]) assert.match(no([asha, person("x", { "apple-shimla": quantity })]), /^x: /);
  assert.match(no([asha, ben], "110001"), /does not deliver/);
  assert.match(no([asha, person("x", { "apple-shimla": 8 })]), /^undefined: .*at most 10 kg/);
  assert.match(no([asha, asha]), /twice/);
  assert.match(no([]), /Nobody/);
  assert.match(no(Array.from({ length: MAX_PEOPLE + 1 }, (_, i) => person(`p${i}`, { papaya: 1 }))), /at most 12/);
});

test("a shop's quote that is wrong or for another basket is never divided", async () => {
  const people = [asha, ben];
  const quote = await ask(fresh.worker, "/quote", { items: mergeBaskets(people), pincode: PIN });
  assert.equal(sum(divideQuote(people, quote)), quote.total);
  for (const wrong of [{ ...quote, total: quote.total + 1 }, { ...quote, lines: quote.lines.slice(1) }, { ...quote, delivery_fee: -1 }]) assert.throws(() => divideQuote(people, wrong));
  assert.throws(() => divideQuote([asha, chitra], quote), /different items/);
});

test("shares that don't divide evenly still add up, and don't depend on chance", () => {
  const shop = { catalog: { items: [{ id: "a", name: "A", unit: "kg", step: 0.1, price: 33.33, available: true }] }, delivery: { fee: 40 } };
  const three = [0.1, 0.2, 0.7].map((q, i) => person(`p${i}`, { a: q }));
  const equal = planGroup(["x", "y", "z"].map((id) => person(id, { a: 1 })), shop, PIN);
  assert.deepEqual(equal.people.map((p) => [p.fruit, p.delivery]), [[33.33, 14], [33.33, 13], [33.33, 13]]);
  assert.deepEqual(planGroup(three, shop, PIN).items, [{ id: "a", quantity: 1 }]);
  assert.equal(sum(planGroup(three, shop, PIN).people), 73.33);
  assert.deepEqual(planGroup(three, shop, PIN), planGroup(structuredClone(three), shop, PIN));
});

test("in 3,000 made-up groups the shares match the shops' own quotes, and nobody pays more", async () => {
  let seed = 20261223;
  const random = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  let priced = 0;
  let below = 0;
  for (let round = 0; round < 3000; round++) {
    const shop = shops[random(shops.length)];
    const sold = shop.catalog.items.filter((i) => i.available);
    const people = Array.from({ length: 1 + random(6) }, (_, i) => {
      const kinds = [...new Set(Array.from({ length: 1 + random(3) }, () => sold[random(sold.length)]))];
      return { id: `p${i}`, items: kinds.map((k) => ({ id: k.id, quantity: k.step * (1 + random(5)) })) };
    });
    const plan = planGroup(people, shop, PIN);
    const items = mergeBaskets(people);
    const quote = await ask(shop.worker, "/quote", { items, pincode: PIN });
    assert.equal(plan.ok, quote.ok, JSON.stringify([plan, quote]));
    if (!plan.ok) continue;
    priced++;
    assert.equal(plan.total, quote.total);
    assert.deepEqual(plan.left_out, []);
    assert.equal(sum(plan.people), quote.total);
    assert.equal(sum(divideQuote(people, quote)), quote.total);
    for (const p of plan.people) {
      if (p.alone === null) { below++; continue; }
      assert.ok(p.share <= p.alone, JSON.stringify([people, plan]));
    }
  }
  assert.ok(priced > 1500 && below > 50, `${priced} priced, ${below} too small alone`);
});

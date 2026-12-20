// The visitor's spending limit, offline. Run: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_LIMIT, SpendingLimit } from "../site/spending-limit.js";

const KEY = "openskill-spending-limit-v1";
const fakeStorage = (start = {}) => {
  const data = new Map(Object.entries(start));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v), removeItem: (k) => data.delete(k) };
};
const withSaved = (value) => {
  const storage = fakeStorage({ [KEY]: value });
  return new SpendingLimit(() => storage);
};

test("no limit blocks nothing; a limit blocks anything above it and nothing else", () => {
  const storage = fakeStorage();
  const limit = new SpendingLimit(() => storage);
  assert.equal(limit.problem(99999), "");
  assert.equal(limit.save(550), true);
  for (const total of [1, 549.5, 550]) assert.equal(limit.problem(total), "", String(total));
  for (const total of [550.01, 551, 1e9, Infinity, NaN, undefined]) assert.notEqual(limit.problem(total), "", String(total));
  assert.equal(limit.problem(590), "This order comes to ₹590 with delivery, which is over the visitor's spending limit of ₹550.");
  assert.equal(new SpendingLimit(() => storage).read().amount, 550, "kept for the next visit");
  limit.save(null);
  assert.equal(limit.problem(99999), "");
});

test("an amount that can't be used leaves the limit as it was", () => {
  const limit = withSaved("500");
  for (const bad of [0, -5, 1.5, NaN, Infinity, MAX_LIMIT + 1, "900", undefined]) {
    assert.equal(limit.save(bad), false, String(bad));
    assert.equal(limit.read().amount, 500, String(bad));
  }
  assert.ok(limit.save(MAX_LIMIT) && limit.read().amount === MAX_LIMIT);
});

test("a saved limit that can't be read blocks every order instead of none", () => {
  for (const bad of ["abc", "-1", "0", "1e9", "Infinity", "5000000", " 500", "500.5"]) {
    const limit = withSaved(bad);
    assert.equal(limit.read().broken, true, bad);
    assert.match(limit.problem(1), /no order can be placed/, bad);
    assert.ok(limit.save(500) && limit.problem(1) === "", "setting it again repairs it");
  }
});

test("a limit lowered in another tab counts at once, and one the browser can't save still works", () => {
  const storage = fakeStorage({ [KEY]: "900" });
  const limit = new SpendingLimit(() => storage);
  assert.equal(limit.problem(550), "");
  storage.setItem(KEY, "100");
  assert.notEqual(limit.problem(550), "");
  const blocked = new SpendingLimit(() => { throw new Error("no storage"); });
  assert.equal(blocked.problem(550), "");
  assert.equal(blocked.save(500), true);
  assert.notEqual(blocked.problem(550), "");
  blocked.save(null);
  assert.equal(blocked.problem(550), "");
});

test("the limit is no form and no agent tool, so the assistant can't reach it", () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.doesNotMatch(read("../site/index.html"), /<form/i);
  const { tools } = JSON.parse(read("../site/personal_shopper.network.json"));
  assert.equal(tools[0].tools.length, 5);
  assert.ok(!JSON.stringify(tools).includes("limit-"));
  // site-actions.js may check the limit but never set it.
  assert.doesNotMatch(read("../site/site-actions.js"), /spendingLimit\.(?!problem\()/);
});

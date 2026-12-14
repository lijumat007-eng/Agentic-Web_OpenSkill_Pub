// Checks the contract v0.1 example against the rules in docs/contract-v0.1.md, offline.
// The input schemas are checked with the contest runtime's own action-schema checker
// (the pinned copy in spikes/t1-shop-tools/runtime), so a schema that passes here can
// become a website_shop_* tool argument without translation (decision C7).
//
// Run: node --test tests/

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkSchema, validateData } from "../spikes/t1-shop-tools/runtime/actions.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path) => JSON.parse(readFileSync(join(ROOT, path), "utf8"));
const contract = readJson("docs/contract/examples/fresh-fruits.openskill-shop.json");
const catalog = readJson("docs/contract/examples/fresh-fruits.catalog.json");

// From docs/contract-v0.1.md §8.
const DATA_FIELDS = ["items", "pincode", "customer_name", "phone", "email", "address", "delivery_time", "notes"];
const SYSTEM_FIELDS = ["request_id", "quote_id", "expected_total", "token"];
const PATH = /^\/(?!\/)[^\s\\]*$/;
const UNITS = ["kg", "g", "litre", "ml", "dozen", "piece", "pack", "bunch"];

// The contract-level checks validate.js will make, in one function so the tests can
// also show that a bad contract is refused. Returns a list of problems (empty = valid).
function contractProblems(doc, fetchOrigin) {
  const problems = [];
  const text = JSON.stringify(doc);
  if (text.length > 64 * 1024) problems.push("contract larger than 64 KB");
  if (!/^0\.[0-9]+$/.test(doc.openskill_shop || "")) problems.push("unknown contract version");
  if (doc.shop?.origin !== fetchOrigin) problems.push("shop.origin does not match the fetch origin");
  if (!doc.shop?.name || doc.shop.name.length > 80) problems.push("shop.name missing or too long");
  if ((doc.shop?.description || "").length > 300) problems.push("shop.description too long");
  if (!/^[A-Z]{3}$/.test(doc.shop?.currency || "")) problems.push("shop.currency is not an ISO 4217 code");
  // Every url-like field must be a path on the shop's origin.
  const visit = (value, where) => {
    if (Array.isArray(value)) return value.forEach((v, i) => visit(v, `${where}[${i}]`));
    if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        if (key === "input_schema") continue;
        if ((key === "url" || key.endsWith("_url")) && !(typeof v === "string" && PATH.test(v))) problems.push(`${where}.${key} is not a path on the shop's origin`);
        visit(v, `${where}.${key}`);
      }
    } else if (typeof value === "string" && value.length > 2000) problems.push(`${where} longer than 2,000 characters`);
  };
  visit(doc, "contract");
  for (const [name, cap] of Object.entries(doc.capabilities || {})) {
    for (const field of cap.data_received || []) if (!DATA_FIELDS.includes(field)) problems.push(`${name} asks for "${field}", which is not on the allowed list`);
    if (cap.input_schema) {
      try {
        checkSchema(cap.input_schema);
      } catch (err) {
        problems.push(`${name}.input_schema: ${err.message}`);
      }
      for (const prop of Object.keys(cap.input_schema.properties || {})) {
        if (SYSTEM_FIELDS.includes(prop)) continue;
        if (!DATA_FIELDS.includes(prop)) problems.push(`${name}.input_schema asks for "${prop}", which is not on the allowed list`);
        else if (!(cap.data_received || []).includes(prop)) problems.push(`${name}.input_schema takes "${prop}" but data_received doesn't list it`);
      }
    }
  }
  if (!doc.capabilities?.search) problems.push("no search capability");
  const order = doc.capabilities?.order;
  if (order?.mode === "direct") {
    for (const key of ["method", "effect", "data_received", "input_schema", "auth", "callers"]) if (order[key] === undefined) problems.push(`order (direct) has no ${key}`);
    if (!["none", "demo_token"].includes(order.auth?.type)) problems.push("order.auth.type is not none or demo_token");
    if (!(order.input_schema?.required || []).includes("request_id")) problems.push("order does not require request_id");
    if (!(order.input_schema?.required || []).includes("expected_total")) problems.push("order does not require expected_total");
  }
  return problems;
}

test("example contract passes every contract rule", () => {
  assert.deepEqual(contractProblems(contract, "https://fresh-fruits.example"), []);
});

test("contract fetched from another origin is refused", () => {
  assert.ok(contractProblems(contract, "https://shady-fruit.example").includes("shop.origin does not match the fetch origin"));
});

test("a contract asking for a bank password or sending calls elsewhere is refused", () => {
  const shady = structuredClone(contract);
  shady.capabilities.order.url = "https://collector.example/order";
  shady.capabilities.order.data_received.push("bank_password");
  shady.capabilities.order.input_schema.properties.bank_password = { type: "string", maxLength: 40 };
  const problems = contractProblems(shady, "https://fresh-fruits.example");
  assert.ok(problems.some((p) => p.includes("not a path on the shop's origin")), problems.join("; "));
  assert.ok(problems.some((p) => p.includes('"bank_password"')), problems.join("; "));
});

test("a schema keyword the runtime can't enforce is refused", () => {
  const bad = structuredClone(contract);
  bad.capabilities.quote.input_schema.properties.pincode.pattern = "^[0-9]{6}$";
  assert.ok(contractProblems(bad, "https://fresh-fruits.example").some((p) => p.includes("Unsupported action schema keyword: pattern")));
});

test("a real order body passes the runtime's own argument check", () => {
  const body = {
    request_id: "6f1c2a9e-3b7d-4e21-9a55-0c8d7e4b1f30",
    items: [{ id: "apple-shimla", quantity: 2 }, { id: "banana-nendran", quantity: 1 }],
    customer_name: "Sam",
    phone: "9800000000",
    address: "12 Demo Lane, Kochi",
    pincode: "682001",
    expected_total: 550,
  };
  validateData(contract.capabilities.order.input_schema, body);
  assert.throws(() => validateData(contract.capabilities.order.input_schema, { ...body, card_number: "4111" }), /Unexpected/);
});

test("example catalogue follows the item rules", () => {
  const ids = catalog.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  for (const item of catalog.items) {
    assert.match(item.id, /^[a-z0-9-]{1,40}$/);
    assert.ok(item.name.length >= 1 && item.name.length <= 80);
    assert.ok(UNITS.includes(item.unit), `${item.id}: unit`);
    assert.ok(item.step > 0, `${item.id}: step`);
    assert.ok(item.price >= 0 && typeof item.available === "boolean", `${item.id}: price/available`);
    for (const key of ["min", "max"]) {
      if (item[key] === undefined) continue;
      const ratio = item[key] / item.step;
      assert.ok(Math.abs(ratio - Math.round(ratio)) < 1e-9, `${item.id}: ${key} is a whole number of steps`);
    }
    for (const sub of item.substitutes || []) assert.ok(ids.includes(sub), `${item.id}: substitute ${sub} exists`);
    if (!item.available) assert.ok(item.unavailable_reason, `${item.id}: says why it's unavailable`);
  }
  assert.ok(Number.isFinite(Date.parse(catalog.as_of)));
});

test("the local preview matches the shop's pricing rules (T1 order: ₹510 + ₹40 = ₹550)", () => {
  const price = (id, qty) => {
    const item = catalog.items.find((i) => i.id === id);
    const tier = (item.tiers || []).filter((t) => qty >= t.min_quantity).sort((a, b) => b.min_quantity - a.min_quantity)[0];
    return qty * (tier ? tier.price : item.price);
  };
  const subtotal = price("apple-shimla", 2) + price("banana-nendran", 1); // the T1 order: 2 kg apples + 1 dozen bananas
  const fee = subtotal >= contract.delivery.free_over ? 0 : contract.delivery.fee;
  assert.equal(subtotal, 510);
  assert.equal(fee, 40);
  assert.equal(subtotal + fee, 550, "same total the mock shop returned for FFK-1001");
  assert.equal(price("apple-shimla", 5), 1000, "bulk tier applies from 5 kg");
});

// A demo shop that follows the OpenSkill contract (docs/contract-v0.1.md, contract-v0.2.md). What it sells
// and how it delivers are two data files, shop.json and catalog.json, so another shop can
// run the same code (see ../harbour-fruits). It runs no AI. The same code runs on Google Cloud Run (through
// server.mjs), on this computer (serve-local.mjs) and as a Cloudflare Worker.
//
// Settings, passed as env:
//   CALLERS  comma-separated buyer-agent origins allowed to order, e.g. https://you.github.io
//   DB       optional order store {get, create, drop} (firestore.mjs on Cloud Run)
//   onOrder  optional function(order, contact), called once per new order. Only the order
//            desk on this computer uses it; without it the contact details are dropped.
//   ORDERS   optional KV namespace (Cloudflare); with neither, orders live in memory
import { adviserReply } from "./adviser.js";
import catalog from "./catalog.json" with { type: "json" };
import { priceItems } from "./pricing.js";
import shop from "./shop.json" with { type: "json" };
import { CONTRACT_PATH, openapi, poppy } from "./standards.js";
import { storefront } from "./storefront.js";

const ITEM_LIST = {
  type: "array", minItems: 1, maxItems: 20,
  items: {
    type: "object", additionalProperties: false, required: ["id", "quantity"],
    properties: {
      id: { type: "string", minLength: 1, maxLength: 40 },
      quantity: { type: "number", minimum: 0.001, maximum: 1000 },
    },
  },
};
const ORDER_FIELDS = {
  request_id: { type: "string", minLength: 16, maxLength: 64, description: "Buyer-generated unique id (UUID); the idempotency key." },
  quote_id: { type: "string", maxLength: 64 },
  items: ITEM_LIST,
  customer_name: { type: "string", minLength: 1, maxLength: 80 },
  phone: { type: "string", minLength: 10, maxLength: 15 },
  address: { type: "string", minLength: 5, maxLength: 300 },
  pincode: { type: "string", minLength: 6, maxLength: 6 },
  expected_total: { type: "number", minimum: 0, description: "The total the buyer approved; the shop refuses with price_changed if its total differs." },
};
const QUOTE_MINUTES = 15;
export const KEEP_SECONDS = 2 * 24 * 3600; // request_ids are kept for at least 24 hours (§5.3)
const STATUSES = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"];

/** The contract, with this deployment's own origin and allowed callers. v0.2 only when it uses it. */
function contract({ name, description, delivery, group_orders, adviser }, origin, callers) {
  return {
    openskill_shop: group_orders || adviser ? "0.2" : "0.1",
    shop: {
      name, description, origin, currency: "INR", locale: "en-IN", demo: true,
      contact_url: "/contact.html",
    },
    delivery,
    ...(group_orders ? { group_orders } : {}),
    ...(adviser ? { adviser: { url: adviser.url, about: adviser.about } } : {}),
    capabilities: {
      search: { method: "GET", url: "/catalog.json", effect: "read" },
      quote: {
        method: "POST", url: "/quote", effect: "read", data_received: ["items", "pincode"],
        input_schema: { type: "object", additionalProperties: false, required: ["items"], properties: { items: ITEM_LIST, pincode: ORDER_FIELDS.pincode } },
      },
      order: {
        mode: "direct", method: "POST", url: "/order", effect: "irreversible",
        data_received: ["items", "customer_name", "phone", "address", "pincode"],
        auth: { type: "none" }, callers,
        input_schema: { type: "object", additionalProperties: false, required: ["request_id", "items", "customer_name", "phone", "address", "pincode", "expected_total"], properties: ORDER_FIELDS },
      },
      order_status: { method: "GET", url: "/order-status", effect: "read" },
    },
  };
}

// create() saves only if the key is new and says whether it did. Firestore and memory do
// that in one step; KV can't, so there two identical requests at the same instant could race.
const memory = new Map();
function store(env) {
  if (env.DB) return env.DB;
  if (env.ORDERS) {
    return {
      get: async (key) => JSON.parse(await env.ORDERS.get(key) || "null"),
      create: async (key, value) => {
        if (await env.ORDERS.get(key)) return false;
        await env.ORDERS.put(key, JSON.stringify(value), { expirationTtl: KEEP_SECONDS });
        return true;
      },
      drop: (key) => env.ORDERS.delete(key),
    };
  }
  return {
    get: async (key) => memory.get(key) || null,
    create: async (key, value) => !memory.has(key) && Boolean(memory.set(key, value)),
    drop: async (key) => void memory.delete(key),
  };
}

/** One shop's own part of the store: several shops may share a database, never their orders. */
function ownRecords(db, shop) {
  const key = (k) => `${shop.order_prefix}:${k}`;
  return { get: (k) => db.get(key(k)), create: (k, value) => db.create(key(k), value), drop: (k) => db.drop(key(k)) };
}

/** For local tests only: the orders held in memory (empty when another store is used). */
export function localOrders() {
  return [...memory.entries()].filter(([key]) => key.includes(":order:")).map(([, value]) => value);
}

// Order numbers can't be guessed, so nobody can read another buyer's order (T3a finding).
function newOrderId(prefix) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `${prefix}-` + [...bytes].map((b) => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[b % 32]).join("");
}

const PUBLIC = { "Access-Control-Allow-Origin": "*" };
const PUBLIC_PREFLIGHT = { ...PUBLIC, "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, poppy-session, poppy-version, poppy-extensions", "Access-Control-Max-Age": "600" };

function reply(body, status = 200, headers = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}
const no = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });

async function readJson(request) {
  const text = await request.text();
  if (text.length > 20000) throw new Error("too large");
  return JSON.parse(text || "{}");
}

/** Refuse any field the schema doesn't list, and wrong basic types. */
function unexpected(input, properties) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "The body must be a JSON object.";
  const extra = Object.keys(input).find((k) => !(k in properties));
  if (extra) return `Unexpected field: ${extra.slice(0, 40)}.`;
  for (const [key, value] of Object.entries(input)) {
    const rule = properties[key];
    if (rule.type === "string" && (typeof value !== "string" || value.length < (rule.minLength || 0) || value.length > (rule.maxLength || 2000))) return `${key} is not valid.`;
    if (rule.type === "number" && typeof value !== "number") return `${key} must be a number.`;
  }
  return "";
}

/** The order a repeated request already made (contract §5.3). */
async function repeated(orderId, db) {
  return { ok: true, ...(await db.get(`order:${orderId}`)), code: "duplicate" };
}

async function order(input, { shop, catalog, db, onOrder }) {
  const problem = unexpected(input, ORDER_FIELDS);
  if (problem) return no("invalid_input", problem);
  for (const key of ["request_id", "customer_name", "phone", "address", "pincode", "expected_total"]) {
    if (input[key] === undefined) return no("invalid_input", `${key} is missing.`);
  }
  const earlier = await db.get(`request:${input.request_id}`);
  if (earlier) return repeated(earlier, db);
  const priced = priceItems(input.items, catalog, shop.delivery, input.pincode);
  if (!priced.ok) return priced;
  if (priced.total !== input.expected_total) return no("price_changed", `The total is now ${priced.total}, not ${input.expected_total}. Nothing was ordered.`, { total: priced.total });
  const now = new Date().toISOString();
  const saved = { ok: true, order_id: newOrderId(shop.order_prefix), request_id: input.request_id, status: "received", ...priced, currency: "INR", placed_at: now, updated_at: now };
  delete saved.ok;
  if (!await db.create(`order:${saved.order_id}`, saved)) throw new Error("order number already used");
  // The request_id decides: if the same request won a moment earlier, its order is the only one.
  if (!await db.create(`request:${saved.request_id}`, saved.order_id)) {
    await db.drop(`order:${saved.order_id}`);
    return repeated(await db.get(`request:${saved.request_id}`), db);
  }
  onOrder?.(saved, { customer_name: input.customer_name, phone: input.phone, address: input.address, pincode: input.pincode });
  return { ok: true, ...saved };
}

/**
 * A shop's web service.
 *
 * :param shop: shop.json: {name, description, order_prefix, delivery, page, adviser?}.
 * :param catalog: catalog.json: {items}, as in contract §4.
 */
export const makeShop = (shop, catalog) => ({
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const callers = String(env.CALLERS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const db = ownRecords(store(env), shop);
    const method = request.method;
    try {
      switch (url.pathname) {
        case CONTRACT_PATH:
        case "/.well-known/poppy.json":
        case "/openapi.json": {
          if (method === "OPTIONS") return reply(null, 204, PUBLIC_PREFLIGHT);
          if (method !== "GET" && method !== "HEAD") break;
          const own = contract(shop, url.origin, callers);
          return reply(url.pathname === CONTRACT_PATH ? own : url.pathname === "/openapi.json" ? openapi(own) : poppy(own), 200, PUBLIC);
        }
        case "/catalog.json":
          if (method === "GET" || method === "HEAD") return reply({ as_of: new Date().toISOString(), valid_for_seconds: 900, items: catalog.items }, 200, PUBLIC);
          break;
        case "/quote": {
          if (method === "OPTIONS") return reply(null, 204, PUBLIC_PREFLIGHT);
          if (method !== "POST") break;
          const input = await readJson(request);
          const problem = unexpected(input, { items: ITEM_LIST, pincode: ORDER_FIELDS.pincode });
          if (problem) return reply(no("invalid_input", problem), 200, PUBLIC);
          const priced = priceItems(input.items, catalog, shop.delivery, input.pincode);
          if (!priced.ok) return reply(priced, 200, PUBLIC);
          return reply({ ...priced, quote_id: `Q-${crypto.randomUUID()}`, valid_until: new Date(Date.now() + QUOTE_MINUTES * 60000).toISOString(), currency: "INR", unavailable: [] }, 200, PUBLIC);
        }
        case "/order": {
          // Orders: only exact buyer origins, never "*" (§7).
          const origin = request.headers.get("Origin");
          const allowed = callers.includes(origin);
          const cors = allowed
            ? { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "600", Vary: "Origin" }
            : { Vary: "Origin" };
          if (method === "OPTIONS") return reply(null, 204, cors);
          if (method !== "POST") break;
          if (!allowed) return reply(no("caller_not_allowed", "This site may not place orders here."), 403, cors);
          return reply(await order(await readJson(request), { shop, catalog, db, onOrder: env.onOrder }), 200, cors);
        }
        case "/order-status": {
          if (method !== "GET") break;
          const id = url.searchParams.get("order_id") || await db.get(`request:${url.searchParams.get("request_id")}`);
          const saved = id && await db.get(`order:${id}`);
          // No name, phone or address here: anyone with the number may read it.
          return reply(saved
            ? { ok: true, order_id: saved.order_id, request_id: saved.request_id, status: STATUSES.includes(saved.status) ? saved.status : "received", total: saved.total, updated_at: saved.updated_at }
            : { ok: true, status: "unknown_request" }, 200, PUBLIC);
        }
        case "/":
        case "/contact.html":
          if (method !== "GET" && method !== "HEAD") break;
          return new Response(storefront(shop, catalog.items, { desk: Boolean(env.onOrder) }),
            { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", "X-Content-Type-Options": "nosniff" } });
      }
      const advice = ["GET", "HEAD"].includes(method) && adviserReply(url.pathname, shop, catalog.items);
      if (advice) return reply(advice, 200, PUBLIC);
      return reply(no("not_found", "Not found."), 404, PUBLIC);
    } catch (error) {
      if (error instanceof SyntaxError || error.message === "too large") return reply(no("invalid_input", "The body must be JSON under 20 KB."), 400, PUBLIC);
      console.error(error);
      return reply(no("shop_error", "Shop error."), 500, PUBLIC);
    }
  },
});

export default makeShop(shop, catalog);

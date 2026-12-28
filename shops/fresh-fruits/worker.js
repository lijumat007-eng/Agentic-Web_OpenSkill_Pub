// A demo shop that follows the OpenSkill contract (docs/contract-v0.1.md, contract-v0.2.md). What it sells
// and how it delivers are two data files, shop.json and catalog.json, so another shop can
// run the same code (see ../harbour-fruits). It runs no AI. A shop with its own agent has a third
// file, private.json, which only that agent reads. The same code runs on Google Cloud Run
// (through server.mjs) and on this computer (serve-local.mjs).
//
// Settings, passed as env:
//   CALLERS  comma-separated buyer-agent origins allowed to order, e.g. https://you.github.io
//   DB       optional order store {get, create, drop} (firestore.mjs on Cloud Run); without
//            it, orders live in memory
//   onOrder  optional function(order, contact), called once per new order. Only the order
//            desk on this computer uses it; without it the contact details are dropped.
import { adviserReply } from "./adviser.js";
import { agentReply, isOffer, offerFor, takeOffer } from "./agent.js";
import catalog from "./catalog.json" with { type: "json" };
import { priceItems } from "./pricing.js";
import own from "./private.json" with { type: "json" };
import shop from "./shop.json" with { type: "json" };
import { AGENT_PATH, CARD_PATH, CONTRACT_PATH, ITEM_LIST, ORDER_FIELDS, agentCard, contract, openapi, poppy } from "./standards.js";
import { storefront } from "./storefront.js";

const QUOTE_MINUTES = 15;
export const KEEP_SECONDS = 2 * 24 * 3600; // request_ids are kept for at least 24 hours (§5.3)
const STATUSES = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"];

// create() saves only if the key is new, in one step, and says whether it did.
const memory = new Map();
const inMemory = {
  get: async (key) => memory.get(key) || null,
  create: async (key, value) => !memory.has(key) && Boolean(memory.set(key, value)),
  drop: async (key) => void memory.delete(key),
};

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
const AGENT_PREFLIGHT = { ...PUBLIC, "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "content-type, a2a-version, a2a-extensions", "Access-Control-Max-Age": "600" };

function reply(body, status = 200, headers = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}
const no = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });

async function readText(request) {
  const text = await request.text();
  if (text.length > 20000) throw new Error("too large");
  return text;
}
const readJson = async (request) => JSON.parse(await readText(request) || "{}");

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

/** Why nothing could be delivered with these details, or "". The buyer's page asks too, but a shop checks for itself. */
function badDetails({ customer_name, phone, address }) {
  if (!/\p{L}/u.test(customer_name)) return "customer_name must be a name.";
  // 10 to 15 digits, with an optional + first and spaces, dashes or brackets between them.
  if (!/^[+(]?\d(?:[ ()-]{0,2}\d){9,14}$/.test(phone.trim())) return "phone must be a phone number with 10 to 15 digits.";
  if (address.trim().length < 5) return "address is too short.";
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
  const bad = badDetails(input);
  if (bad) return no("invalid_input", bad);
  const earlier = await db.get(`request:${input.request_id}`);
  if (earlier) return repeated(earlier, db);
  // An offer from our own agent is the price, even above our usual limits. We are held to it.
  const byAgent = Boolean(shop.agent) && isOffer(input.quote_id);
  const priced = byAgent ? await offerFor(input, shop.delivery, db) : priceItems(input.items, catalog, shop.delivery, input.pincode);
  if (!priced.ok) return priced;
  if (priced.total !== input.expected_total) return no("price_changed", `The total is now ${priced.total}, not ${input.expected_total}. Nothing was ordered.`, { total: priced.total });
  if (byAgent && !await takeOffer(input, db)) return no("offer_used", "That offer was already used for an order. Nothing was ordered.");
  const now = new Date().toISOString();
  const saved = { ok: true, order_id: newOrderId(shop.order_prefix), request_id: input.request_id, status: "received", ...priced, ...(byAgent ? { offer_id: input.quote_id } : {}), currency: "INR", placed_at: now, updated_at: now };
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
 * :param shop: shop.json: {name, description, order_prefix, delivery, page, adviser?, agent?}.
 * :param catalog: catalog.json: {items}, as in contract §4.
 * :param own: private.json: {items}, what the shop's agent decides with. Never sent to anyone.
 */
export const makeShop = (shop, catalog, own = {}) => ({
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const callers = String(env.CALLERS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const db = ownRecords(env.DB || inMemory, shop);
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
        case CARD_PATH:
          if (!shop.agent) break;
          if (method === "OPTIONS") return reply(null, 204, PUBLIC_PREFLIGHT);
          if (method === "GET" || method === "HEAD") return reply(agentCard(shop, url.origin), 200, { ...PUBLIC, "Cache-Control": "public, max-age=300" });
          break;
        case AGENT_PATH: {
          if (!shop.agent) break;
          if (method === "OPTIONS") return reply(null, 204, AGENT_PREFLIGHT);
          if (method !== "POST") break;
          const version = request.headers.get("A2A-Version") || url.searchParams.get("A2A-Version");
          return reply(await agentReply(await readText(request), version, { shop, catalog, limits: own.items, db }), 200, PUBLIC);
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
          return new Response(storefront(shop, catalog.items, { desk: Boolean(env.onOrder), callers }),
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

export default makeShop(shop, catalog, own);

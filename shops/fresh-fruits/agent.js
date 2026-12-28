// The shop's own agent, for shops whose shop.json has an "agent". It answers other agents over A2A
// 1.0 and makes offers for orders above the shop's usual limits. It runs here, on the shop's
// server, because it decides with what the shop tells nobody: its lowest price, and how much it
// keeps for the counter (private.json). Only the offer goes out.
//
// It is plain code, not an AI, so nobody can talk it into telling, and an answer costs nothing.
// It doesn't haggle: the same question gets the same price, so asking again teaches nothing.
import { priceItems } from "./pricing.js";

const VERSION = "1.0";
const message = (parts, contextId) => ({ message: { messageId: crypto.randomUUID(), ...(contextId ? { contextId } : {}), role: "ROLE_AGENT", parts } });
const data = (value) => ({ data: value, mediaType: "application/json" });
const text = (value) => ({ text: value, mediaType: "text/plain" });

/** What a request may hold: the items and the pincode, as in the contract. Nothing about a buyer. */
const ASKED = ["items", "pincode"];
export const isOffer = (id) => /^O-/.test(id || "");

/**
 * Decide on an offer.
 *
 * :param items: [{id, quantity}].
 * :param pincode: Optional.
 * :param shop, catalog: As for makeShop().
 * :param limits: private.json's items: {id: {lowest, keep, give}}. An item without limits is
 *   offered at its list price.
 * :return: As priceItems(). A refusal never says which private limit was in the way.
 */
export function decide(items, pincode, { shop, catalog, limits = {} }) {
  if (priceItems(items, catalog, shop.delivery, pincode).ok) return { ok: false, code: "not_bulk", reason: "That is within our usual limits. Our price list and our quote are for that." };
  const delivery = { ...shop.delivery, max_order: undefined };
  const price = (change) => priceItems(items, { items: catalog.items.map(({ max, ...item }) => ({ ...item, ...change(item) })) }, delivery, pincode);
  const listed = price(() => ({}));
  if (!listed.ok) return listed;
  const lower = {};
  for (const { id, quantity, unit_price } of listed.lines) {
    if (!limits[id]) continue;
    const { lowest, keep, give } = limits[id];
    const spare = (catalog.items.find((i) => i.id === id).stock ?? Infinity) - keep;
    if (quantity > spare) return { ok: false, code: "no_offer", reason: "We can't make an offer for that amount today." };
    // The more of the spare stock a buyer takes, the closer to the lowest price.
    lower[id] = Math.min(unit_price, Math.max(lowest, Math.round(unit_price - (unit_price - lowest) * give * (quantity / spare))));
  }
  const offered = price(({ id }) => (id in lower ? { price: lower[id], tiers: undefined } : {}));
  // Cheaper fruit can cost the order its free delivery. The offer is never above the price list.
  return offered.ok && offered.total <= listed.total ? offered : listed;
}

/** An offer in words, for agents that read text. */
const inWords = ({ lines, delivery_fee, total }, minutes) => `${lines.map((l) => `${l.quantity} ${l.unit} ${l.name} at ₹${l.unit_price}`).join(", ")}. Delivery ${delivery_fee ? `₹${delivery_fee}` : "free"}. Total ₹${total}. This offer holds for ${minutes} minutes.`;

/**
 * Answer one A2A request (JSON-RPC).
 *
 * :param body: The request's text.
 * :param version: Its A2A-Version, from the header or the address. Empty means 0.3.
 * :param own: {shop, catalog, limits, db}.
 * :return: The JSON-RPC response.
 */
export async function agentReply(body, version, own) {
  let call;
  try { call = JSON.parse(body); } catch { return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON payload" } }; }
  const id = ["string", "number"].includes(typeof call?.id) ? call.id : null;
  const error = (code, words) => ({ jsonrpc: "2.0", id, error: { code, message: words } });
  if (call?.jsonrpc !== "2.0" || id === null || typeof call.method !== "string") return error(-32600, "Request payload validation error");
  if (version !== VERSION) return error(-32009, `This agent speaks A2A ${VERSION}. Send the header A2A-Version: ${VERSION}.`);
  if (call.method !== "SendMessage") return error(-32601, "Method not found");
  const asked = call.params?.message;
  if (typeof asked?.messageId !== "string" || asked.role !== "ROLE_USER" || !Array.isArray(asked.parts) || !asked.parts.length) return error(-32602, "Invalid parameters");
  const contextId = typeof asked.contextId === "string" ? asked.contextId.slice(0, 64) : "";
  const answer = (parts) => ({ jsonrpc: "2.0", id, result: message(parts, contextId) });
  const wish = asked.parts.find((p) => p?.data && typeof p.data === "object" && !Array.isArray(p.data))?.data;
  if (!wish) return answer([text('I make offers for bulk orders. Send a data part such as {"items": [{"id": "ID_FROM_CATALOGUE", "quantity": 30}], "pincode": "682001"}. Our catalogue is at /catalog.json. Send nothing about the buyer.')]);
  const refuse = ({ code, reason }) => answer([data({ ok: false, code, reason }), text(reason)]);
  if (Object.keys(wish).some((k) => !ASKED.includes(k))) return refuse({ code: "invalid_input", reason: "Send only items and pincode. We don't want to know anything else before an order." });
  const offer = decide(wish.items, wish.pincode, own);
  if (!offer.ok) return refuse(offer);
  const minutes = own.shop.agent.offer_minutes;
  const made = Date.now();
  const { ok, lines, subtotal, delivery_fee, total } = offer;
  const terms = { offer_id: `O-${crypto.randomUUID()}`, lines, subtotal, delivery_fee, total, currency: "INR", made_at: new Date(made).toISOString(), valid_until: new Date(made + minutes * 60000).toISOString() };
  // Kept, so the order that follows is held to it, and it to the order.
  if (!await own.db.create(`offer:${terms.offer_id}`, { ...terms, pincode: wish.pincode })) throw new Error("offer number already used");
  return answer([data({ ok, ...terms }), text(inWords(terms, minutes))]);
}

/**
 * The price of an order that names an offer.
 *
 * :param input: The order: {quote_id, items, pincode}.
 * :param areas: Where the shop delivers. An offer may have been made without a pincode.
 * :return: The offer's price as priceItems() gives it, or why it can't be used.
 */
export async function offerFor({ quote_id, items, pincode }, { areas }, db) {
  const no = (code, reason) => ({ ok: false, code, reason });
  const offer = await db.get(`offer:${quote_id}`);
  if (!offer) return no("offer_unknown", "We made no such offer. Nothing was ordered.");
  if (Date.now() > Date.parse(offer.valid_until)) return no("offer_expired", "That offer has run out. Nothing was ordered. Ask for a new one.");
  const same = Array.isArray(items) && items.length === offer.lines.length && offer.lines.every((l) => items.some((i) => i?.id === l.id && i.quantity === l.quantity));
  if (!same || (offer.pincode && offer.pincode !== pincode) || !/^\d{6}$/.test(pincode) || !areas.some((a) => pincode.startsWith(a.pincode_prefix))) return no("offer_differs", "That offer was for a different order. Nothing was ordered.");
  const { lines, subtotal, delivery_fee, total } = offer;
  return { ok: true, lines, subtotal, delivery_fee, total };
}

/** Use an offer up for one order. Two orders at the same moment can't both have it. */
export async function takeOffer({ quote_id, request_id }, db) {
  return await db.create(`taken:${quote_id}`, request_id) || await db.get(`taken:${quote_id}`) === request_id;
}

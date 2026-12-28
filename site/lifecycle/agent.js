// Asks a shop's own agent, which runs on the shop's server, for an offer (A2A 1.0), and checks
// what comes back (docs/contract-v0.2.md). The shop's contract says how far its agent may go; this
// page holds it to that. Only numbers are taken from the answer: the agent's words are dropped, so
// they can't steer the visitor's AI. What it is told is only the items and the pincode.
import { shopJson } from "./net.js";
import { quoteProblem } from "./rules.js";

const NOT_NOW = "The shop's own agent, which it has for bulk orders, can't make an offer for this now.";
/** Why it said no, in our words, by the code it gave. */
const DECLINED = {
  no_offer: "The shop's own agent, which it has for bulk orders, can't offer that amount today. A smaller amount may work.",
  out_of_area: "The shop does not deliver to that pincode.",
  unavailable: "The shop doesn't have enough of it.",
};

/** The catalogue without its largest amounts per order, which an offer may go above. */
export const withoutLimits = (catalog) => ({ ...catalog, items: catalog.items.map(({ max, ...item }) => item) });

/**
 * Check an offer against what was asked and what the contract promises. Whether it is above the
 * shop's price list is checked with every other bill (site-actions.js).
 *
 * :param items: [{id, quantity}] as they were sent.
 * :param data: The data part of the agent's answer.
 * :param promise: The "agent" part of the shop's contract.
 * :return: {ok: true, offer: {lines, subtotal, delivery_fee, total, offer_id, holds_ms}} or
 *   {ok: false, reason}, never with the shop's own words.
 */
export function readOffer(items, data, promise) {
  const no = (reason) => ({ ok: false, reason });
  if (!data || typeof data !== "object") return no("The shop's own agent gave an answer this page can't read.");
  if (data.ok !== true) return no(Object.hasOwn(DECLINED, data.code) ? DECLINED[data.code] : NOT_NOW);
  if (!Array.isArray(data.lines) || typeof data.offer_id !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(data.offer_id) || data.currency !== "INR") return no("The shop's own agent gave an answer this page can't read.");
  const lines = data.lines.map((l) => ({ id: String(l?.id).slice(0, 40), quantity: Number(l?.quantity), unit_price: Number(l?.unit_price), line_total: Number(l?.line_total) }));
  const offer = { lines, subtotal: Number(data.subtotal), delivery_fee: Number(data.delivery_fee), total: Number(data.total), offer_id: data.offer_id };
  const problem = quoteProblem(items, offer);
  if (problem) return no(problem.replaceAll("quote", "offer"));
  // Both times are the shop's, so a wrong clock on this computer doesn't matter.
  const holds_ms = Date.parse(data.valid_until) - Date.parse(data.made_at);
  if (!(holds_ms >= promise.offer_minutes * 60000)) return no(`The shop's contract promises offers that hold for ${promise.offer_minutes} minutes, and this one doesn't.`);
  return { ok: true, offer: { ...offer, holds_ms: Math.min(holds_ms, 24 * 3600_000) } };
}

/**
 * Ask the agent.
 *
 * :param origin: The shop's origin.
 * :param promise: The "agent" part of its contract.
 * :return: As readOffer().
 * :raises Error: When the shop doesn't answer.
 */
export async function askShopAgent(origin, promise, items, pincode, { signal } = {}) {
  const message = { messageId: crypto.randomUUID(), role: "ROLE_USER", parts: [{ data: { items, ...(pincode ? { pincode } : {}) }, mediaType: "application/json" }] };
  const answer = await shopJson(origin, promise.url, {
    signal, maxChars: 20000,
    init: { method: "POST", headers: { "Content-Type": "application/json", "A2A-Version": "1.0" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "SendMessage", params: { message } }) },
  });
  const parts = answer?.result?.message?.parts;
  return readOffer(items, Array.isArray(parts) ? parts.find((p) => p?.data)?.data : null, promise);
}

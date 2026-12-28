// Plain rules for reading a shop's catalogue and pricing a basket, from contract v0.1 §4.
// No network and no page access, so node --test can check them. The page, not the model,
// works out every total it shows. The shop's own quote is final.

import { plainText } from "./validate.js";

export const UNITS = ["kg", "g", "litre", "ml", "dozen", "piece", "pack", "bunch"];
// The model reads these, so no hidden characters and no web addresses.
const isText = (v, max) => plainText(v, max) && !/https?:|www\./i.test(v);
const round = (n) => Math.round(n * 100) / 100;

/**
 * Check a catalogue against contract v0.1 §4 and keep only the fields we know.
 * One bad item makes the whole catalogue invalid (fail closed).
 *
 * :param data: The parsed catalogue.
 * :return: {as_of, valid_for_seconds, items} with known fields only.
 * :raises Error: When the catalogue breaks a rule. The message never repeats the shop's text.
 */
export function cleanCatalog(data) {
  if (!data || !Array.isArray(data.items) || data.items.length > 5000) throw new Error("The shop's catalogue is not valid.");
  const ids = new Set();
  const items = data.items.map((item, i) => {
    const bad = (what) => { throw new Error(`The shop's catalogue is not valid: item ${i + 1} has a bad ${what}.`); };
    if (!/^[a-z0-9-]{1,40}$/.test(item?.id || "") || ids.has(item.id)) bad("id");
    ids.add(item.id);
    if (!isText(item.name, 80)) bad("name");
    if (item.category !== undefined && !isText(item.category, 40)) bad("category");
    if (!UNITS.includes(item.unit)) bad("unit");
    if (!(typeof item.step === "number" && item.step > 0)) bad("step");
    if (typeof item.price !== "number" || !(item.price >= 0)) bad("price");
    if (typeof item.available !== "boolean") bad("availability");
    if (item.unavailable_reason !== undefined && !isText(item.unavailable_reason, 80)) bad("reason");
    for (const key of ["min", "max", "stock"]) if (item[key] !== undefined && !(typeof item[key] === "number" && item[key] >= 0)) bad(key);
    if (item.tiers !== undefined && !(Array.isArray(item.tiers) && item.tiers.length <= 10 && item.tiers.every((t) => t && t.min_quantity > 0 && typeof t.price === "number" && t.price >= 0))) bad("bulk price");
    if (item.substitutes !== undefined && !(Array.isArray(item.substitutes) && item.substitutes.length <= 10 && item.substitutes.every((s) => /^[a-z0-9-]{1,40}$/.test(s)))) bad("substitute list");
    const clean = {};
    for (const key of ["id", "name", "category", "unit", "step", "min", "max", "price", "tiers", "stock", "available", "unavailable_reason", "substitutes"]) {
      if (item[key] !== undefined) clean[key] = key === "tiers" ? item.tiers.map(({ min_quantity, price }) => ({ min_quantity, price })) : item[key];
    }
    return clean;
  });
  const as_of = typeof data.as_of === "string" && Number.isFinite(Date.parse(data.as_of)) ? data.as_of : "";
  const valid_for_seconds = Number.isFinite(data.valid_for_seconds) && data.valid_for_seconds > 0 ? Math.min(data.valid_for_seconds, 86400) : 0;
  return { as_of, valid_for_seconds, items };
}

/**
 * Check that a shop's quote is for exactly what was asked, and adds up.
 *
 * :param items: [{id, quantity}] as they were sent.
 * :param quote: {lines, subtotal, delivery_fee, total} from the shop.
 * :return: "" when it is, otherwise the reason. The reason never repeats the shop's text.
 */
export function quoteProblem(items, { lines, subtotal, delivery_fee, total }) {
  const same = lines.length === items.length && items.every((i) => lines.filter((l) => l.id === i.id && l.quantity === i.quantity).length === 1);
  if (!same) return "The shop's quote is for different items or amounts from the ones asked for.";
  if ([subtotal, delivery_fee, total, ...lines.flatMap((l) => [l.unit_price, l.line_total])].some((n) => !Number.isFinite(n) || n < 0)) return "The shop's quote has a price that isn't a proper amount.";
  const near = (a, b) => Math.abs(a - b) < 0.011;
  if (lines.some((l) => !near(round(l.quantity * l.unit_price), l.line_total)) || !near(lines.reduce((n, l) => n + l.line_total, 0), subtotal) || !near(subtotal + delivery_fee, total)) return "The shop's quote doesn't add up.";
  return "";
}

/**
 * Is a shop's bill higher than its own published prices? A lower one is fine: that is a discount.
 *
 * :param listed: The total from priceBasket(), delivery included.
 * :param billed: The total of the shop's quote.
 */
export const overcharged = (listed, billed) => billed - listed > 0.011;

/**
 * Price a basket from the shop's own catalogue and delivery rules.
 *
 * :param items: [{id, quantity}] as the model proposed them.
 * :param catalog: From cleanCatalog().
 * :param delivery: The contract's delivery rules.
 * :param pincode: Optional; checked against delivery.areas.
 * :return: {ok: true, lines, subtotal, delivery_fee, total} or {ok: false, reason}, with
 *   above_limit: true when it is only more than the shop sells in one usual order.
 */
export function priceBasket(items, catalog, delivery = {}, pincode) {
  const no = (reason) => ({ ok: false, reason });
  const above = (reason) => ({ ...no(reason), above_limit: true });
  if (pincode && Array.isArray(delivery.areas) && !delivery.areas.some((a) => pincode.startsWith(a.pincode_prefix))) return no(`The shop does not deliver to pincode ${pincode}.`);
  const seen = new Set();
  const lines = [];
  for (const { id, quantity } of items) {
    const item = catalog.items.find((c) => c.id === id);
    if (!item) return no(`The shop has no item with the id "${id}". Read the catalogue and use its exact ids.`);
    if (seen.has(id)) return no(`"${id}" is listed twice. Put each item on one line.`);
    seen.add(id);
    const steps = quantity / item.step;
    if (Math.abs(steps - Math.round(steps)) > 1e-9) return no(`${item.name}: sold in steps of ${item.step} ${item.unit}, so ${quantity} ${item.unit} is not possible. Ask the visitor which amount they want.`);
    if (!item.available) {
      const subs = (item.substitutes || []).map((s) => catalog.items.find((c) => c.id === s)).filter((s) => s?.available).map((s) => `${s.name} (${s.id})`);
      return no(`${item.name}: can't be ordered now${item.unavailable_reason ? ` (${item.unavailable_reason})` : ""}.${subs.length ? ` The shop suggests ${subs.join(" or ")}; ask the visitor before swapping.` : ""}`);
    }
    if (quantity < (item.min ?? item.step)) return no(`The smallest amount of ${item.name} is ${item.min ?? item.step} ${item.unit}.`);
    if (item.max !== undefined && quantity > item.max) return above(`The shop sells at most ${item.max} ${item.unit} of ${item.name} per order.`);
    if (item.stock !== undefined && quantity > item.stock) return no(`The shop has only ${item.stock} ${item.unit} of ${item.name}.`);
    const tier = (item.tiers || []).filter((t) => quantity >= t.min_quantity).sort((a, b) => b.min_quantity - a.min_quantity)[0];
    const unit_price = tier ? tier.price : item.price;
    lines.push({ id, name: item.name, quantity, unit: item.unit, unit_price, line_total: round(quantity * unit_price) });
  }
  const subtotal = round(lines.reduce((sum, l) => sum + l.line_total, 0));
  if (subtotal < (delivery.min_order ?? 0)) return no(`The shop's smallest order is ₹${delivery.min_order} of items; this basket is ₹${subtotal}.`);
  if (delivery.max_order !== undefined && subtotal > delivery.max_order) return above(`The shop's largest order is ₹${delivery.max_order} of items; this basket is ₹${subtotal}.`);
  const delivery_fee = subtotal >= (delivery.free_over ?? Infinity) ? 0 : delivery.fee ?? 0;
  return { ok: true, lines, subtotal, delivery_fee, total: round(subtotal + delivery_fee) };
}

/**
 * When a delivery can come at the earliest, from the contract's delivery rules.
 *
 * :return: Such as "24 hours after ordering", or "" when the shop doesn't say.
 */
export const soonest = ({ lead_time_hours: hours } = {}) => (hours ? `${hours} ${hours === 1 ? "hour" : "hours"} after ordering` : "");
/** The same as a field for a result, or no field. */
export const arrival = (delivery) => (soonest(delivery) ? { earliest_delivery: soonest(delivery) } : {});

/**
 * More fruit for less money: does a larger amount of one item make the whole basket cheaper,
 * through a bulk price, free delivery or both? Asking a buyer to spend more is never a tip.
 *
 * :param items: [{id, quantity}] in the shop's units.
 * :param catalog, delivery, pincode: As for priceBasket().
 * :return: {id, items, total} for the cheapest such basket, or null.
 */
export function moreForLess(items, catalog, delivery = {}, pincode) {
  const now = priceBasket(items, catalog, delivery, pincode);
  if (!now.ok) return null;
  let best = null;
  for (const line of now.lines) {
    const { price, step, tiers = [] } = catalog.items.find((c) => c.id === line.id);
    const others = now.subtotal - line.line_total;
    // Between these points a larger amount only ever costs more.
    const points = [...tiers.map((t) => t.min_quantity), ...[price, ...tiers.map((t) => t.price)].map((p) => ((delivery.free_over ?? 0) - others) / p)];
    for (const point of points) {
      const quantity = Math.round(Math.ceil(point / step - 1e-9) * step * 1000) / 1000;
      if (!Number.isFinite(quantity) || quantity <= line.quantity) continue;
      const larger = items.map((i) => (i.id === line.id ? { ...i, quantity } : i));
      const { ok, total } = priceBasket(larger, catalog, delivery, pincode);
      if (ok && total < (best || now).total) best = { id: line.id, items: larger, total };
    }
  }
  return best;
}

/** Words without their plural ending, so "mangoes" and "mango" are the same. */
function words(text) {
  return String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
    .map((w) => w.replace(/ies$/, "y").replace(/([^s])s$/, "$1").replace(/(o|sh|ch|x)e$/, "$1"));
}

/**
 * Does an item match what the visitor asked for? Whole words only: "apple" is not a
 * pineapple, and "grape" is not a grapefruit.
 *
 * :param item: A catalogue item.
 * :param wanted: Such as "apple" or "Shimla apples". Every word must be in the item's
 *   name, id or category.
 */
export function matches(item, wanted) {
  const has = words(`${item.name} ${item.id} ${item.category || ""}`);
  const asked = words(wanted);
  return asked.length > 0 && asked.every((w) => has.includes(w));
}

// Units that can be turned into each other, with their size. A kilo is never a dozen.
const SIZES = { kg: ["weight", 1000], g: ["weight", 1], litre: ["volume", 1000], ml: ["volume", 1], dozen: ["count", 12], piece: ["count", 1], pack: ["pack", 1], bunch: ["bunch", 1] };

/**
 * Find a shop's own items for a basket described in words: for each, the cheapest one that
 * matches and can be ordered in that amount.
 *
 * :param basket: [{id, quantity, unit}], where id is an item's id or its name in words.
 * :param catalog: From cleanCatalog().
 * :return: {ok: true, items: [{id, quantity}]} in the shop's units, or {ok: false, reason,
 *   above_limit?}, as from priceBasket().
 */
export function pickItems(basket, catalog) {
  const items = [];
  for (const { id: wanted, quantity, unit } of basket) {
    const exact = catalog.items.filter((i) => i.id === wanted);
    const kinds = exact.length ? exact : catalog.items.filter((i) => matches(i, wanted));
    if (!kinds.length) return { ok: false, reason: `It has no "${String(wanted).slice(0, 40)}".` };
    const usable = kinds.filter((i) => SIZES[i.unit][0] === SIZES[unit]?.[0]);
    if (!usable.length) return { ok: false, reason: `It sells ${kinds[0].name} by the ${kinds[0].unit}, so it can't be compared by the ${unit}.` };
    const tried = usable.map((i) => {
      const item = { id: i.id, quantity: (quantity * SIZES[unit][1]) / SIZES[i.unit][1] };
      return { item, priced: priceBasket([item], catalog) };
    });
    const best = tried.filter((t) => t.priced.ok).sort((a, b) => a.priced.total - b.priced.total)[0];
    if (!best) return tried.find((t) => t.priced.above_limit)?.priced || { ok: false, reason: tried[0].priced.reason };
    items.push(best.item);
  }
  return { ok: true, items };
}

/**
 * What to call a shop the visitor added by address. The shop chose its own name, so the
 * address always stands next to it, and a name that could pass for a listed shop is dropped.
 *
 * :param claimed: The name in the shop's contract.
 * :param host: Its address without https://.
 * :param listed: Names of the other shops.
 */
export function addedShopName(claimed, host, listed) {
  const plain = (text) => String(text).normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const name = String(claimed).replace(/[^\p{L}\p{M}\p{N}&' -]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  const own = plain(name);
  if (own.length < 3 || listed.some((other) => plain(other).includes(own) || own.includes(plain(other)))) return host;
  return `${name} (${host})`;
}

// How visitors write the units that are easy to mix up with a plain count.
const UNIT_WORDS = {
  kg: "kgs?|kilos?|kilograms?|g|gms?|grams?", g: "kgs?|kilos?|kilograms?|g|gms?|grams?",
  litre: "l|ltrs?|lit(?:re|er)s?|ml", ml: "l|ltrs?|lit(?:re|er)s?|ml",
  dozen: "dozens?|doz", pack: "packs?|packets?", bunch: "bunch(?:es)?",
};

/**
 * Find items whose unit never came up in the chat. "3 bananas" is not 3 dozen, and a model
 * told so in its instructions still ordered 36 (T3b), so the page checks it.
 *
 * :param lines: The priced lines, from priceBasket().
 * :param chatText: What the visitor wrote, and what they had been told before that.
 * :return: The reason to refuse, or "" when every unit came up.
 */
export function unitNotAgreed(lines, chatText) {
  const line = lines.find(({ unit }) => UNIT_WORDS[unit] && !new RegExp(`(?:^|[^a-z])(?:${UNIT_WORDS[unit]})(?:[^a-z]|$)`, "i").test(chatText));
  return line ? `${line.name}: sold by the ${line.unit}${line.unit === "dozen" ? " (12 pieces)" : ""}, but the visitor did not give the amount in that unit. Don't guess. Tell them how it is sold and ask how many ${line.unit} they want.` : "";
}

/**
 * Find order numbers in the assistant's text that this page never received from a shop.
 *
 * :param text: The assistant's message.
 * :param knownIds: Order ids from real shop answers.
 * :return: The unknown order numbers.
 */
export function unverifiedOrderIds(text, knownIds) {
  // Models write hyphens as look-alikes (seen on Groq: U+2011), which would hide a made-up number.
  const plain = String(text).replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-");
  const found = plain.match(/\b[A-Z]{2,6}-[A-Z0-9]{3,}\b/g) || [];
  // Order numbers may be all letters (FFK-BJYRUDXP); short ones like UPI-PIN are words.
  return [...new Set(found)].filter((id) => !knownIds.includes(id) && (/\d/.test(id) || id.split("-")[1].length >= 6));
}

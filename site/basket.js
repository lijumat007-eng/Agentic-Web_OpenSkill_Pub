// A basket as plain data: the list of fruit to choose from, and a basket carried in a link.
// Used by both shopping pages, and by the connector, which makes such links.
const UNITS = ["kg", "g", "dozen", "piece"];
const MAX_ITEMS = 20;

/**
 * What the shops sell, as one list. The same name in the same unit is one entry.
 *
 * :param catalogs: The checked catalogues of the shops that can be used.
 * :return: [{name, unit, step, low, high, shops}], by name. Only what some shop has today.
 */
export function fruitList(catalogs) {
  const found = new Map();
  for (const { items } of catalogs) {
    for (const { name, unit, price, step = 1, available, stock } of items) {
      if (!available || stock === 0) continue;
      const key = `${name.toLowerCase()}|${unit}`;
      const seen = found.get(key);
      if (!seen) found.set(key, { name, unit, step, low: price, high: price, shops: 1 });
      else Object.assign(seen, { step: Math.min(seen.step, step), low: Math.min(seen.low, price), high: Math.max(seen.high, price), shops: seen.shops + 1 });
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The part of a link after "#". Browsers don't send it to any server.
 *
 * :param items: [{name, quantity, unit}].
 */
export function writeBasket(items, pincode = "") {
  const parts = new URLSearchParams(items.map(({ name, quantity, unit }) => ["item", `${quantity} ${unit} ${name}`]));
  if (pincode) parts.set("pincode", pincode);
  return parts.toString();
}

/** A reason without its instruction to the AI ("Ask the visitor which amount they want"). */
export const forPeople = (reason) => reason.replace(/[.;] ask the visitor[^.]*\./gi, ".");

/** A larger amount that makes the order cheaper, in words; "" when the offer has none. */
export function tipText({ lines, more_for_less: tip }) {
  if (!tip) return "";
  const asked = lines.find((l) => l.id === tip.id);
  return `More for less: ${tip.quantity} ${tip.unit} of ${tip.name} instead of ${asked.quantity} makes it ₹${tip.total} in all, ₹${tip.saves} less.`;
}

/** That a price is an offer from the shop's own agent, in words; "" when it isn't. */
export function offerText({ agent_offer: offer }) {
  if (!offer) return "";
  const below = offer.below_price_list > 0 ? `₹${offer.below_price_list} below its price list` : "the same as its price list";
  return `More than this shop's usual largest order, so its own agent made an offer: ${below}, held for ${offer.holds_minutes} ${offer.holds_minutes === 1 ? "minute" : "minutes"}.`;
}

/**
 * Read a basket from a link. Anyone can write such a link, so whatever doesn't fit is left
 * out, and the page only uses it to fill in the form.
 *
 * :return: {items, pincode}; pincode is "" when there is none.
 */
export function readBasket(hash) {
  const parts = new URLSearchParams(String(hash).replace(/^#/, "").slice(0, 4000));
  const items = parts.getAll("item").slice(0, MAX_ITEMS).flatMap((text) => {
    const [, amount, unit, name] = /^(\d{1,4}(?:\.\d{1,3})?) ([a-z]+) (.{1,80})$/.exec(text) || [];
    return UNITS.includes(unit) && Number(amount) > 0 ? [{ name, quantity: Number(amount), unit }] : [];
  });
  const pincode = parts.get("pincode") || "";
  return { items, pincode: /^\d{6}$/.test(pincode) ? pincode : "" };
}

/** A refusal in which the amounts stand out, because they are the reason. The words stay the same. */
export function showAmounts(element, text) {
  element.replaceChildren(...text.split(/(₹[\d.,]*\d)/).map((part, i) => (i % 2 ? Object.assign(document.createElement("strong"), { className: "amount", textContent: part }) : part)));
  return element;
}

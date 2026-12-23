// Buy Together: what each neighbour pays when several baskets go to one shop as one order.
// No network, no page and no AI. Every browser in a group gets the same answer from the same
// people, in the same order. Money is counted in whole paise, so nothing is lost in rounding.
import { priceBasket, quoteProblem } from "./lifecycle/rules.js";

export const MAX_PEOPLE = 12;
const MAX_LINES = 20; // what the shops take in one order
const paise = (rupees) => Math.round(rupees * 100);
const rupees = (n) => n / 100;
// Quantities have at most 3 decimals; this keeps 0.1 + 0.2 at 0.3.
const thousandths = (quantity) => Math.round(quantity * 1000);

/**
 * Divide a whole number in proportion to weights, so that the parts add up to it exactly. The
 * units left over go to the largest remainders, and among equal ones to whoever joined first.
 */
function divide(amount, weights) {
  let all = weights.reduce((a, b) => a + b, 0);
  if (!all) { weights = weights.map(() => 1); all = weights.length; }
  const parts = weights.map((w) => Math.floor((amount * w) / all));
  const left = amount - parts.reduce((a, b) => a + b, 0);
  const next = weights.map((w, i) => [(amount * w) % all, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of next.slice(0, left)) parts[i]++;
  return parts;
}

/**
 * One basket for the whole group.
 *
 * :param people: [{id, items: [{id, quantity}]}], in the order they joined.
 */
export function mergeBaskets(people) {
  const amounts = new Map();
  for (const { items } of people) for (const { id, quantity } of items) amounts.set(id, (amounts.get(id) || 0) + thousandths(quantity));
  return [...amounts].map(([id, amount]) => ({ id, quantity: amount / 1000 }));
}

/**
 * Divide one priced order. Each person pays for their own fruit at the group's prices, and a part
 * of the delivery in proportion to it, in whole rupees when the fee is.
 *
 * :param quote: {lines, subtotal, delivery_fee, total} for exactly mergeBaskets(people): the
 *   shop's own quote, or this page's price before there is one.
 * :return: [{id, fruit, delivery, share}] in rupees. The shares add up to quote.total.
 * :raises Error: When the quote is for something else or doesn't add up.
 */
export function divideQuote(people, quote) {
  const problem = quoteProblem(mergeBaskets(people), quote);
  if (problem) throw new Error(problem);
  const fruit = people.map(() => 0);
  for (const line of quote.lines) {
    const wanted = people.map(({ items }) => items.filter((i) => i.id === line.id).reduce((n, i) => n + thousandths(i.quantity), 0));
    divide(paise(line.line_total), wanted).forEach((part, i) => { fruit[i] += part; });
  }
  const fee = paise(quote.total) - fruit.reduce((a, b) => a + b, 0);
  const unit = fee % 100 ? 1 : 100;
  const delivery = divide(fee / unit, fruit).map((part) => part * unit);
  return people.map(({ id }, i) => ({ id, fruit: rupees(fruit[i]), delivery: rupees(delivery[i]), share: rupees(fruit[i] + delivery[i]) }));
}

/**
 * What the group would pay, next to what each person would pay alone at the same shop. Whoever
 * would pay more in the group than alone is left out, and the rest is worked out again.
 *
 * :param people: As in mergeBaskets().
 * :param shop: {catalog, delivery} as the page checked them.
 * :return: {ok: true, items, total, people: [{id, fruit, delivery, share, alone, saving}],
 *   left_out: [id], next} or {ok: false, reason, person?}. alone and saving are null for someone
 *   whose basket the shop would not take by itself.
 */
export function planGroup(people, { catalog, delivery }, pincode) {
  if (!people.length) return { ok: false, reason: "Nobody has chosen anything yet." };
  if (people.length > MAX_PEOPLE) return { ok: false, reason: `A group can have at most ${MAX_PEOPLE} people.` };
  if (new Set(people.map((p) => p.id)).size !== people.length) return { ok: false, reason: "The same person is in the group twice." };
  // Each basket has to be possible by itself, apart from the shop's smallest order.
  for (const { id, items } of people) {
    if (!items.length || items.some((i) => !(i.quantity > 0))) return { ok: false, person: id, reason: "Choose at least one item, and an amount for each." };
    const own = priceBasket(items, catalog, { areas: delivery.areas }, pincode);
    if (!own.ok) return { ok: false, person: id, reason: own.reason };
  }
  const alone = new Map(people.map(({ id, items }) => [id, priceBasket(items, catalog, delivery, pincode)]).map(([id, own]) => [id, own.ok ? own.total : null]));
  const left_out = [];
  for (let group = people; ;) {
    const items = mergeBaskets(group);
    if (items.length > MAX_LINES) return { ok: false, reason: `One order can have at most ${MAX_LINES} kinds of fruit.` };
    const priced = priceBasket(items, catalog, delivery, pincode);
    if (!priced.ok) return { ok: false, reason: priced.reason };
    const shares = divideQuote(group, priced).map((s) => ({ ...s, alone: alone.get(s.id), saving: alone.get(s.id) === null ? null : rupees(paise(alone.get(s.id)) - paise(s.share)) }));
    // Dividing a line can move one paisa between people. That is not a reason to leave someone out.
    const worst = shares.filter((s) => s.saving !== null && -paise(s.saving) > items.length).sort((a, b) => a.saving - b.saving)[0];
    if (!worst) return { ok: true, items, total: priced.total, people: shares, left_out, next: nextSavings(priced, catalog, delivery) };
    left_out.push(worst.id);
    group = group.filter((p) => p.id !== worst.id);
  }
}

/** What would make it cheaper: more of one fruit for its bulk price, or more fruit for free delivery. */
export function nextSavings({ lines, subtotal, delivery_fee }, catalog, delivery) {
  const next = [];
  const room = delivery.max_order === undefined ? Infinity : delivery.max_order - subtotal;
  const more = rupees(paise(delivery.free_over ?? 0) - paise(subtotal));
  if (delivery_fee > 0 && delivery.free_over !== undefined && more <= room) next.push({ kind: "free_delivery", more, saves: delivery_fee });
  for (const line of lines) {
    const item = catalog.items.find((i) => i.id === line.id);
    const tier = (item.tiers || []).filter((t) => t.min_quantity > line.quantity && t.price < line.unit_price).sort((a, b) => a.min_quantity - b.min_quantity)[0];
    if (!tier) continue;
    const steps = Math.ceil((tier.min_quantity - line.quantity) / item.step - 1e-9);
    const extra = thousandths(steps * item.step) / 1000;
    const quantity = thousandths(line.quantity + extra) / 1000;
    if (quantity > Math.min(item.max ?? Infinity, item.stock ?? Infinity) || quantity * tier.price - line.line_total > room) continue;
    next.push({ kind: "bulk_price", id: line.id, name: line.name, more: extra, unit: line.unit, price: tier.price, instead_of: line.unit_price });
  }
  return next;
}

/** The basket as text, whatever order its items are in. */
const basketKey = (items) => JSON.stringify(items.map(({ id, quantity }) => [id, quantity]).sort());

/** What a person agreed to: these items, for at most this much. Made at their click. */
export const approvalOf = (person, share) => ({ basket: basketKey(person.items), share });

/**
 * Must this person be asked (again)? Yes without an approval, after a change to their own items,
 * or when their share went up. Paying less than they agreed to needs no new question.
 */
export function mustApprove(person, share, approval) {
  return !approval || approval.basket !== basketKey(person.items) || !(paise(share) <= paise(approval.share));
}

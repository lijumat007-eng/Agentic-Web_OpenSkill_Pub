// The shop's own pricing rules (contract v0.1 §4, §5.2). The buyer's page has its own copy
// in site/lifecycle/rules.js; the shop's answer is always final.

/**
 * Price a basket from the catalogue and delivery rules.
 *
 * :param items: [{id, quantity}] from the request.
 * :param catalog: The shop's catalogue.
 * :param delivery: The contract's delivery rules.
 * :param pincode: Optional pincode, checked against delivery.areas.
 * :return: {ok: true, lines, subtotal, delivery_fee, total} or {ok: false, code, reason, unavailable?}.
 */
export function priceItems(items, catalog, delivery, pincode) {
  const no = (code, reason, extra = {}) => ({ ok: false, code, reason, ...extra });
  if (!Array.isArray(items) || items.length < 1 || items.length > 20) return no("invalid_input", "Give 1 to 20 items.");
  if (pincode !== undefined && !(typeof pincode === "string" && /^\d{6}$/.test(pincode))) return no("invalid_input", "A pincode has 6 digits.");
  if (pincode && !delivery.areas.some((a) => pincode.startsWith(a.pincode_prefix))) return no("out_of_area", "We don't deliver to that pincode.");
  const lines = [];
  const unavailable = [];
  const seen = new Set();
  for (const item of items) {
    const p = catalog.items.find((c) => c.id === item?.id);
    if (!p) return no("invalid_input", `Unknown item: ${String(item?.id).slice(0, 40)}.`);
    if (seen.has(p.id)) return no("invalid_input", `${p.name} is listed twice.`);
    seen.add(p.id);
    const q = item.quantity;
    if (typeof q !== "number" || !(q > 0) || Math.abs(q / p.step - Math.round(q / p.step)) > 1e-9) return no("invalid_input", `${p.name} is sold in steps of ${p.step} ${p.unit}.`);
    if (q < (p.min ?? p.step) || (p.max !== undefined && q > p.max)) return no("invalid_input", `${p.name}: from ${p.min ?? p.step} to ${p.max ?? "any amount of"} ${p.unit}.`);
    if (!p.available || (p.stock !== undefined && p.stock < q)) {
      unavailable.push({ id: p.id, reason: p.unavailable_reason || "not enough stock", substitutes: p.substitutes || [] });
      continue;
    }
    const tier = (p.tiers || []).filter((t) => q >= t.min_quantity).sort((a, b) => b.min_quantity - a.min_quantity)[0];
    const unit_price = tier ? tier.price : p.price;
    lines.push({ id: p.id, name: p.name, quantity: q, unit: p.unit, unit_price, line_total: round(q * unit_price) });
  }
  if (unavailable.length) return no("unavailable", "Some items are not available.", { unavailable });
  const subtotal = round(lines.reduce((sum, l) => sum + l.line_total, 0));
  if (subtotal < delivery.min_order) return no("below_minimum", `The smallest order is ${delivery.min_order} of items.`);
  if (delivery.max_order !== undefined && subtotal > delivery.max_order) return no("above_maximum", `The largest order is ${delivery.max_order} of items.`);
  const delivery_fee = subtotal >= delivery.free_over ? 0 : delivery.fee;
  return { ok: true, lines, subtotal, delivery_fee, total: round(subtotal + delivery_fee) };
}

// Prices are in rupees with at most 2 decimals.
const round = (n) => Math.round(n * 100) / 100;

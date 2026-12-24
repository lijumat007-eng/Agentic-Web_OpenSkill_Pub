// The agent's five fixed tools (PLAN D1): the shops change, the tools don't. Each tool
// binds the named shop first (lifecycle/bind.js), then calls it through its contract.
// The model only proposes shops, items and the visitor's details. This page works out
// every total, gives each order its request_id, and sends an order only if the visitor
// approved that exact proposal in this page's dialog.
import { Shops } from "./lifecycle/bind.js";
import { matches, moreForLess, pickItems, priceBasket, quoteProblem } from "./lifecycle/rules.js";
import { shopJson } from "./lifecycle/net.js";
import { spendingLimit } from "./spending-limit.js";

// Naming the shops in a tool's description saves a model call at the start of every chat.
// A long directory stays out: then the agent calls find_shops.
const known = await Shops.list().catch(() => []);
const shopList = (known) => (known.length && known.length <= 8
  ? ` Shops: ${known.map((s) => `${s.name} (${s.origin}; ${s.area})`).join(", ")}.`
  : " Call website_find_shops for the shops.");
const searchDescription = (known) => `Read a shop's catalogue: item ids, names, unit (kg, dozen or piece), ordering step, price per unit in INR, bulk prices, stock, availability, suggested swaps, and the shop's delivery rules. Leave out query for more than one kind of item, or shop to search every shop.${shopList(known)}`;

const ORDER_TIMEOUT_MS = 8000;
// An approval is for now. If the computer sleeps after "Place order", don't order on waking.
const APPROVAL_MS = 30000;
const CONTACT_FIELDS = ["customer_name", "phone", "email", "address", "pincode", "delivery_time", "notes"];
const ITEMS = {
  type: "array", minItems: 1, maxItems: 20,
  items: {
    type: "object", additionalProperties: false, required: ["id", "quantity"],
    properties: {
      id: { type: "string", maxLength: 40 },
      quantity: { type: "number", minimum: 0.001, maximum: 1000, description: "Amount in the item's unit, a multiple of its step." },
    },
  },
};
// For a quote, items may also be described in words, with the unit the visitor used.
const QUOTE_ITEMS = {
  ...ITEMS,
  items: {
    ...ITEMS.items,
    properties: {
      id: { type: "string", maxLength: 40, description: "Item id. Without shop: its name, such as apple." },
      quantity: { type: "number", minimum: 0.001, maximum: 1000000 },
      unit: { type: "string", enum: ["kg", "g", "dozen", "piece"], description: "Needed without shop. Only as the visitor said it." },
    },
  },
};
const SHOP_ARG = { type: "string", minLength: 1, maxLength: 120, description: "The shop's origin." };

export class ShopActions {
  // Proposals the visitor has approved, by exact arguments. Each is used once.
  static approved = new Map();
  // Orders shops really confirmed to this page: the only source of order numbers.
  static receipts = [];
  // Orders that may or may not have reached a shop.
  static unresolved = [];
  // Contact details seen in order requests on this page, so they are never sent anywhere else.
  static given = [];
  static onReceipt = () => {};
  // Shows a finished comparison on the page; set by site.js.
  static onCompare = () => {};
  // Shows a basket that a shop's adviser suggested.
  static onAdvice = () => {};
  // Hears of each quote from one named shop, so the page can compare those too.
  static onQuote = () => {};

  /**
   * Write the agent's list of shops again. An added shop is only an address until its contract
   * has been read; without this the agent would never learn its name.
   */
  static refreshShopList(actions) {
    for (const entry of actions.entries.values()) if (entry.name === "shop_search") entry.description = searchDescription(Shops.directory);
  }

  static registerActions(actions) {
    for (const action of [ShopActions.findAction(), ShopActions.searchAction(), ShopActions.quoteAction(), ShopActions.orderAction(), ShopActions.statusAction()]) {
      actions.register(action);
    }
  }

  static findAction() {
    return {
      name: "find_shops",
      description: "List the shops in this site's directory, with the area each serves.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, properties: {} },
      execute: async () => ({ ok: true, shops: await Shops.list() }),
    };
  }

  static searchAction() {
    return {
      name: "shop_search",
      description: searchDescription(known),
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { shop: SHOP_ARG, query: { type: "string", maxLength: 60, description: "Optional word to filter item names, such as apple." } },
      },
      execute: ShopActions.search,
    };
  }

  static async search(args, { signal } = {}) {
    if (!args.shop) return ShopActions.searchAll(args, { signal });
    const bound = await Shops.bind(args.shop);
    const catalog = await Shops.freshCatalog(bound, { signal });
    // Filtered here, so the visitor's words never reach the shop.
    const items = args.query?.trim() ? catalog.items.filter((i) => matches(i, args.query)) : catalog.items;
    const { fee = 0, free_over, min_order = 0, areas = [] } = bound.contract.delivery || {};
    return {
      ok: true,
      shop: { name: bound.entry.name, origin: bound.entry.origin, currency: "INR", demo: bound.contract.shop.demo === true },
      delivery_rule: free_over === undefined ? `Delivery costs ₹${fee}.` : `Delivery costs ₹${fee} when the items come to less than ₹${free_over}, and is free from ₹${free_over}.`,
      smallest_order: `₹${min_order} of items`,
      delivers_to: areas.map((a) => `pincodes starting ${a.pincode_prefix}`).join(", ") || "not stated",
      can_order_here: bound.endpoints.order === "direct",
      // Only what the agent needs to say or order: every field here is paid for in each later call.
      items: items.map(({ category, available, ...item }) => (available ? item : { ...item, available: false })),
      as_of: catalog.as_of,
    };
  }

  /** Every shop's matching items. Without a query, only names and prices, to stay short. */
  static async searchAll({ query }, { signal } = {}) {
    const { shops, left_out } = await Shops.bindAll();
    const found = await Promise.all(shops.map(async ({ entry, problem }) => {
      const shop = { shop: entry.name, origin: entry.origin };
      if (problem) return { ...shop, not_used: problem };
      try {
        const { items, delivery_rule } = await ShopActions.search({ shop: entry.origin, query }, { signal });
        return { ...shop, delivery_rule, items: query?.trim() ? items : items.filter((i) => i.available !== false).map((i) => `${i.name} ₹${i.price} per ${i.unit}`) };
      } catch {
        return { ...shop, not_used: "The shop did not answer." };
      }
    }));
    const refused = found.some((s) => s.not_used) ? " Tell the visitor which shops were not used, and why." : "";
    return { ok: true, shops: found, note: `To compare totals, call website_shop_quote once, without shop.${refused}${left_out ? ` ${left_out} more shops were not asked.` : ""}` };
  }

  /**
   * Price the same basket at every shop and sort by total, delivery included. The page does
   * this, not the model, and shows the result itself (onCompare).
   */
  static async compare(args, { signal } = {}) {
    const noUnit = args.items.find((i) => !i.unit);
    if (noUnit) return { ok: false, reason: `Nothing was compared. Shops sell "${noUnit.id}" by the kg, dozen or piece. If the visitor gave a unit, pass it; if not, ask them.` };
    const { shops, left_out } = await Shops.bindAll(args.pincode);
    const rows = await Promise.all(shops.map(async ({ entry, bound, problem }) => {
      const shop = { shop: entry.name, origin: entry.origin };
      if (problem) return { ...shop, not_used: problem };
      try {
        const picked = pickItems(args.items, await Shops.freshCatalog(bound, { signal }));
        const priced = picked.ok ? await ShopActions.price({ shop: entry.origin, items: picked.items, pincode: args.pincode }, { signal }) : picked;
        if (!priced.ok) return { ...shop, cannot_supply: priced.reason.replace(/^Nothing was ordered\. /, "") };
        const blocked = bound.endpoints.order !== "direct" ? "It doesn't take orders from this site." : spendingLimit.problem(priced.total);
        return { ...shop, lines: priced.lines, delivery_fee: priced.delivery_fee, total: priced.total, ...(priced.quote_id ? {} : { estimate: true }), ...(blocked ? { cannot_be_ordered: blocked } : {}), ...await ShopActions.tip(priced, args.pincode, signal) };
      } catch {
        return { ...shop, cannot_supply: "The shop did not answer." };
      }
    }));
    const offers = rows.filter((r) => r.total !== undefined).sort((a, b) => a.total - b.total);
    const result = { offers, others: rows.filter((r) => r.total === undefined) };
    ShopActions.onCompare({ asked: args.items, pincode: args.pincode, left_out, ...result });
    return { ok: true, ...result, note: `${offers.length ? "Cheapest total first, delivery included. Say if the kinds differ, and which shops were not used and why." : "No shop can supply all of it."}${offers.some((o) => o.more_for_less) ? " more_for_less: that larger amount makes the whole order cheaper. Say so, and let the visitor choose." : ""}${left_out ? ` ${left_out} more shops were not asked.` : ""}` };
  }

  /**
   * When a larger amount of one item makes the whole basket cheaper, say so. The page finds it in
   * the shop's published rules, and the shop's own quote has to agree before anyone sees it.
   *
   * :return: {more_for_less: {id, name, quantity, unit, total, saves}}, or {} when there is none.
   */
  static async tip(priced, pincode, signal) {
    try {
      const { bound, lines, total } = priced;
      const found = moreForLess(lines.map(({ id, quantity }) => ({ id, quantity })), await Shops.freshCatalog(bound, { signal }), bound.contract.delivery, pincode);
      if (!found) return {};
      const larger = await ShopActions.price({ shop: bound.entry.origin, items: found.items, pincode }, { signal });
      if (!larger.ok || larger.total >= total) return {};
      const { id, name, quantity, unit } = larger.lines.find((l) => l.id === found.id);
      return { more_for_less: { id, name, quantity, unit, total: larger.total, saves: Math.round((total - larger.total) * 100) / 100 } };
    } catch {
      return {}; // a tip is never worth losing the price it belongs to
    }
  }

  static quoteAction() {
    return {
      name: "shop_quote",
      description: "Get the shop's own priced quote for a basket: lines, bulk prices, delivery fee and total. Leave out shop to compare every shop's total, cheapest first. Nothing is ordered.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["items"],
        properties: { shop: SHOP_ARG, items: QUOTE_ITEMS, pincode: { type: "string", minLength: 6, maxLength: 6, description: "Optional 6-digit delivery pincode." } },
      },
      execute: async (args, { signal } = {}) => {
        if (!args.shop) return ShopActions.compare(args, { signal });
        const priced = await ShopActions.price(args, { signal });
        if (!priced.ok) return priced;
        const overLimit = spendingLimit.problem(priced.total);
        const { entry } = priced.bound;
        const tip = await ShopActions.tip(priced, args.pincode, signal);
        ShopActions.onQuote({ shop: entry.name, origin: entry.origin, lines: priced.lines, delivery_fee: priced.delivery_fee, total: priced.total, ...(priced.quote_id ? {} : { estimate: true }), ...(overLimit ? { cannot_be_ordered: overLimit } : {}), ...tip }, args.pincode);
        return { ok: true, lines: priced.lines, subtotal: priced.subtotal, delivery_fee: priced.delivery_fee, total: priced.total, priced_by: priced.priced_by, ...(priced.estimate_differs ? { note: `This page's own estimate was ₹${priced.estimate}.` } : {}), ...(overLimit ? { cannot_be_ordered: overLimit } : {}), ...tip };
      },
    };
  }

  /**
   * Price a basket: the page's own check first, then the shop's quote when it has one.
   *
   * :return: {ok: true, lines, subtotal, delivery_fee, total, priced_by, quote_id?, estimate} or {ok: false, reason}.
   */
  static async price(args, { signal, force = false } = {}) {
    const bound = await Shops.bind(args.shop);
    const catalog = await Shops.freshCatalog(bound, { signal, force });
    const other = args.items.map((i) => ({ ...i, item: catalog.items.find((c) => c.id === i.id) })).find(({ unit, item }) => unit && item && item.unit !== unit);
    if (other) return { ok: false, reason: `Nothing was ordered. ${other.item.name}: sold by the ${other.item.unit}, not by the ${other.unit}.` };
    const items = args.items.map(({ id, quantity }) => ({ id, quantity }));
    const local = priceBasket(items, catalog, bound.contract.delivery, args.pincode);
    if (!local.ok) return { ok: false, reason: `Nothing was ordered. ${local.reason}` };
    if (bound.endpoints.quote !== "direct") return { ...local, priced_by: "this page, from the shop's catalogue (an estimate; the shop confirms the total)", estimate: local.total, bound };
    const body = JSON.stringify({ items, ...(args.pincode ? { pincode: args.pincode } : {}) });
    const quote = await shopJson(bound.entry.origin, bound.contract.capabilities.quote.url, { init: { method: "POST", headers: { "Content-Type": "application/json" }, body }, signal });
    if (quote.ok !== true) return { ok: false, reason: `Nothing was ordered. The shop said: ${String(quote.reason || "it could not price this").slice(0, 200)}` };
    if (typeof quote.total !== "number" || !Array.isArray(quote.lines)) return { ok: false, reason: "The shop's quote was not readable. Nothing was ordered." };
    const lines = quote.lines.map((l) => ({ id: String(l.id).slice(0, 40), name: String(l.name).slice(0, 80), quantity: Number(l.quantity), unit: String(l.unit).slice(0, 10), unit_price: Number(l.unit_price), line_total: Number(l.line_total) }));
    const problem = quoteProblem(items, { lines, subtotal: Number(quote.subtotal), delivery_fee: Number(quote.delivery_fee), total: quote.total });
    if (problem) return { ok: false, reason: `Nothing was ordered. ${problem}` };
    return { ok: true, lines, subtotal: Number(quote.subtotal), delivery_fee: Number(quote.delivery_fee), total: quote.total, quote_id: typeof quote.quote_id === "string" ? quote.quote_id.slice(0, 64) : undefined, priced_by: "the shop's own quote", estimate: local.total, estimate_differs: local.total !== quote.total, bound };
  }

  static orderAction() {
    const contact = {
      customer_name: { type: "string", minLength: 1, maxLength: 80 },
      phone: { type: "string", minLength: 10, maxLength: 15 },
      email: { type: "string", minLength: 3, maxLength: 120, description: "Only if the shop needs it." },
      address: { type: "string", minLength: 5, maxLength: 300 },
      pincode: { type: "string", minLength: 6, maxLength: 6 },
      delivery_time: { type: "string", maxLength: 40, description: "Only if the shop needs it." },
      notes: { type: "string", maxLength: 200, description: "Only if the visitor wants a note." },
    };
    return {
      name: "shop_order",
      description: "Place a demo order with one shop. Use item ids and quantities from website_shop_search. This page works out the total and asks the visitor to confirm before anything is sent.",
      effect: "irreversible",
      inputSchema: { type: "object", additionalProperties: false, required: ["shop", "items", "customer_name"], properties: { shop: SHOP_ARG, items: ITEMS, ...contact } },
      execute: ShopActions.order,
    };
  }

  /**
   * Everything checked before the order dialog opens.
   *
   * :return: {refusal} when it can't be ordered, with overLimit (the reason) when the
   *   visitor's spending limit blocks it; else the proposal to show.
   */
  static async prepare(args) {
    ShopActions.given.push(args);
    // Models often leave the pincode inside the address. Take it from there when the address
    // holds exactly one 6-digit number: the visitor sees it in the dialog before approving.
    const inAddress = (args.address || "").match(/(?<!\d)\d{6}(?!\d)/g);
    if (!args.pincode && inAddress?.length === 1) args = { ...args, pincode: inAddress[0] };
    const bound = await Shops.bind(args.shop);
    const order = bound.contract.capabilities.order;
    if (bound.endpoints.order !== "direct") return { refusal: `Nothing was ordered. ${bound.entry.name} doesn't take orders from this site, so the visitor has to order on the shop's own site.` };
    const wanted = order.input_schema.required.filter((f) => CONTACT_FIELDS.includes(f) && !args[f]);
    if (wanted.length) return { refusal: `Nothing was ordered. ${bound.entry.name} needs the visitor's ${wanted.join(", ").replaceAll("_", " ")}. Ask the visitor; never make these up.` };
    const extra = CONTACT_FIELDS.filter((f) => args[f] !== undefined && !(order.data_received || []).includes(f));
    if (extra.length) return { refusal: `Nothing was ordered. ${bound.entry.name} doesn't take ${extra.join(", ")}; leave it out.` };
    const priced = await ShopActions.price(args, { force: true });
    if (!priced.ok) return { refusal: priced.reason };
    const overLimit = spendingLimit.problem(priced.total);
    if (overLimit) return { overLimit, refusal: `Nothing was ordered. ${overLimit} Only the visitor can change the limit, on this page. You can't place it anyway, so don't offer to, and don't make it smaller or split it yourself: tell them this and ask what they want.` };
    return { ...priced, request_id: crypto.randomUUID(), shared: Object.fromEntries(CONTACT_FIELDS.filter((f) => args[f] !== undefined).map((f) => [f, args[f]])) };
  }

  /** Remember that the visitor approved this exact proposal, at the moment of the click. */
  static approve(args, proposal) {
    ShopActions.approved.set(JSON.stringify(args), { ...proposal, approved_at: Date.now() });
  }

  static async order(args, { signal } = {}) {
    const key = JSON.stringify(args);
    const proposal = ShopActions.approved.get(key);
    ShopActions.approved.delete(key);
    if (!proposal) return { ok: false, reason: "Nothing was sent: the visitor has not approved this order." };
    if (Date.now() - proposal.approved_at > APPROVAL_MS) return { ok: false, reason: "Nothing was sent: the visitor's approval is too old, perhaps because the computer was asleep. The visitor can ask to order again." };
    // The limit may have been lowered since the dialog opened, in another tab for example.
    const overLimit = spendingLimit.problem(proposal.total);
    if (overLimit) return { ok: false, reason: `Nothing was sent. ${overLimit}` };
    const { bound } = proposal;
    const body = JSON.stringify({
      request_id: proposal.request_id,
      ...(proposal.quote_id ? { quote_id: proposal.quote_id } : {}),
      items: args.items,
      ...proposal.shared,
      expected_total: proposal.total,
    });
    let answer;
    try {
      answer = await shopJson(bound.entry.origin, bound.contract.capabilities.order.url, { init: { method: "POST", headers: { "Content-Type": "application/json" }, body }, timeoutMs: ORDER_TIMEOUT_MS, signal });
    } catch {
      // The shop may or may not have the order. Never send it again: ask what happened.
      return ShopActions.resolveUnknown(proposal);
    }
    if (answer.ok !== true) return { ok: false, reason: String(answer.reason || "The shop refused the order.").slice(0, 200) };
    if (answer.request_id !== proposal.request_id || answer.total !== proposal.total || !/^[A-Za-z0-9-]{1,40}$/.test(answer.order_id || "")) return ShopActions.resolveUnknown(proposal);
    return ShopActions.keepReceipt(answer.order_id, proposal);
  }

  /** After a failed send, read the order's status by request_id (contract C6). */
  static async resolveUnknown(proposal) {
    const { bound } = proposal;
    const statusUrl = bound.contract.capabilities.order_status?.url;
    let status;
    try {
      if (!statusUrl) throw new Error("no status");
      status = await shopJson(bound.entry.origin, `${statusUrl}?request_id=${encodeURIComponent(proposal.request_id)}`);
    } catch {
      ShopActions.keepUnresolved(proposal);
      throw new Error("The shop stopped answering while the order was being sent, so it may or may not have the order. Do not send it again. The visitor should check with the shop.");
    }
    if (status.status === "unknown_request") return { ok: false, reason: "The order did not reach the shop: the shop has no record of it. Nothing was ordered. The visitor can ask to try again." };
    if (status.request_id !== proposal.request_id || status.total !== proposal.total || !/^[A-Za-z0-9-]{1,40}$/.test(status.order_id || "")) {
      ShopActions.keepUnresolved(proposal);
      throw new Error("The shop's answer does not match the order the visitor approved. Do not send it again. The visitor should check with the shop.");
    }
    return ShopActions.keepReceipt(status.order_id, proposal, "The shop's first answer was lost, so this page checked with the shop: it has the order once.");
  }

  static keepUnresolved(proposal) {
    ShopActions.unresolved.push({ shop: proposal.bound.entry.name, origin: proposal.bound.entry.origin, request_id: proposal.request_id, lines: proposal.lines, total: proposal.total });
    ShopActions.onReceipt();
  }

  static keepReceipt(orderId, proposal, note) {
    const receipt = {
      ok: true, order_id: orderId, shop: proposal.bound.entry.name, origin: proposal.bound.entry.origin,
      status: proposal.bound.contract.shop.demo ? "received (demo, nothing will be delivered)" : "received",
      lines: proposal.lines, subtotal: proposal.subtotal, delivery_fee: proposal.delivery_fee, total: proposal.total, currency: "INR",
      ...(note ? { note } : {}),
    };
    ShopActions.receipts.push(receipt);
    ShopActions.onReceipt();
    return receipt;
  }

  static statusAction() {
    return {
      name: "shop_order_status",
      description: "Read the orders placed from this page and their status at the shop. Leave out order_id for all of them.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: { order_id: { type: "string", minLength: 1, maxLength: 40, description: "Optional order number." } },
      },
      execute: ShopActions.status,
    };
  }

  static async status(args, { signal } = {}) {
    // Models copy order numbers from their own replies, with look-alike hyphens (seen on Groq).
    const wanted = (args.order_id || "").replace(/[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g, "-").trim().toUpperCase();
    const match = ShopActions.receipts.filter((r) => r.order_id.toUpperCase() === wanted);
    // An unknown number still lists the page's real orders, so the model can't conclude there are none.
    const mine = match.length ? match : ShopActions.receipts;
    const unknownNote = wanted && !match.length ? `No order numbered ${args.order_id} was placed from this page. These are the orders that were: ` : "";
    const known = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"];
    const orders = [];
    for (const r of mine) {
      const bound = Shops.bound.get(r.origin);
      let status = "unknown";
      try {
        const s = await shopJson(r.origin, `${bound.contract.capabilities.order_status.url}?order_id=${encodeURIComponent(r.order_id)}`, { signal });
        if (known.includes(s.status)) status = s.status;
      } catch {
        status = "the shop did not answer";
      }
      orders.push({ order_id: r.order_id, shop: r.shop, status, total: r.total, lines: r.lines });
    }
    return { ok: true, orders, may_have_been_placed: ShopActions.unresolved, note: unknownNote + (orders.length ? "Newest last." : "No order was placed from this page.") };
  }
}

export const registerActions = ShopActions.registerActions;

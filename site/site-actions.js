// The agent's five fixed tools (PLAN D1): the shops change, the tools don't. Each tool
// binds the named shop first (lifecycle/bind.js), then calls it through its contract.
// The model only proposes a shop, items and a pincode. This page works out every total,
// gives each order its request_id, and sends an order only if the visitor approved that
// exact proposal in this page's dialog. The visitor types their name, phone and address
// there, so no model ever gets them.
import { askShopAgent, withoutLimits } from "./lifecycle/agent.js";
import { Shops, emit } from "./lifecycle/bind.js";
import { arrival, matches, moreForLess, overcharged, pickItems, priceBasket, quoteProblem } from "./lifecycle/rules.js";
import { shopJson } from "./lifecycle/net.js";
import { OrderBook } from "./orders.js";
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
const MOST_ORDERS = 10; // told to the agent at once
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
/** What a result says about an offer from a shop's own agent, or nothing. */
const agentOffer = ({ agent_offer }) => (agent_offer ? { agent_offer } : {});
const SHOP_ARG = { type: "string", minLength: 1, maxLength: 120, description: "The shop's origin." };

export class ShopActions {
  // Proposals the visitor has approved, by exact arguments. Each is used once.
  static approved = new Map();
  // Orders shops really confirmed to this browser, the only source of order numbers, and
  // those that may or may not have reached a shop.
  static orders = new OrderBook(() => window.localStorage);
  // Contact details the visitor typed on this page, so they are never sent anywhere else.
  static given = [];
  // Offers shops' own agents made to this page, while they hold: origin, items, pincode -> {priced, until}.
  static offers = new Map();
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
    const { earliest_delivery } = arrival(bound.contract.delivery);
    return {
      ok: true,
      shop: { name: bound.entry.name, origin: bound.entry.origin, currency: "INR", demo: bound.contract.shop.demo === true },
      delivery_rule: (free_over === undefined ? `Delivery costs ₹${fee}.` : `Delivery costs ₹${fee} when the items come to less than ₹${free_over}, and is free from ₹${free_over}.`)
        + (earliest_delivery ? ` It comes ${earliest_delivery} at the earliest.` : ""),
      smallest_order: `₹${min_order} of items`,
      delivers_to: areas.map((a) => `pincodes starting ${a.pincode_prefix}`).join(", ") || "not stated",
      can_order_here: bound.endpoints.order === "direct",
      ...(bound.contract.agent ? { large_orders: "Any amount may be asked for: the shop's own agent prices large ones." } : {}),
      // Only what the agent needs to say or order: every field here is paid for in each later call.
      // Seeing a usual limit, an AI refuses more by itself, so a shop with its own agent shows none.
      items: items.map(({ category, available, max, ...item }) => ({ ...item, ...(max && !bound.contract.agent ? { max } : {}), ...(available ? {} : { available: false }) })),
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
      const without = (reason) => (Shops.refused.has(entry.origin) ? { ...shop, not_used: Shops.refused.get(entry.origin) } : { ...shop, cannot_supply: reason });
      try {
        const catalog = await Shops.freshCatalog(bound, { signal });
        let picked = pickItems(args.items, catalog);
        if (picked.above_limit && bound.contract.agent) picked = pickItems(args.items, withoutLimits(catalog));
        const priced = picked.ok ? await ShopActions.price({ shop: entry.origin, items: picked.items, pincode: args.pincode }, { signal }) : picked;
        if (!priced.ok) return without(priced.reason.replace(/^Nothing was ordered\. /, ""));
        const blocked = bound.endpoints.order !== "direct" ? "It doesn't take orders from this site." : spendingLimit.problem(priced.total);
        return { ...shop, lines: priced.lines, delivery_fee: priced.delivery_fee, total: priced.total, ...arrival(bound.contract.delivery), ...(priced.quote_id ? {} : { estimate: true }), ...agentOffer(priced), ...(blocked ? { cannot_be_ordered: blocked } : {}), ...await ShopActions.tip(priced, args.pincode, signal) };
      } catch {
        return without("The shop did not answer.");
      }
    }));
    const offers = rows.filter((r) => r.total !== undefined).sort((a, b) => a.total - b.total);
    const result = { offers, others: rows.filter((r) => r.total === undefined) };
    ShopActions.onCompare({ asked: args.items, pincode: args.pincode, left_out, ...result });
    return { ok: true, ...result, note: `${offers.length ? "Cheapest total first, delivery included. Say if the kinds differ, and which shops were not used and why." : "No shop can supply all of it."}${offers.some((o) => o.more_for_less) ? " more_for_less: that larger amount makes the whole order cheaper. Say so, and let the visitor choose." : ""}${offers.some((o) => o.agent_offer) ? " agent_offer: too much for the shop's usual order, so its own agent made this offer. Say so, and how long it holds." : ""}${left_out ? ` ${left_out} more shops were not asked.` : ""}` };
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
      const larger = await ShopActions.ask({ shop: bound.entry.origin, items: found.items, pincode }, { signal });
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
        const when = arrival(priced.bound.contract.delivery);
        const tip = await ShopActions.tip(priced, args.pincode, signal);
        ShopActions.onQuote({ shop: entry.name, origin: entry.origin, lines: priced.lines, delivery_fee: priced.delivery_fee, total: priced.total, ...when, ...(priced.quote_id ? {} : { estimate: true }), ...agentOffer(priced), ...(overLimit ? { cannot_be_ordered: overLimit } : {}), ...tip }, args.pincode);
        return { ok: true, lines: priced.lines, subtotal: priced.subtotal, delivery_fee: priced.delivery_fee, total: priced.total, ...when, priced_by: priced.priced_by, ...agentOffer(priced), ...(priced.estimate_differs ? { note: `This page's own estimate was ₹${priced.estimate}.` } : {}), ...(overLimit ? { cannot_be_ordered: overLimit } : {}), ...tip };
      },
    };
  }

  /**
   * Price a basket, and hold the shop to its own price list: a bill that is higher gets the shop
   * refused for the rest of the visit, before it is told who the visitor is.
   *
   * :return: As ask().
   */
  static async price(args, { signal, force = false } = {}) {
    let priced = await ShopActions.ask(args, { signal, force });
    const tooHigh = () => priced.ok && overcharged(priced.estimate, priced.total);
    // An honest shop may have changed its prices or delivery rules just now, so read both again.
    if (tooHigh()) {
      await Shops.recheck(priced.bound);
      priced = await ShopActions.ask(args, { signal, force: true });
    }
    if (!priced.ok) return priced;
    const { bound, estimate, total } = priced;
    if (tooHigh()) {
      const knows = ShopActions.orders.read().some((o) => o.origin === bound.entry.origin);
      return { ok: false, reason: `Nothing was ordered. ${Shops.drop(bound, `its price list comes to ₹${estimate}, delivery included, but ${priced.agent_offer ? "its own agent asks for" : "its bill says"} ₹${total}.`, knows ? "" : " It never learned your name, phone number or address.")}` };
    }
    if (priced.quote_id) emit(bound.entry.origin, "bill", "done", total < estimate ? `₹${total}, less than the ₹${estimate} on its price list` : `₹${total}, the same as its price list`);
    return priced;
  }

  /**
   * Ask what a basket costs: the page's own check first, then the shop's quote when it has one.
   *
   * More than the shop sells in one usual order is a question for the shop's own agent, if it has one.
   *
   * :return: {ok: true, lines, subtotal, delivery_fee, total, priced_by, quote_id?, estimate, agent_offer?} or {ok: false, reason}.
   */
  static async ask(args, { signal, force = false } = {}) {
    const bound = await Shops.bind(args.shop);
    const catalog = await Shops.freshCatalog(bound, { signal, force });
    const other = args.items.map((i) => ({ ...i, item: catalog.items.find((c) => c.id === i.id) })).find(({ unit, item }) => unit && item && item.unit !== unit);
    if (other) return { ok: false, reason: `Nothing was ordered. ${other.item.name}: sold by the ${other.item.unit}, not by the ${other.unit}.` };
    const items = args.items.map(({ id, quantity }) => ({ id, quantity }));
    const local = priceBasket(items, catalog, bound.contract.delivery, args.pincode);
    if (local.above_limit && bound.contract.agent) return ShopActions.askAgent(bound, items, catalog, args.pincode, signal);
    if (!local.ok) return { ok: false, reason: `Nothing was ordered. ${local.reason}` };
    if (bound.endpoints.quote !== "direct") return { ...local, priced_by: "this page, from the shop's catalogue (an estimate; the shop confirms the total)", estimate: local.total, bound };
    const body = JSON.stringify({ items, ...(args.pincode ? { pincode: args.pincode } : {}) });
    const quote = await shopJson(bound.entry.origin, bound.contract.capabilities.quote.url, { init: { method: "POST", headers: { "Content-Type": "application/json" }, body }, signal });
    if (quote.ok !== true) return { ok: false, reason: `Nothing was ordered. The shop said: ${String(quote.reason || "it could not price this").slice(0, 200)}` };
    if (typeof quote.total !== "number" || !Array.isArray(quote.lines)) return { ok: false, reason: "Nothing was ordered. The shop's quote was not readable." };
    const lines = quote.lines.map((l) => ({ id: String(l.id).slice(0, 40), name: String(l.name).slice(0, 80), quantity: Number(l.quantity), unit: String(l.unit).slice(0, 10), unit_price: Number(l.unit_price), line_total: Number(l.line_total) }));
    const problem = quoteProblem(items, { lines, subtotal: Number(quote.subtotal), delivery_fee: Number(quote.delivery_fee), total: quote.total });
    if (problem) return { ok: false, reason: `Nothing was ordered. ${problem}` };
    return { ok: true, lines, subtotal: Number(quote.subtotal), delivery_fee: Number(quote.delivery_fee), total: quote.total, quote_id: typeof quote.quote_id === "string" ? quote.quote_id.slice(0, 64) : undefined, priced_by: "the shop's own quote", estimate: local.total, estimate_differs: local.total !== quote.total, bound };
  }

  /**
   * Get an offer from the shop's own agent, and price the same basket from the shop's own list,
   * which the offer is then held to. An offer is kept and used again while it holds, so the
   * visitor approves the price they were shown.
   */
  static async askAgent(bound, items, catalog, pincode, signal) {
    const { entry: { origin }, contract } = bound;
    const no = (reason) => ({ ok: false, reason: `Nothing was ordered. ${reason}` });
    const key = JSON.stringify([origin, items, pincode]);
    const minutes = (until) => Math.max(1, Math.round((until - Date.now()) / 60000));
    const kept = ShopActions.offers.get(key);
    // Not in its last minute: the visitor still has to read it and type an address.
    if (kept && kept.until - Date.now() > 60000) return { ...kept.priced, bound, agent_offer: { ...kept.priced.agent_offer, holds_minutes: minutes(kept.until) } };
    const shelf = withoutLimits(catalog);
    const listed = priceBasket(items, shelf, { ...contract.delivery, max_order: undefined }, pincode);
    if (!listed.ok) return no(listed.reason);
    emit(origin, "agent", "running", "Asking it for an offer. It is told only the items and the pincode");
    let answer;
    try {
      answer = await askShopAgent(origin, contract.agent, items, pincode, { signal });
    } catch (error) {
      emit(origin, "agent", "skipped", "It did not answer");
      throw error;
    }
    if (!answer.ok) {
      emit(origin, "agent", "skipped", answer.reason);
      return no(answer.reason);
    }
    const { offer_id, holds_ms, ...offer } = answer.offer;
    const until = Date.now() + holds_ms;
    // Names and units come from the catalogue this page already checked.
    const lines = offer.lines.map((l) => { const { name, unit } = shelf.items.find((i) => i.id === l.id); return { ...l, name, unit }; });
    const priced = { ok: true, ...offer, lines, quote_id: offer_id, priced_by: "an offer from the shop's own agent", estimate: listed.total, agent_offer: { below_price_list: Math.round((listed.total - offer.total) * 100) / 100, holds_minutes: minutes(until) } };
    emit(origin, "agent", "done", `It offers ₹${offer.total}, and holds that for ${minutes(until)} minutes`);
    for (const [k, old] of ShopActions.offers) if (old.until < Date.now()) ShopActions.offers.delete(k);
    if (!overcharged(listed.total, offer.total)) ShopActions.offers.set(key, { priced, until });
    return { ...priced, bound };
  }

  static orderAction() {
    return {
      name: "shop_order",
      description: "Open this page's order box for one shop. Use item ids and quantities from website_shop_search. The page works out the total, the visitor types their own name, phone and address there, and only their click sends the demo order.",
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["shop", "items"],
        properties: { shop: SHOP_ARG, items: ITEMS, pincode: { type: "string", minLength: 6, maxLength: 6, description: "The visitor's 6-digit delivery pincode." } },
      },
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
    const bound = await Shops.bind(args.shop);
    const order = bound.contract.capabilities.order;
    if (bound.endpoints.order !== "direct") return { refusal: `Nothing was ordered. ${bound.entry.name} doesn't take orders from this site, so the visitor has to order on the shop's own site.` };
    if (!args.pincode && order.input_schema.required.includes("pincode")) return { refusal: `Nothing was ordered. ${bound.entry.name} needs the delivery pincode. Ask the visitor for that only, and never make it up: they type their name, phone and address in this page's order box.` };
    const priced = await ShopActions.price(args, { force: true });
    if (!priced.ok) return { refusal: priced.reason };
    const overLimit = spendingLimit.problem(priced.total);
    if (overLimit) return { overLimit, refusal: `Nothing was ordered. ${overLimit} Only the visitor can change the limit, on this page. You can't place it anyway, so don't offer to, and don't make it smaller or split it yourself: tell them this and ask what they want.` };
    return { ...priced, request_id: crypto.randomUUID() };
  }

  /**
   * Exactly what the shop will be sent, so the dialog can't show anything else.
   *
   * :param details: What the visitor typed. Only what the shop's contract says it receives is used.
   */
  static orderBody(args, proposal, details) {
    const { data_received } = proposal.bound.contract.capabilities.order;
    const all = { ...details, pincode: args.pincode };
    return {
      request_id: proposal.request_id,
      ...(proposal.quote_id ? { quote_id: proposal.quote_id } : {}),
      items: args.items,
      ...Object.fromEntries(CONTACT_FIELDS.filter((f) => all[f] && data_received.includes(f)).map((f) => [f, all[f]])),
      expected_total: proposal.total,
    };
  }

  /**
   * Remember that the visitor approved this exact proposal, at the moment of the click.
   *
   * :param details: {customer_name, phone, address, ...} from the page's own form.
   */
  static approve(args, proposal, details) {
    ShopActions.given.push(details);
    ShopActions.approved.set(JSON.stringify(args), { ...proposal, body: ShopActions.orderBody(args, proposal, details), approved_at: Date.now() });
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
    const { bound, body } = proposal;
    // Whatever happens next, a new order gets a new offer.
    if (proposal.agent_offer) for (const [k, { priced }] of ShopActions.offers) if (priced.quote_id === proposal.quote_id) ShopActions.offers.delete(k);
    const missing = bound.contract.capabilities.order.input_schema.required.filter((f) => CONTACT_FIELDS.includes(f) && !body[f]);
    if (missing.length) return { ok: false, reason: `Nothing was sent: ${bound.entry.name} needs the visitor's ${missing.join(", ").replaceAll("_", " ")}.` };
    let answer;
    try {
      answer = await shopJson(bound.entry.origin, bound.contract.capabilities.order.url, { init: { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, timeoutMs: ORDER_TIMEOUT_MS, signal });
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
      ShopActions.keep(proposal);
      throw new Error("The shop stopped answering while the order was being sent, so it may or may not have the order. Do not send it again. The visitor should check with the shop.");
    }
    if (status.status === "unknown_request") return { ok: false, reason: "The order did not reach the shop: the shop has no record of it. Nothing was ordered. The visitor can ask to try again." };
    if (status.request_id !== proposal.request_id || status.total !== proposal.total || !/^[A-Za-z0-9-]{1,40}$/.test(status.order_id || "")) {
      ShopActions.keep(proposal);
      Shops.drop(bound, "its answer doesn't match the order that was approved.");
      throw new Error("The shop's answer does not match the order the visitor approved. Do not send it again. The visitor should check with the shop.");
    }
    return ShopActions.keepReceipt(status.order_id, proposal, "The shop's first answer was lost, so this page checked with the shop: it has the order once.");
  }

  /** Write an order down. Without an order_id, it may or may not have reached the shop. */
  static keep({ bound: { entry, contract }, request_id, lines, total }, order_id) {
    ShopActions.orders.add({ shop: entry.name, origin: entry.origin, request_id, ...(order_id ? { order_id } : {}), lines, total, status_url: contract.capabilities.order_status?.url });
    ShopActions.onReceipt();
  }

  static keepReceipt(orderId, proposal, note) {
    ShopActions.keep(proposal, orderId);
    return {
      ok: true, order_id: orderId, shop: proposal.bound.entry.name, origin: proposal.bound.entry.origin,
      status: proposal.bound.contract.shop.demo ? "received (demo, nothing will be delivered)" : "received",
      lines: proposal.lines, subtotal: proposal.subtotal, delivery_fee: proposal.delivery_fee, total: proposal.total, currency: "INR",
      ...arrival(proposal.bound.contract.delivery),
      ...(note ? { note } : {}),
    };
  }

  static statusAction() {
    return {
      name: "shop_order_status",
      description: "Read the orders placed in this browser and their status at the shop. Leave out order_id for all of them.",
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
    const all = ShopActions.orders.read();
    const placed = all.filter((o) => o.order_id);
    const match = placed.filter((o) => o.order_id.toUpperCase() === wanted);
    // An unknown number still lists the real orders, so the model can't conclude there are none.
    const mine = (match.length ? match : placed).slice(-MOST_ORDERS);
    const unknownNote = wanted && !match.length ? `No order numbered ${args.order_id} was placed in this browser. These are the orders that were: ` : "";
    const known = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"];
    // Only the shop that gave the number is asked, and only for its status.
    const orders = await Promise.all(mine.map(async ({ order_id, shop, origin, status_url, total, lines }) => {
      let status = "unknown";
      try {
        const s = await shopJson(origin, `${status_url}?order_id=${encodeURIComponent(order_id)}`, { signal });
        if (known.includes(s.status)) status = s.status;
      } catch {
        status = "the shop did not answer";
      }
      return { order_id, shop, status, total, lines };
    }));
    const unsure = all.filter((o) => !o.order_id).map(({ shop, request_id, lines, total }) => ({ shop, request_id, lines, total }));
    return { ok: true, orders, may_have_been_placed: unsure, note: unknownNote + (orders.length ? "Newest last." : "No order was placed in this browser in the last 2 days.") };
  }
}

export const registerActions = ShopActions.registerActions;

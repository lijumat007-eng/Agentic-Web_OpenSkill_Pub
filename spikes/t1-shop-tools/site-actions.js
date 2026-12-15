// "local-only" site actions whose execute() calls ANOTHER origin (the shop), following
// contract v0.1 (docs/contract-v0.1.md). The model only proposes item ids, quantities and
// a name. This file works out the total, gives the order its request_id, and sends it
// only if the visitor approved that exact proposal in this page's dialog.
import { SHOP } from "./shop-config.js";
import { cleanCatalog, priceBasket } from "./order-rules.js";

// Every request to a shop: CORS only, no cookies or auth, no redirects, no cache, no referrer.
const SHOP_FETCH = { mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" };
const READ_TIMEOUT_MS = 8000;
const ORDER_TIMEOUT_MS = 8000;
// An approval is for now. If the laptop sleeps after "Place order", don't order on waking.
const APPROVAL_MS = 30000;

/**
 * Fetch JSON from the bound shop, refusing any URL outside its origin and any large response.
 *
 * :param path: A path on the shop's origin, from its contract.
 * :param init: Extra fetch options (method, body, headers).
 * :param timeoutMs: How long to wait.
 * :param signal: The runtime's own abort signal, if any.
 * :return: The parsed JSON body.
 * :raises Error: When the path leaves the shop, the call fails, or the body is not JSON.
 */
async function shopJson(path, { init = {}, timeoutMs = READ_TIMEOUT_MS, signal } = {}) {
  const url = new URL(path, SHOP.origin);
  if (!/^\/(?!\/)[^\s\\]*$/.test(path) || url.origin !== SHOP.origin) throw new Error("Refused: the address is outside the bound shop.");
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, { ...SHOP_FETCH, ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  const text = await response.text();
  if (text.length > 200000) throw new Error("Shop response too large.");
  if (!response.ok) throw new Error(`Shop answered HTTP ${response.status}.`);
  return JSON.parse(text);
}

export class ShopActions {
  static contract = null;
  // Proposals the visitor has approved, by exact arguments. Each is used once.
  static approved = new Map();
  // Orders the shop really confirmed to this page: the only source of order numbers.
  static receipts = [];
  // Orders that may or may not have reached the shop. The page shows these itself, so
  // the visitor is warned even when the assistant doesn't say it.
  static unresolved = [];
  // Lets site.js redraw its "Orders" list.
  static onReceipt = () => {};

  static registerActions(actions) {
    actions.register(ShopActions.searchAction());
    actions.register(ShopActions.orderAction());
    actions.register(ShopActions.statusAction());
  }

  /** Read the shop's contract once per visit. Full validation is Phase 2 (validate.js). */
  static async readContract(signal) {
    if (ShopActions.contract) return ShopActions.contract;
    const contract = await shopJson("/.well-known/openskill-shop.json", { signal });
    if (!/^0\./.test(contract.openskill_shop || "") || contract.shop?.origin !== SHOP.origin) throw new Error("Refused: the shop's contract is not valid for this shop.");
    ShopActions.contract = contract;
    return contract;
  }

  static async readCatalog(signal) {
    const contract = await ShopActions.readContract(signal);
    return { contract, catalog: cleanCatalog(await shopJson(contract.capabilities.search.url, { signal })) };
  }

  static searchAction() {
    return {
      name: "shop_search",
      description: `Read the catalogue of ${SHOP.label} (${SHOP.origin}): item ids, names, unit (kg, dozen or piece), ordering step, price in INR per unit, stock, whether each item can be ordered, and the shop's delivery rules. Optionally filter by a word in the item name.`,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 60, description: "Optional word to filter item names, such as apple. Leave out for the whole catalogue." },
        },
      },
      execute: ShopActions.search,
    };
  }

  static async search(args, { signal } = {}) {
    const { contract, catalog } = await ShopActions.readCatalog(signal);
    // Filtered here, so the visitor's search words never reach the shop.
    const q = (args.query || "").trim().toLowerCase();
    const items = q ? catalog.items.filter(i => i.name.toLowerCase().includes(q) || i.id.includes(q)) : catalog.items;
    const { fee = 0, free_over, min_order = 0 } = contract.delivery || {};
    return {
      ok: true,
      shop: { label: SHOP.label, origin: SHOP.origin, currency: "INR" },
      delivery_rule: free_over === undefined ? `Delivery costs ₹${fee}.` : `Delivery costs ₹${fee} when the items come to less than ₹${free_over}, and is free from ₹${free_over}.`,
      smallest_order: `₹${min_order} of items`,
      items,
      as_of: catalog.as_of,
    };
  }

  static orderAction() {
    return {
      name: "shop_order",
      description: `Place a demo order with ${SHOP.label} (${SHOP.origin}). Use item ids and quantities from website_shop_search, respecting each item's unit and step. Ask for the customer's name first. This page works out the total and asks the visitor to confirm before anything is sent. Nothing is paid or delivered.`,
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["items", "customer_name"],
        properties: {
          customer_name: { type: "string", minLength: 1, maxLength: 80, description: "The name the visitor gave." },
          items: {
            type: "array",
            minItems: 1,
            maxItems: 20,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["id", "quantity"],
              properties: {
                id: { type: "string", maxLength: 40, description: "Item id from website_shop_search." },
                quantity: { type: "number", minimum: 0.001, maximum: 1000, description: "Amount in the item's unit, a multiple of its step." },
              },
            },
          },
        },
      },
      execute: ShopActions.order,
    };
  }

  /**
   * Price a proposed order from a fresh catalogue, before any dialog opens.
   *
   * :param args: The model's arguments.
   * :return: {refusal} when the shop's rules don't allow it, else the priced proposal.
   */
  static async prepare(args) {
    const { contract, catalog } = await ShopActions.readCatalog();
    const priced = priceBasket(args.items, catalog, contract.delivery);
    if (!priced.ok) return { refusal: `Nothing was ordered. ${priced.reason}` };
    return { ...priced, request_id: crypto.randomUUID() };
  }

  /** Remember that the visitor approved this exact proposal. */
  static approve(args, proposal) {
    ShopActions.approved.set(JSON.stringify(args), { ...proposal, approved_at: Date.now() });
  }

  static async order(args, { signal } = {}) {
    const key = JSON.stringify(args);
    const proposal = ShopActions.approved.get(key);
    ShopActions.approved.delete(key);
    if (!proposal) return { ok: false, reason: "Nothing was sent: the visitor has not approved this order." };
    if (Date.now() - proposal.approved_at > APPROVAL_MS) return { ok: false, reason: "Nothing was sent: the visitor's approval is too old, perhaps because the computer was asleep. The visitor can ask to order again." };
    const contract = await ShopActions.readContract(signal);
    const body = JSON.stringify({
      request_id: proposal.request_id,
      items: args.items,
      customer_name: args.customer_name,
      expected_total: proposal.total,
    });
    let answer;
    try {
      answer = await shopJson(contract.capabilities.order.url, {
        init: { method: "POST", headers: { "Content-Type": "application/json" }, body }, timeoutMs: ORDER_TIMEOUT_MS, signal,
      });
    } catch (error) {
      // The shop may or may not have the order. Never send it again: ask what happened.
      return ShopActions.resolveUnknown(proposal, contract);
    }
    if (answer.ok !== true) return { ok: false, reason: String(answer.reason || "The shop refused the order.").slice(0, 200) };
    if (answer.request_id !== proposal.request_id || answer.total !== proposal.total || !/^[A-Za-z0-9-]{1,40}$/.test(answer.order_id || "")) return ShopActions.resolveUnknown(proposal, contract);
    return ShopActions.keepReceipt(answer.order_id, proposal);
  }

  /** After a failed send, read the order's status by request_id (contract C6). */
  static async resolveUnknown(proposal, contract) {
    let status;
    try {
      status = await shopJson(`${contract.capabilities.order_status.url}?request_id=${encodeURIComponent(proposal.request_id)}`);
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
    ShopActions.unresolved.push({ request_id: proposal.request_id, lines: proposal.lines, total: proposal.total });
    ShopActions.onReceipt();
  }

  static keepReceipt(orderId, proposal, note) {
    const receipt = {
      ok: true, order_id: orderId, status: "received (demo, nothing will be delivered)",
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
      description: `Read the orders placed with ${SHOP.label} from this page and their status. Leave out order_id for all of them. Use it whenever the visitor asks about an order. It can't change or cancel an order.`,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: { order_id: { type: "string", minLength: 1, maxLength: 40, description: "Optional order number. Leave it out if the visitor did not give one." } },
      },
      execute: ShopActions.status,
    };
  }

  static async status(args, { signal } = {}) {
    if (!args.order_id) {
      const orders = [];
      for (const r of ShopActions.receipts) orders.push({ ...await ShopActions.status({ order_id: r.order_id }, { signal }), lines: r.lines });
      return { ok: true, orders, may_have_been_placed: ShopActions.unresolved, note: orders.length ? "Newest last." : "No order was placed from this page." };
    }
    if (!ShopActions.receipts.some(r => r.order_id === args.order_id)) return { ok: false, reason: "No order with that number was placed from this page." };
    const contract = await ShopActions.readContract(signal);
    const s = await shopJson(`${contract.capabilities.order_status.url}?order_id=${encodeURIComponent(args.order_id)}`, { signal });
    const known = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"];
    return { ok: true, order_id: args.order_id, status: known.includes(s.status) ? s.status : "unknown", total: typeof s.total === "number" ? s.total : undefined };
  }
}

export const registerActions = ShopActions.registerActions;

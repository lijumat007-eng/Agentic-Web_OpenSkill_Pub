// Phase 1, T1 spike: two "local-only" site actions whose execute() calls ANOTHER origin
// (the shop). Question under test: does the runtime let the agent call them as
// website_shop_search / website_shop_order, confirm the irreversible one, and keep the
// visitor's key and cookies away from the shop?
import { SHOP } from "./shop-config.js";

// Every request to a shop: CORS only, no cookies or auth, no redirects, no cache, no referrer.
const SHOP_FETCH = { mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer" };

/**
 * Fetch JSON from the bound shop, refusing any URL outside its origin and any large response.
 *
 * :param url: The shop URL to call.
 * :param init: Extra fetch options (method, body, headers, signal).
 * :return: The parsed JSON body.
 * :raises Error: When the URL leaves the shop's origin, the call fails, or the body is not JSON.
 */
async function shopJson(url, init = {}) {
  if (new URL(url).origin !== SHOP.origin) throw new Error("Refused: URL is outside the bound shop's origin.");
  const response = await fetch(url, { ...SHOP_FETCH, ...init });
  const text = await response.text();
  if (text.length > 200000) throw new Error("Shop response too large.");
  if (!response.ok) throw new Error(`Shop answered HTTP ${response.status}.`);
  return JSON.parse(text);
}

class ShopActions {
  /**
   * Register the spike's shop actions with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(ShopActions.searchAction());
    actions.register(ShopActions.orderAction());
  }

  static searchAction() {
    return {
      name: "shop_search",
      description: `Read the catalogue of ${SHOP.label} (${SHOP.origin}): item ids, names, unit (kg, dozen or piece), ordering step, price in INR per unit, stock, whether in season, and the shop's delivery fee rules. Optionally filter by a word in the item name.`,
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
    const data = await shopJson(SHOP.catalogUrl, { signal });
    const q = (args.query || "").trim().toLowerCase();
    const items = q ? data.items.filter(i => i.name.toLowerCase().includes(q) || i.id.includes(q)) : data.items;
    return { ok: true, shop: { origin: SHOP.origin, ...data.shop }, items, as_of: data.as_of };
  }

  static orderAction() {
    return {
      name: "shop_order",
      description: `Place a demo order with ${SHOP.label} (${SHOP.origin}). Use item ids and quantities from website_shop_search, respecting each item's unit and step. Ask for the customer's name first. The browser asks the visitor to confirm before anything is sent. Nothing is paid or delivered.`,
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["items", "customerName"],
        properties: {
          customerName: { type: "string", maxLength: 80, description: "The name the visitor gave." },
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
                quantity: { type: "number", minimum: 0.5, maximum: 100, description: "Amount in the item's unit, a multiple of its step." },
              },
            },
          },
        },
      },
      execute: ShopActions.order,
    };
  }

  static async order(args, { signal } = {}) {
    return shopJson(SHOP.orderUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerName: args.customerName, items: args.items }),
      signal,
    });
  }
}

export const registerActions = ShopActions.registerActions;

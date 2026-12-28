// The files a shop publishes, all made from its shop.json, so they can't disagree. The shops use
// this, and so does the page that makes a contract (site/make.html):
//   /.well-known/openskill-shop.json   the contract
//   /.well-known/poppy.json   Personal Agent Protocol (Poppy) 1.0: who we are, where to start
//   /openapi.json             OpenAPI 3.1: what exactly can be called
//   /.well-known/agent-card.json   A2A 1.0, only for a shop with its own agent: how to reach it
// Pure functions. Nothing here is specific to one shop.

/** Our contract as a Poppy extension. The name must start with a domain we control. */
export const CONTRACT_EXTENSION = "openskill-agent-199289338663.asia-south1.run.app/shop-contract";
export const CONTRACT_PATH = "/.well-known/openskill-shop.json";
export const CARD_PATH = "/.well-known/agent-card.json";
export const AGENT_PATH = "/a2a";

export const ITEM_LIST = {
  type: "array", minItems: 1, maxItems: 20,
  items: {
    type: "object", additionalProperties: false, required: ["id", "quantity"],
    properties: {
      id: { type: "string", minLength: 1, maxLength: 40 },
      quantity: { type: "number", minimum: 0.001, maximum: 1000 },
    },
  },
};
export const ORDER_FIELDS = {
  request_id: { type: "string", minLength: 16, maxLength: 64, description: "Buyer-generated unique id (UUID); the idempotency key." },
  quote_id: { type: "string", maxLength: 64, description: "From our quote, or the offer_id of an offer our own agent made." },
  items: ITEM_LIST,
  customer_name: { type: "string", minLength: 1, maxLength: 80 },
  phone: { type: "string", minLength: 10, maxLength: 15 },
  address: { type: "string", minLength: 5, maxLength: 300 },
  pincode: { type: "string", minLength: 6, maxLength: 6 },
  expected_total: { type: "number", minimum: 0, description: "The total the buyer approved; the shop refuses with price_changed if its total differs." },
};

/**
 * The shop's contract. Marked v0.2 only when it uses something from it.
 *
 * :param shop: shop.json.
 * :param origin: The shop's own address.
 * :param callers: Buyer sites that may order.
 */
export function contract({ name, description, delivery, adviser, agent }, origin, callers) {
  return {
    openskill_shop: adviser || agent || delivery.max_order !== undefined ? "0.2" : "0.1",
    shop: {
      name, description, origin, currency: "INR", locale: "en-IN", demo: true,
      contact_url: "/contact.html",
    },
    delivery,
    ...(adviser ? { adviser: { url: adviser.url, about: adviser.about } } : {}),
    // What the agent decides with is private. What it may ask for, and what it promises, is here.
    ...(agent ? {
      agent: {
        protocol: "a2a", url: AGENT_PATH, card_url: CARD_PATH, about: agent.about,
        data_received: ["items", "pincode"], never_above_price_list: true, offer_minutes: agent.offer_minutes,
      },
    } : {}),
    capabilities: {
      search: { method: "GET", url: "/catalog.json", effect: "read" },
      quote: {
        method: "POST", url: "/quote", effect: "read", data_received: ["items", "pincode"],
        input_schema: { type: "object", additionalProperties: false, required: ["items"], properties: { items: ITEM_LIST, pincode: ORDER_FIELDS.pincode } },
      },
      order: {
        mode: "direct", method: "POST", url: "/order", effect: "irreversible",
        data_received: ["items", "customer_name", "phone", "address", "pincode"],
        auth: { type: "none" }, callers,
        input_schema: { type: "object", additionalProperties: false, required: ["request_id", "items", "customer_name", "phone", "address", "pincode", "expected_total"], properties: ORDER_FIELDS },
      },
      order_status: { method: "GET", url: "/order-status", effect: "read" },
    },
  };
}

/**
 * The shop's poppy.json. No sign-in and no agent of its own: both are optional in Poppy.
 *
 * :param contract: The shop's contract, v0.1 or v0.2.
 * :param options.api: False for a shop with nothing to call.
 */
export function poppy({ shop }, { api = true } = {}) {
  return {
    protocol_version: "1.0",
    organization: { name: shop.name, domain: new URL(shop.origin).host },
    web: {},
    ...(api ? { apis: [{ type: "openapi", url: `${shop.origin}/openapi.json`, description: "Our catalogue with prices and stock, a price for a basket with delivery, ordering, and the state of an order. No sign-in." }] } : {}),
    extensions: { [CONTRACT_EXTENSION]: [{ version: "1", url: `${shop.origin}${CONTRACT_PATH}` }] },
  };
}

/**
 * The card of the shop's own agent, for a shop that has one (A2A 1.0). An agent that finds the
 * shop through a directory of agents gets from here to the contract.
 *
 * :param shop: shop.json.
 * :param origin: The shop's own address.
 */
export function agentCard({ name, agent }, origin) {
  return {
    name: `${name}, bulk orders`, description: agent.about, version: "1.0.0",
    provider: { organization: name, url: origin },
    supportedInterfaces: [{ url: `${origin}${AGENT_PATH}`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: {
      streaming: false, pushNotifications: false,
      extensions: [{ uri: `https://${CONTRACT_EXTENSION}/v1`, description: "Our shop contract: what this agent may ask for, what its offers are bound to, and how to order.", required: false, params: { url: `${origin}${CONTRACT_PATH}` } }],
    },
    defaultInputModes: ["application/json"], defaultOutputModes: ["application/json", "text/plain"],
    skills: [{
      id: "bulk-offer", name: "Offer for a bulk order",
      description: `For an order above the largest amount in our catalogue. Send one data part with items (ids from our catalogue) and the delivery pincode, and nothing about the buyer. The offer is never above our price list and holds for ${agent.offer_minutes} minutes. Making an offer orders nothing.`,
      tags: ["bulk", "offer", "price"],
      examples: ['{"items": [{"id": "ID_FROM_CATALOGUE", "quantity": 30}], "pincode": "682001"}'],
    }],
  };
}

const text = (description) => ({ type: "string", description });
const money = (description) => ({ type: "number", description: `${description}, in rupees` });
const PRICED = {
  lines: { type: "array", items: { type: "object", properties: { id: text("Item id"), name: text("Item name"), quantity: { type: "number" }, unit: text("kg, dozen or piece"), unit_price: money("Price per unit"), line_total: money("Price of this line") } } },
  subtotal: money("All items, without delivery"),
  delivery_fee: money("Delivery"),
  total: money("What the buyer pays, delivery included"),
};
const REFUSED = { code: text("Why not, as a word"), reason: text("Why not, as a sentence") };
const answer = (description, properties) => ({ description, content: { "application/json": { schema: { type: "object", properties } } } });
const body = (schema) => ({ required: true, content: { "application/json": { schema } } });

/**
 * The shop's openapi.json, from the capabilities in its contract.
 *
 * :param contract: The shop's contract.
 */
export function openapi({ shop, delivery, capabilities }) {
  const { search, quote, order, order_status } = capabilities;
  const areas = delivery.areas.map((a) => a.pincode_prefix).join(", ");
  const paths = {
    [search.url]: {
      get: {
        operationId: "getCatalogue", summary: "Everything we sell, with price, unit and stock",
        responses: { 200: answer("The catalogue", {
          as_of: text("When these prices were read"),
          items: { type: "array", items: { type: "object", required: ["id", "name", "unit", "price", "available"], properties: {
            id: text("Use this in a quote or order"), name: text("Name"), unit: text("What the price and quantity count: kg, dozen or piece"),
            step: { type: "number", description: "Quantities must be a multiple of this" }, min: { type: "number" }, max: { type: "number" },
            price: money("Price per unit"), stock: { type: "number" }, available: { type: "boolean" },
            tiers: { type: "array", description: "Lower prices from a quantity", items: { type: "object", properties: { min_quantity: { type: "number" }, price: money("Price per unit") } } },
          } } },
        }) },
      },
    },
    [quote.url]: {
      post: {
        operationId: "getQuote", summary: "The price of a basket, with delivery",
        description: `Changes nothing and orders nothing. We deliver to pincodes starting ${areas}. When ok is false, reason says why.`,
        requestBody: body(quote.input_schema),
        responses: { 200: answer("The price, or why there is none", { ok: { type: "boolean" }, quote_id: text("Quote number"), valid_until: text("The price holds until then"), currency: text("Always INR"), ...PRICED, ...REFUSED }) },
      },
    },
    [order.url]: {
      post: {
        operationId: "placeOrder", summary: "Place an order. Can't be undone",
        description: `Ask the person first, showing the shop, every item, the exact total and the details you will share. Send a new request_id for each order, and the same one when you repeat a request. ${order.callers.includes("*") ? "" : "We take orders only from buyer sites we have listed, which ask the person on their own page; others get 403. "}Demo shop: nothing is charged or delivered.`,
        requestBody: body(order.input_schema),
        responses: {
          200: answer("The order, or why it was not taken", { ok: { type: "boolean" }, order_id: text("Order number"), request_id: text("Your request_id"), status: text("State of the order"), ...PRICED, ...REFUSED }),
          403: answer("This buyer site is not on our list", { ok: { type: "boolean" }, ...REFUSED }),
        },
      },
    },
    [order_status.url]: {
      get: {
        operationId: "getOrderStatus", summary: "The state of an order",
        parameters: [{ name: "order_id", in: "query", required: false, schema: { type: "string" } }, { name: "request_id", in: "query", required: false, schema: { type: "string" } }],
        responses: { 200: answer("The state", { ok: { type: "boolean" }, order_id: text("Order number"), status: text("unknown_request when we have no such order"), total: money("Total"), updated_at: text("Last change") }) },
      },
    },
  };
  return { openapi: "3.1.0", info: { title: shop.name, version: "1.0.0", description: shop.description }, servers: [{ url: shop.origin }], paths };
}

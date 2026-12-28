// What an outside assistant can do: look, compare, prepare an order for the buyer to approve,
// and ask what became of it. There is no tool, and no code here, that places an order.
import { writeBasket } from "../site/basket.js";
import { arrival } from "../site/lifecycle/rules.js";

const UNIT = { type: "string", enum: ["kg", "g", "dozen", "piece"], description: "Only as the buyer said it. If they gave none, ask; a dozen is 12 pieces." };
const PINCODE = { type: "string", pattern: "^[0-9]{6}$", description: "The 6-digit delivery pincode, if the buyer gave one." };
const SHOP = { type: "string", minLength: 1, maxLength: 120, description: "The shop's origin or exact name, from another tool here." };
const object = (properties, required = []) => ({ type: "object", additionalProperties: false, required, properties });
const list = (items) => ({ type: "array", minItems: 1, maxItems: 20, items });
const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: true };

export const INSTRUCTIONS = "Buys fruit from small shops that publish a contract. Each shop is checked first, and a shop that fails is not used; tell the buyer which and why. Prices are the shops' own. To order: compare, let the buyer choose, call prepare_order and give the buyer its link. Only the buyer can place the order, by opening the link, typing their name, phone and address there, and clicking. Never ask for those details here, never open the link yourself, and never say an order was placed unless order_status says so. These are demo shops: nothing is paid or delivered.";

/**
 * :param shops: From openShops().
 * :param links: A Links.
 * :param page: Our page's origin, for the links.
 * :param allowPrepare: False when too many links were made in the last minute.
 */
export function connectorTools({ shops: { Shops, ShopActions, shopJson, recheck }, links, page, allowPrepare = () => true }) {
  const tool = (name, title, description, inputSchema, annotations, run) => ({
    name, title, description, inputSchema, annotations: { title, ...annotations },
    run: async (args) => { recheck(); return run(args); },
  });
  return [
    tool("find_shops", "Find shops", "List the shops, with the area each serves and whether it passed the safety check. Shops that failed say why.", object({}), READ, async () => {
      const { shops } = await Shops.bindAll();
      return { ok: true, shops: shops.map(({ entry, bound, problem }) => ({ shop: entry.name, origin: entry.origin, area: entry.area, ...(bound ? { checked: "passed", demo: bound.contract.shop.demo === true } : { not_used: problem }) })) };
    }),
    tool("search_products", "Search products", "Read what the shops sell: names, units, prices in INR, stock and bulk prices. Leave out shop to search all of them. Nothing is sent about the buyer.", object({ query: { type: "string", maxLength: 60, description: "One kind of item, such as apple. Leave it out to see everything." }, shop: SHOP }), READ, async (args) => {
      const { note, can_order_here, ...found } = await ShopActions.search(args);
      return found;
    }),
    tool("compare_prices", "Compare prices", "Price the same basket at every shop, delivery included, cheapest first. Each shop gives its own quote. For more than a shop's usual largest order, a shop with its own agent makes an offer. Nothing is ordered.", object({
      items: list(object({ name: { type: "string", minLength: 1, maxLength: 40, description: "The item in words, such as Shimla apples." }, quantity: { type: "number", minimum: 0.001, maximum: 1000000 }, unit: UNIT }, ["name", "quantity", "unit"])),
      pincode: PINCODE,
    }, ["items"]), READ, async ({ items, pincode }) => {
      const { note, ...result } = await ShopActions.compare({ items: items.map(({ name, ...i }) => ({ id: name, ...i })), ...(pincode ? { pincode } : {}) });
      // In the shops' own names, so our page finds the same items.
      const basket = result.offers[0]?.lines || [];
      return {
        ...result, shopping_page: `${page}/buy.html${basket.length ? `#${writeBasket(basket, pincode)}` : ""}`,
        note: `${result.offers.length ? "Say if the kinds of fruit differ, and which shops were left out and why. Then let the buyer choose." : "No shop can supply all of it."}${result.offers.some((o) => o.more_for_less) ? " more_for_less: that larger amount makes the whole order cheaper, by the shop's own quote. Tell the buyer, and use it only if they say so." : ""}${result.offers.some((o) => o.agent_offer) ? " agent_offer: too much for that shop's usual order, so its own agent made this offer. Tell the buyer, and how long it holds." : ""} If the buyer would rather look and order by themselves, offer shopping_page: it opens with this basket and needs no AI.`,
      };
    }),
    tool("prepare_order", "Prepare an order", "Make a one-time link where the buyer can look at one shop's order, and approve or decline it. Nothing is ordered by this. Use item ids and units from compare_prices or search_products. The link works for 10 minutes. Give it to the buyer; don't open it.", object({
      shop: SHOP,
      items: list(object({ id: { type: "string", minLength: 1, maxLength: 40 }, quantity: { type: "number", minimum: 0.001, maximum: 1000 }, unit: UNIT }, ["id", "quantity", "unit"])),
      pincode: { ...PINCODE, description: "The 6-digit delivery pincode. Ask the buyer; delivery depends on it." },
    }, ["shop", "items", "pincode"]), { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }, async (args) => {
      if (!allowPrepare()) return { ok: false, reason: "Too many links were made in the last minute. Try again shortly." };
      const bound = await Shops.bind(args.shop);
      const { name, origin } = bound.entry;
      if (bound.endpoints.order !== "direct") return { ok: false, reason: `${name} doesn't take orders through this service.` };
      const priced = await ShopActions.price({ ...args, shop: origin }, { force: true });
      if (!priced.ok) return priced;
      const { lines, delivery_fee, total, agent_offer } = priced;
      const { token, expires_at } = await links.prepare({ shop: name, origin, items: args.items.map(({ id, quantity }) => ({ id, quantity })), pincode: args.pincode, total });
      return {
        ok: true, ordered: false, shop: name, origin, lines, delivery_fee, total, ...(agent_offer ? { agent_offer } : {}), currency: "INR", ...arrival(bound.contract.delivery),
        approval_link: `${page}/approve.html#${token}`, reference: token, expires_at,
        note: "Nothing is ordered yet. Show the buyer the items, the total and the link. They type their own name, phone and address there and click. Then use order_status with the reference.",
      };
    }),
    tool("order_status", "Order status", "What became of a prepared order: waiting for the buyer, declined, expired, or the shop's own order number and status.", object({ reference: { type: "string", minLength: 1, maxLength: 80, description: "The reference from prepare_order." } }, ["reference"]), READ, async ({ reference }) => {
      const { state, link } = await links.read(reference);
      if (state === "unknown") return { ok: false, reason: "There is no prepared order with that reference. References are forgotten after a day." };
      const order = { ok: true, shop: link.shop, origin: link.origin, total: link.total };
      if (state !== "approved") return { ...order, ordered: false, state, note: { waiting: `The buyer has not decided. The link works until ${link.expires_at}.`, declined: "The buyer chose not to order.", expired: "The link was not used in time. Prepare it again only if the buyer asks." }[state] };
      try {
        const { contract } = await Shops.bind(link.origin);
        const found = await shopJson(link.origin, `${contract.capabilities.order_status.url}?request_id=${encodeURIComponent(link.request_id)}`);
        if (found.status === "unknown_request") return { ...order, ordered: false, state, note: "The buyer approved, but the shop has no such order. It may still be on its way, or it was refused; the buyer's page says which. Don't prepare it again unless they ask." };
        const known = ["received", "confirmed", "out_for_delivery", "delivered", "cancelled", "rejected"].includes(found.status);
        if (known && found.request_id === link.request_id && found.total === link.total && /^[A-Za-z0-9-]{1,40}$/.test(found.order_id || "")) return { ...order, ordered: true, state, order_id: found.order_id, status: found.status };
      } catch { /* said below */ }
      return { ...order, ordered: "unknown", state, note: "The buyer approved, but the shop gave no clear answer. Don't prepare it again. Ask once more in a minute, or have the buyer check with the shop." };
    }),
  ];
}

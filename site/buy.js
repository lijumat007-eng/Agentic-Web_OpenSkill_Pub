// Shopping without an AI and without a key. The buyer picks fruit from a list; the same code the
// agent uses checks the shops, compares their quotes and sends the one order the buyer approves.
// A link may carry a basket (basket.js). It only fills in the form: it contacts and orders nothing.
import { fruitList, offerText, readBasket, showAmounts, tipText } from "./basket.js";
import { Shops } from "./lifecycle/bind.js";
import { $, placed, plain, say, showOrder, typed } from "./order-form.js";
import { ShopActions } from "./site-actions.js";

const wish = readBasket(location.hash);
let fruit = [];
let chosen = null; // {bound, offer, pincode}: what the order form on the screen is for
let failed = []; // origins of the shops that failed their checks at the start
let round = 0; // so an answer for an older basket is never shown for a newer one

const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};
const goTo = (id) => { $(id).focus({ preventScroll: true }); $(id).scrollIntoView({ block: "start" }); };
const show = (id, on) => { $(id).hidden = !on; };

/** Forget prices that no longer belong to what is in the form. */
function forget() {
  round++;
  chosen = null;
  show("offers", false);
  show("order", false);
}

function showFruit() {
  $("fruit").replaceChildren(...fruit.map(({ name, unit, step, low, high, shops }, i) => {
    const asked = wish.items.find((w) => w.name.toLowerCase() === name.toLowerCase() && w.unit === unit);
    const input = element("input", { type: "number", id: `q-${i}`, min: 0, max: 1000, step, value: asked ? asked.quantity : "", placeholder: "0", inputMode: "decimal" });
    const price = `₹${low === high ? low : `${low} to ₹${high}`} per ${unit}, ${shops} ${shops === 1 ? "shop" : "shops"}`;
    return element("div", { className: "pick" }, element("label", { htmlFor: input.id }, name, element("small", { textContent: price })), element("span", {}, input, ` ${unit}`));
  }));
  $("pincode").value = wish.pincode;
  const missing = wish.items.filter((w) => !fruit.some((f) => w.name.toLowerCase() === f.name.toLowerCase() && w.unit === f.unit));
  return missing.length ? ` No shop here has this from your link today: ${missing.map((m) => m.name).join(", ")}.` : "";
}

async function start(event) {
  event.preventDefault();
  $("read").disabled = true;
  say("Checking the shops and reading what they sell…");
  const listed = await Shops.list();
  const answers = await Promise.all(listed.map((entry) => {
    Shops.allowed.add(entry.origin); // the click was the OK for the shops named above it
    return Shops.bind(entry.origin).then((bound) => ({ entry, bound }), (error) => ({ entry, reasons: error.reasons || [error.message] }));
  }));
  const ready = answers.filter((a) => a.bound);
  failed = answers.filter((a) => !a.bound).map((a) => a.entry.origin);
  $("left-out-list").replaceChildren(...answers.filter((a) => !a.bound).map(({ entry, reasons }) => element("li", {}, element("strong", { textContent: entry.name }), `: ${plain(reasons.join(" "))}`)));
  show("left-out", ready.length < answers.length);
  if (!ready.length) {
    $("read").disabled = false;
    return say("No shop can be used right now. Nothing about you was sent. You can try again.", "bad");
  }
  fruit = fruitList(ready.map((a) => a.bound.catalog));
  show("start", false);
  show("pick", true);
  say(`${ready.length} ${ready.length === 1 ? "shop is" : "shops are"} ready. Choose what you want.${showFruit()}`);
  $("status").focus();
}

async function compare(event) {
  event.preventDefault();
  forget();
  const mine = round;
  const items = fruit.flatMap(({ name, unit }, i) => (Number($(`q-${i}`).value) > 0 ? [{ id: name, quantity: Number($(`q-${i}`).value), unit }] : []));
  if (!items.length) return say("Enter an amount for at least one fruit.", "bad");
  const pincode = $("pincode").value.trim();
  say("Asking each shop for its price…");
  const { ok, reason, offers = [], others = [] } = await ShopActions.compare({ items, pincode }).catch(() => ({ ok: false, reason: "The shops didn't answer. You can try again." }));
  if (mine !== round) return;
  if (!ok) return say(plain(reason), "bad");
  $("offer-list").replaceChildren(...offers.map((offer, i) => {
    const blocked = offer.cannot_be_ordered && plain(offer.cannot_be_ordered);
    const button = element("button", { type: "button", textContent: `Choose ${offer.shop}` });
    button.addEventListener("click", () => choose(offer, pincode));
    return element("li", { className: i === 0 && offers.length > 1 ? "best" : "" },
      element("p", {}, element("strong", { textContent: `${offer.shop}: ₹${offer.total}` }), i === 0 && offers.length > 1 ? " (cheapest)" : ""),
      element("p", { className: "quiet", textContent: `${offer.lines.map((l) => `${l.name} ₹${l.line_total}`).join(", ")}, delivery ${offer.delivery_fee ? `₹${offer.delivery_fee}` : "free"}${offer.earliest_delivery ? `. Comes ${offer.earliest_delivery}, at the earliest` : ""}${offer.estimate ? ". An estimate from its price list" : ""}` }),
      ...(offer.agent_offer ? [element("p", { className: "tip", textContent: offerText(offer) })] : []),
      ...tip(offer),
      blocked ? element("p", { className: "blocked", textContent: `${blocked}${blocked.includes("limit") ? " You can change it on the assistant page." : ""}` }) : button);
  }));
  // A shop that failed its checks is already named on the page, with its reasons. One that passed
  // them and then sent a bill above its price list is not.
  $("cannot").replaceChildren(...others.filter((o) => !failed.includes(o.origin)).map((o) => (o.not_used
    ? showAmounts(element("li", { className: "blocked" }), `✗ ${o.not_used}${Shops.caught.get(o.origin) || ""}`)
    : element("li", { textContent: `${o.shop}: ${plain(o.cannot_supply)}` }))));
  show("offers", true);
  say(offers.length ? "These are the shops' own prices, delivery included. Choose a shop." : "No shop can supply all of it. The reasons are below; change the amounts and compare again.", offers.length ? "" : "bad");
  goTo("offers-title");
}

/** A larger amount that costs less, with a button that puts it in the basket and asks every shop again. */
function tip(offer) {
  const more = offer.more_for_less;
  if (!more) return [];
  const input = $(`q-${fruit.findIndex((f) => f.name.toLowerCase() === more.name.toLowerCase() && f.unit === more.unit)}`);
  const button = element("button", { type: "button", className: "second", textContent: `Use ${more.quantity} ${more.unit} instead` });
  button.addEventListener("click", () => { input.value = more.quantity; $("pick").requestSubmit(); });
  return [element("p", { className: "tip", textContent: tipText(offer) }), ...(input ? [element("p", {}, button)] : [])];
}

function choose(offer, pincode) {
  chosen = { bound: Shops.bound.get(offer.origin), offer, pincode };
  showOrder(chosen.bound, offer, pincode, "this site");
  say("Check the order, then fill in where it should go.");
  goTo("order-title");
}

async function order(event) {
  event.preventDefault();
  if (!chosen || $("approve").disabled) return;
  const { bound, offer, pincode } = chosen;
  const lock = (on) => { $("approve").disabled = $("choices").disabled = on; for (const b of $("offer-list").querySelectorAll("button")) b.disabled = on; };
  /** The order form goes away whenever its total or its one attempt is no longer good. */
  const stop = (text, title) => {
    lock(false);
    forget();
    say(text, "bad", title);
    $("status").focus();
  };
  lock(true);
  say("Checking the price once more…");
  const args = { shop: bound.entry.origin, items: offer.lines.map(({ id, quantity }) => ({ id, quantity })), pincode };
  const details = typed(event.target);
  let proposal;
  try {
    proposal = await ShopActions.prepare(args);
  } catch {
    lock(false);
    return say("The shop didn't answer. Nothing was ordered. You can try again.", "bad");
  }
  if (proposal.refusal) return stop(`Nothing was ordered. ${plain(proposal.overLimit || proposal.refusal)}${Shops.caught.get(args.shop) || ""}`);
  // The click was for the total on the screen, and for no other.
  if (proposal.total !== offer.total) return stop(`Nothing was ordered. The total is now ₹${proposal.total}, not ₹${offer.total}. Compare again to see the new prices.`);
  say("Sending the order…");
  ShopActions.approve(args, proposal, details);
  let result;
  try {
    result = await ShopActions.order(args);
  } catch (error) {
    // The shop may have it. Nothing on the page may invite a second order.
    for (const id of ["pick", "offers", "order"]) show(id, false);
    say(plain(error.message), "bad", "Please check with the shop");
    return $("status").focus();
  }
  if (!result.ok) return stop(`Nothing was ordered. ${plain(result.reason)}`);
  for (const id of ["pick", "offers", "left-out", "details"]) show(id, false);
  show("again", true);
  say(placed(bound, result), "good", "Order placed");
  $("status").focus();
}

$("start").addEventListener("submit", start);
$("pick").addEventListener("submit", compare);
$("pick").addEventListener("input", () => { if (!$("offers").hidden) { forget(); say("You changed the basket. Compare again."); } });
$("details").addEventListener("submit", order);
$("again").addEventListener("click", () => { history.replaceState(null, "", location.pathname); location.reload(); });
// A second link pasted over the first changes only the part after #, which doesn't reload.
addEventListener("hashchange", () => location.reload());

try {
  // Only this site's own shops: the page's allowlist has no others.
  Shops.directory = (await Shops.list()).filter((s) => !s.added);
  $("shops").replaceChildren(...Shops.directory.map(({ name, origin, area }) => element("li", {}, element("strong", { textContent: name }), element("small", { textContent: `${origin}, ${area}` }))));
  Shops.askToReview = async (entry, reasons) => {
    throw Object.assign(new Error("review"), { reasons: [`Left out, because it needs a closer look first. ${reasons.join(" ")} You can review it on the assistant page.`] });
  };
  $("read").disabled = false;
  say(wish.items.length ? `Your basket from the link: ${wish.items.map((w) => `${w.quantity} ${w.unit} ${w.name}`).join(", ")}. Nothing is ordered.` : "Choose fruit, compare the shops, and approve the order yourself. No AI and no key needed.");
} catch {
  say("The list of shops couldn't be read. Reload the page to try again.", "bad");
}

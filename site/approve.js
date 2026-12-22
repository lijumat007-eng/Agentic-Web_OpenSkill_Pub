// Where the buyer decides on an order that their own assistant prepared through the connector
// (connector/). The connector knows only the basket. This page checks the shop again, gets the
// shop's own quote, applies the spending limit, and sends the order from here straight to the
// shop. The buyer's name, phone and address go nowhere else.
import { Shops } from "./lifecycle/bind.js";
import { ShopActions } from "./site-actions.js";
import { spendingLimit } from "./spending-limit.js";

const $ = (id) => document.getElementById(id);
const FIELDS = {
  customer_name: { label: "Name", autocomplete: "name", minLength: 1, maxLength: 80 },
  phone: { label: "Phone", autocomplete: "tel", type: "tel", minLength: 10, maxLength: 15 },
  email: { label: "Email", autocomplete: "email", type: "email", minLength: 3, maxLength: 120 },
  address: { label: "Address", autocomplete: "street-address", minLength: 5, maxLength: 300 },
  pincode: { label: "Pincode", readOnly: true },
  delivery_time: { label: "Delivery time", maxLength: 40 },
};
const CLOSED = {
  unknown: "This link isn't valid. It may have been cut off or changed, or it is more than a day old. Nothing was ordered.",
  expired: "This link has expired. Links work for 10 minutes. Nothing was ordered. Ask your assistant to prepare the order again.",
  declined: "You chose not to order. This link can't be used again.",
  approved: "This link was already used, and it works only once. To see what happened, ask your assistant about the order.",
};
const AGAIN = "Nothing was ordered. Ask your assistant to prepare it again.";

function say(text, kind = "", title = "") {
  $("status").textContent = text;
  $("status").dataset.kind = kind;
  if (title) $("title").textContent = title;
}
function close(text, kind = "", title = "") {
  $("order").hidden = true;
  say(text, kind, title);
  $("status").focus();
}

/** Ask the connector about this link. The link is in the body, so no server log holds it. */
async function connector(path, body) {
  const { connector: origin } = await (await fetch("directory.json", { cache: "no-store", credentials: "omit" })).json();
  if (!origin) throw new Error("no connector");
  const response = await fetch(`${origin}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", cache: "no-store", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function row(name, amount, note = "") {
  const tr = document.createElement("tr");
  const th = document.createElement("th");
  th.scope = "row";
  th.textContent = name;
  if (note) th.append(Object.assign(document.createElement("small"), { textContent: note }));
  tr.append(th, Object.assign(document.createElement("td"), { textContent: amount }));
  return tr;
}

function show(link, bound, priced) {
  $("shop").textContent = bound.entry.name;
  $("origin").textContent = bound.entry.origin;
  $("lines").replaceChildren(...priced.lines.map((l) => row(l.name, `₹${l.line_total}`, `${l.quantity} ${l.unit}${l.unit === "dozen" ? ` (${l.quantity * 12} pieces)` : ""} × ₹${l.unit_price}`)));
  $("sums").replaceChildren(row("Delivery", priced.delivery_fee ? `₹${priced.delivery_fee}` : "Free"), row("Total", `₹${priced.total}`));
  const demo = bound.contract.shop.demo === true;
  $("privacy").textContent = `These details go only to the shop, not to your assistant.${demo ? " This is a demo shop: nothing is paid or delivered, so use made-up details." : ""}`;
  const wanted = bound.contract.capabilities.order.input_schema.required.filter((f) => f in FIELDS);
  $("fields").replaceChildren(...wanted.flatMap((name) => {
    const { label, ...rest } = FIELDS[name];
    const input = Object.assign(document.createElement("input"), { id: `f-${name}`, name, required: true, ...rest });
    if (name === "pincode") input.value = link.pincode;
    return [Object.assign(document.createElement("label"), { htmlFor: input.id, textContent: label }), input];
  }));
  $("approve").textContent = `Place the order for ₹${priced.total}`;
  $("until").textContent = `Orders can't be cancelled from here. This link works once, until ${new Date(link.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
  $("order").hidden = false;
}

async function open() {
  const token = location.hash.slice(1);
  let link;
  try {
    link = await connector("/link/view", { token });
  } catch {
    return close("The connector didn't answer, so this order can't be shown. Nothing was ordered. Reload the page to try again.", "bad");
  }
  if (link.state !== "waiting") return close(CLOSED[link.state] || CLOSED.unknown, link.state === "approved" ? "" : "bad");

  let bound;
  let priced;
  try {
    // Opening the link is the buyer's OK to read this one shop. It must be a listed one.
    if (!(await Shops.list()).some((s) => s.origin === link.origin && !s.added)) return close(`That shop isn't in this site's directory. ${AGAIN}`, "bad");
    Shops.allowed.add(link.origin);
    bound = await Shops.bind(link.origin);
    if (bound.endpoints.order !== "direct") return close(`${bound.entry.name} doesn't take orders from this site. Nothing was ordered.`, "bad");
    priced = await ShopActions.price({ shop: link.origin, items: link.items, pincode: link.pincode }, { force: true });
  } catch (error) {
    return close(error.reasons ? `${link.shop} can't be used: ${error.reasons.join(" ")} Nothing was ordered.` : `The shop didn't answer. Nothing was ordered. Reload the page to try again.`, "bad");
  }
  if (!priced.ok) return close(priced.reason, "bad");
  const moved = (total) => `The total is now ₹${total}, not the ₹${link.total} your assistant told you. ${AGAIN}`;
  if (priced.total !== link.total) return close(moved(priced.total), "bad");
  const overLimit = spendingLimit.problem(priced.total);
  if (overLimit) return close(`${overLimit.replace("the visitor's", "your")} Nothing was ordered. You can change the limit on the assistant page of this site.`, "bad");

  show(link, bound, priced);
  say("Check the items, the shop and the total.");

  const busy = (on) => { for (const b of [$("approve"), $("decline")]) b.disabled = on; };
  const decide = async (decision) => {
    try {
      return await connector("/link/decide", { token, decision });
    } catch {
      return { state: "unclear" };
    }
  };

  $("decline").addEventListener("click", async () => {
    busy(true);
    const { ok, state } = await decide("declined");
    close(ok ? CLOSED.declined : CLOSED[state] || "Nothing was ordered. The connector didn't answer, so your assistant may still see this order as waiting.");
  });

  $("details").addEventListener("submit", async (event) => {
    event.preventDefault();
    if ($("approve").disabled) return;
    busy(true);
    say("Checking the price once more…");
    const typed = Object.fromEntries([...new FormData(event.target)].map(([k, v]) => [k, v.trim()]));
    const args = { shop: link.origin, items: link.items, ...typed, pincode: link.pincode };
    let proposal;
    try {
      proposal = await ShopActions.prepare(args);
    } catch {
      busy(false);
      return say("The shop didn't answer. Nothing was ordered. You can try again.", "bad");
    }
    if (proposal.refusal) return close(proposal.refusal, "bad");
    // The click was for the total on the screen, and for no other.
    if (proposal.total !== link.total) return close(moved(proposal.total), "bad");
    // From here the link is used up, whatever happens next. The shop takes each request_id
    // once, so even a repeated request can't order twice.
    const decision = await decide("approved");
    if (!decision.ok) return close(decision.state === "unclear" ? "The connector didn't answer, so the order was not sent. Nothing was ordered. Reload the page to see if the link still works." : CLOSED[decision.state] || CLOSED.unknown, "bad");
    say("Sending the order…");
    ShopActions.approve(args, { ...proposal, request_id: decision.request_id });
    try {
      const result = await ShopActions.order(args);
      if (!result.ok) return close(`${result.reason} This link is used up. ${AGAIN}`, "bad");
      close(`${bound.entry.name} has your order. Order number ${result.order_id}, total ₹${result.total}.${bound.contract.shop.demo === true ? " This is a demo: nothing is paid or delivered." : ""} You can close this page and go back to your assistant.`, "good", "Order placed");
    } catch (error) {
      close(error.message.replace("The visitor should", "Please").replace("the visitor", "you"), "bad", "Please check with the shop");
    }
  });
}

// A second link pasted over the first changes only the part after #, which doesn't reload.
addEventListener("hashchange", () => location.reload());
open();

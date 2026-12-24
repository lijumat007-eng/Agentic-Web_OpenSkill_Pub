// Where the buyer decides on an order that their own assistant prepared through the connector
// (connector/). The connector knows only the basket. This page checks the shop again, gets the
// shop's own quote, applies the spending limit, and sends the order from here straight to the
// shop. The buyer's name, phone and address go nowhere else.
import { Shops } from "./lifecycle/bind.js";
import { $, placed, plain, say, showOrder, typed } from "./order-form.js";
import { ShopActions } from "./site-actions.js";
import { spendingLimit } from "./spending-limit.js";

const CLOSED = {
  unknown: "This link isn't valid. It may have been cut off or changed, or it is more than a day old. Nothing was ordered.",
  expired: "This link has expired. Links work for 10 minutes. Nothing was ordered. Ask your assistant to prepare the order again.",
  declined: "You chose not to order. This link can't be used again.",
  approved: "This link was already used, and it works only once. To see what happened, ask your assistant about the order.",
};
const AGAIN = "Nothing was ordered. Ask your assistant to prepare it again.";

function close(text, kind = "", title = "") {
  $("order").hidden = true;
  // Another way to go on, but never next to an order that may have been placed.
  $("elsewhere").hidden = !text.includes("Nothing was ordered");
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
  if (!priced.ok) return close(`Nothing was ordered. ${plain(priced.reason)}${Shops.caught.get(link.origin) || ""}`, "bad");
  const moved = (total) => `The total is now ₹${total}, not the ₹${link.total} your assistant told you. ${AGAIN}`;
  if (priced.total !== link.total) return close(moved(priced.total), "bad");
  const overLimit = spendingLimit.problem(priced.total);
  if (overLimit) return close(`${plain(overLimit)} Nothing was ordered. You can change the limit on the assistant page of this site.`, "bad");

  showOrder(bound, priced, link.pincode, "your assistant");
  $("until").textContent = `Orders can't be cancelled from here. This link works once, until ${new Date(link.expires_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.`;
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
    const args = { shop: link.origin, items: link.items, pincode: link.pincode };
    const details = typed(event.target);
    let proposal;
    try {
      proposal = await ShopActions.prepare(args);
    } catch {
      busy(false);
      return say("The shop didn't answer. Nothing was ordered. You can try again.", "bad");
    }
    if (proposal.refusal) return close(`Nothing was ordered. ${plain(proposal.overLimit || proposal.refusal)}${Shops.caught.get(link.origin) || ""}`, "bad");
    // The click was for the total on the screen, and for no other.
    if (proposal.total !== link.total) return close(moved(proposal.total), "bad");
    // From here the link is used up, whatever happens next. The shop takes each request_id
    // once, so even a repeated request can't order twice.
    const decision = await decide("approved");
    if (!decision.ok) return close(decision.state === "unclear" ? "The connector didn't answer, so the order was not sent. Nothing was ordered. Reload the page to see if the link still works." : CLOSED[decision.state] || CLOSED.unknown, "bad");
    say("Sending the order…");
    ShopActions.approve(args, { ...proposal, request_id: decision.request_id }, details);
    try {
      const result = await ShopActions.order(args);
      if (!result.ok) return close(`${result.reason} This link is used up. ${AGAIN}`, "bad");
      close(`${placed(bound, result)} You can close this page and go back to your assistant.`, "good", "Order placed");
    } catch (error) {
      close(plain(error.message), "bad", "Please check with the shop");
    }
  });
}

// A second link pasted over the first changes only the part after #, which doesn't reload.
addEventListener("hashchange", () => location.reload());
open();

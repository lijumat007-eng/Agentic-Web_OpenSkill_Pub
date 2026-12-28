// The order as the buyer sees it before deciding, and the form for their details. The approval
// page, the page without AI and the agent's order box share it, so all three ask the same.
import { forPeople, offerText } from "./basket.js";
import { soonest } from "./lifecycle/rules.js";
// The title is what the browser says when the pattern doesn't fit.
const FIELDS = {
  customer_name: { label: "Name", autocomplete: "name", maxLength: 80, pattern: ".*\\p{L}.*", title: "Your name" },
  phone: { label: "Phone", autocomplete: "tel", type: "tel", maxLength: 15, pattern: "[+\\(]?[0-9](?:[ \\-\\(\\)]{0,2}[0-9]){9,14}", title: "10 to 15 digits, such as 9000000000" },
  email: { label: "Email", autocomplete: "email", type: "email", maxLength: 120 },
  address: { label: "Address", autocomplete: "street-address", maxLength: 300, pattern: "\\s*\\S.{3,}\\S\\s*", title: "House, street and place" },
  pincode: { label: "Pincode", readOnly: true },
  delivery_time: { label: "Delivery time", maxLength: 40 },
};
export const $ = (id) => document.getElementById(id);

/** The shared code words its reasons for an AI to pass on. Here the reader is the buyer. */
export const plain = (reason) => forPeople(reason)
  .replace(/^Nothing was ordered\. /, "")
  .replaceAll("The visitor should", "Please").replaceAll("The visitor", "You").replaceAll("the visitor's", "your").replaceAll("the visitor", "you");

export function say(text, kind = "", title = "") {
  $("status").textContent = text;
  $("status").dataset.kind = kind;
  if (title) $("title").textContent = title;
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

/**
 * The fields for what the shop's contract needs, as labels and inputs.
 *
 * :param known: What the buyer typed for an earlier order on this page.
 */
export function detailFields(bound, pincode, known = {}) {
  const wanted = bound.contract.capabilities.order.input_schema.required.filter((f) => f in FIELDS);
  return wanted.flatMap((name) => {
    const { label, ...rest } = FIELDS[name];
    const input = Object.assign(document.createElement("input"), { id: `f-${name}`, name, required: true, ...rest, value: (name === "pincode" ? pincode : known[name]) || "" });
    return [Object.assign(document.createElement("label"), { htmlFor: input.id, textContent: label }), input];
  });
}

/** Who gets the details. :param notTo: Who else might be thought to, such as "your assistant". */
export const privacy = (bound, notTo) => `These details go only to the shop, not to ${notTo}.${bound.contract.shop.demo === true ? " This is a demo shop: nothing is paid or delivered, so use made-up details." : ""}`;

/** The earliest delivery, as a sentence's end: "24 hours after ordering, at the earliest". */
export const comes = (bound) => (soonest(bound.contract.delivery) ? `${soonest(bound.contract.delivery)}, at the earliest` : "");

/**
 * Fill in the shop, the lines, the total and the empty form.
 *
 * :param priced: {lines, delivery_fee, total, agent_offer?}.
 * :param notTo: Who else might be thought to get the details, such as "your assistant".
 */
export function showOrder(bound, priced, pincode, notTo) {
  const { lines, delivery_fee, total } = priced;
  $("shop").textContent = bound.entry.name;
  $("origin").textContent = bound.entry.origin;
  $("lines").replaceChildren(...lines.map((l) => row(l.name, `₹${l.line_total}`, `${l.quantity} ${l.unit}${l.unit === "dozen" ? ` (${l.quantity * 12} pieces)` : ""} × ₹${l.unit_price}`)));
  $("sums").replaceChildren(row("Delivery", delivery_fee ? `₹${delivery_fee}` : "Free", comes(bound)), row("Total", `₹${total}`, offerText(priced)));
  $("privacy").textContent = privacy(bound, notTo);
  $("fields").replaceChildren(...detailFields(bound, pincode));
  $("approve").textContent = `Place the order for ₹${total}`;
  $("order").hidden = false;
}

/** What the buyer typed, without spaces around it. */
export const typed = (form) => Object.fromEntries([...form.querySelectorAll("input[name]")].map((i) => [i.name, i.value.trim()]));

/** The good news, from the shop's own confirmed answer. */
export const placed = (bound, { order_id, total }) => `${bound.entry.name} has your order. Order number ${order_id}, total ₹${total}.${bound.contract.shop.demo === true ? " This is a demo: nothing is paid or delivered." : ""}`;

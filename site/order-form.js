// The order as the buyer sees it before deciding, and the form for their details. Shared by the
// approval page and the page without AI, so both show and ask the same.
import { forPeople } from "./basket.js";
const FIELDS = {
  customer_name: { label: "Name", autocomplete: "name", minLength: 1, maxLength: 80 },
  phone: { label: "Phone", autocomplete: "tel", type: "tel", minLength: 10, maxLength: 15 },
  email: { label: "Email", autocomplete: "email", type: "email", minLength: 3, maxLength: 120 },
  address: { label: "Address", autocomplete: "street-address", minLength: 5, maxLength: 300 },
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
 * Fill in the shop, the lines, the total and the empty form.
 *
 * :param notTo: Who else might be thought to get the details, such as "your assistant".
 */
export function showOrder(bound, { lines, delivery_fee, total }, pincode, notTo) {
  $("shop").textContent = bound.entry.name;
  $("origin").textContent = bound.entry.origin;
  $("lines").replaceChildren(...lines.map((l) => row(l.name, `₹${l.line_total}`, `${l.quantity} ${l.unit}${l.unit === "dozen" ? ` (${l.quantity * 12} pieces)` : ""} × ₹${l.unit_price}`)));
  $("sums").replaceChildren(row("Delivery", delivery_fee ? `₹${delivery_fee}` : "Free"), row("Total", `₹${total}`));
  const demo = bound.contract.shop.demo === true;
  $("privacy").textContent = `These details go only to the shop, not to ${notTo}.${demo ? " This is a demo shop: nothing is paid or delivered, so use made-up details." : ""}`;
  const wanted = bound.contract.capabilities.order.input_schema.required.filter((f) => f in FIELDS);
  $("fields").replaceChildren(...wanted.flatMap((name) => {
    const { label, ...rest } = FIELDS[name];
    const input = Object.assign(document.createElement("input"), { id: `f-${name}`, name, required: true, ...rest });
    if (name === "pincode") input.value = pincode;
    return [Object.assign(document.createElement("label"), { htmlFor: input.id, textContent: label }), input];
  }));
  $("approve").textContent = `Place the order for ₹${total}`;
  $("order").hidden = false;
}

/** What the buyer typed, without spaces around it. */
export const typed = (form) => Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()]));

/** The good news, from the shop's own confirmed answer. */
export const placed = (bound, { order_id, total }) => `${bound.entry.name} has your order. Order number ${order_id}, total ₹${total}.${bound.contract.shop.demo === true ? " This is a demo: nothing is paid or delivered." : ""}`;

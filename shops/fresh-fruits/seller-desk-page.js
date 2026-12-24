// Keeps the order desk up to date. Everything a customer typed is put in as text, never HTML.
const TITLE = document.title;
const $ = (id) => document.getElementById(id);
const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
const STATUS = { received: "New", confirmed: "Accepted", out_for_delivery: "Out for delivery", delivered: "Delivered", rejected: "Declined", cancelled: "Cancelled" };
const ACTION = { confirmed: "Accept order", rejected: "Decline", out_for_delivery: "Send out for delivery", delivered: "Mark as delivered" };

const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const row = (left, right, className) => {
  const tr = el("tr", undefined, className);
  tr.append(el("td", left), el("td", right));
  return tr;
};
const amount = ({ quantity, unit }) => (unit === "dozen" ? `${quantity} dozen (${quantity * 12} pieces)` : `${quantity} ${unit === "piece" && quantity !== 1 ? "pieces" : unit}`);

let seen = null; // order numbers already shown; null until the first load
let drawn = "";

async function move(orderId, status, button) {
  button.disabled = true;
  try {
    await fetch("/seller/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ order_id: orderId, status }) });
    $("say").textContent = `Order ${orderId}: ${STATUS[status]}.`;
  } finally {
    button.disabled = false;
    await refresh();
    document.querySelector(`[data-id="${CSS.escape(orderId)}"] button`)?.focus();
  }
}

function ticket(order) {
  const li = el("li", undefined, "ticket");
  li.dataset.id = order.order_id;
  li.dataset.status = order.status;
  if (seen && !seen.has(order.order_id)) li.classList.add("new");
  const top = el("div", undefined, "top");
  const time = el("time", new Date(order.placed_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" }));
  time.dateTime = order.placed_at;
  top.append(el("h3", order.order_id), time, el("span", STATUS[order.status] || order.status, "status"));
  const table = el("table");
  const body = el("tbody");
  body.append(
    ...order.lines.map((l) => row(`${l.name}, ${amount(l)}`, rupees(l.line_total))),
    row("Delivery", order.delivery_fee ? rupees(order.delivery_fee) : "Free"),
    row("Total", rupees(order.total), "total"),
  );
  table.append(body);
  const to = el("div", undefined, "to");
  const { customer_name, phone, address, pincode } = order.contact;
  to.append(el("p", "Deliver to"), el("p", customer_name), el("p", address.includes(pincode) ? address : `${address}, ${pincode}`), el("p", phone));
  li.append(top, table, to);
  if (order.next.length) {
    const acts = el("div", undefined, "acts");
    for (const status of order.next) {
      const button = el("button", ACTION[status], status === "rejected" ? "plain" : "");
      button.type = "button";
      button.addEventListener("click", () => move(order.order_id, status, button));
      acts.append(button);
    }
    li.append(acts);
  }
  return li;
}

async function refresh() {
  let orders;
  try {
    ({ orders } = await (await fetch("/seller/orders.json", { cache: "no-store" })).json());
    $("lost").hidden = true;
  } catch {
    $("lost").hidden = false;
    return;
  }
  const now = JSON.stringify(orders);
  if (now === drawn) return;
  drawn = now;
  const added = seen ? orders.filter((o) => !seen.has(o.order_id)) : [];
  const count = (...s) => orders.filter((o) => s.includes(o.status)).length;
  const waiting = count("received");
  $("n-new").textContent = waiting;
  $("n-open").textContent = count("confirmed", "out_for_delivery");
  $("n-value").textContent = rupees(orders.filter((o) => o.status !== "rejected").reduce((sum, o) => sum + o.total, 0));
  $("empty").hidden = orders.length > 0;
  $("orders").replaceChildren(...orders.map(ticket));
  seen = new Set(orders.map((o) => o.order_id));
  document.title = `${waiting ? `(${waiting}) ` : ""}${TITLE}`;
  if (added.length) $("say").textContent = `New order ${added[0].order_id}, ${rupees(added[0].total)}.`;
}

await refresh();
setInterval(refresh, 2000);

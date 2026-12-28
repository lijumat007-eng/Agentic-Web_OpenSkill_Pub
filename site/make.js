// The page that makes a shop's contract. It only fills in the page: the files and the verdict come
// from shop-files.js. It contacts nothing, and a shop's words are only ever shown as text.
import { typedAddress } from "./added-shops.js";
import { BREAKS, CARD_PATH, CONTRACT_PATH, FIXES, broken, difference, judge, noAddress, published, samplePrice, shopFiles } from "./shop-files.js";

const $ = (id) => document.getElementById(id);
const element = (tag, props = {}, ...children) => {
  const made = Object.assign(document.createElement(tag), props);
  made.append(...children);
  return made;
};
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname) || location.hostname.endsWith(".localhost");
const LOCAL_SHOP = "http://localhost:8100";
// The agent that can reach a shop on the owner's computer: this page's, or else one started there.
const LOCAL_AGENT = LOCAL ? location.origin : "http://127.0.0.1:8084";
const FIELDS = ["name", "origin", "description", "areas", "fee", "free_over", "min_order", "max_order", "lead_time_hours"];
const MAX_PRODUCTS = 50;
const EXAMPLE = {
  name: "Periyar Fruits", origin: LOCAL ? LOCAL_SHOP : "https://periyar-fruits.example", description: "Small family fruit shop in Aluva.",
  areas: "683, 682", fee: "30", free_over: "800", min_order: "100", max_order: "4000", lead_time_hours: "6",
  products: [
    { name: "Shimla apples", unit: "kg", price: "195", step: "0.5", stock: "25" },
    { name: "Nendran bananas", unit: "dozen", price: "68", step: "1", stock: "30" },
    { name: "Pineapple", unit: "piece", price: "65", step: "1", stock: "20" },
  ],
};
const EMPTY = { ...Object.fromEntries(FIELDS.map((f) => [f, ""])), fee: "0", min_order: "0", lead_time_hours: "0", products: [{ name: "", unit: "kg", price: "", step: "1", stock: "" }] };
const RESULT = {
  ALLOW: ["good", "Accepted. A buyer's agent may use this shop."],
  REVIEW: ["", "The buyer is asked first, because something is unusual."],
  DENY: ["bad", "Refused. The agent sends this shop nothing about the buyer."],
};
let made = null; // {shop, catalog}: what the save buttons save. Null while it would be refused.
let nextRow = 0;

function addProduct({ name, unit, price, step, stock }) {
  const n = nextRow++;
  const field = (key, label, input) => element("div", {}, element("label", { htmlFor: `p${n}-${key}`, textContent: label }), Object.assign(input, { id: `p${n}-${key}` }));
  const amount = (value, props) => element("input", { type: "number", min: "0", max: "1000000", step: "any", value, ...props });
  const units = element("select", {}, ...["kg", "dozen", "piece"].map((u) => element("option", { value: u, textContent: u })));
  units.value = unit;
  const row = element("fieldset", { className: "product" },
    field("name", "Product", element("input", { value: name, required: true, maxLength: 80 })),
    field("unit", "Sold by", units),
    field("price", "Price for one (₹)", amount(price, { required: true })),
    field("step", "Smallest step", amount(step, { required: true, min: "0.001" })),
    field("stock", "In stock (optional)", amount(stock, {})),
    element("button", { type: "button", className: "second small remove", textContent: "Remove", onclick: () => { row.remove(); $("add").focus(); update(); } }));
  row.dataset.row = n;
  $("products").append(row);
  return row;
}

function fill(values) {
  for (const id of FIELDS) $(id).value = values[id];
  $("own-agent").checked = false;
  $("products").replaceChildren();
  values.products.forEach(addProduct);
  update();
}

function typedForm() {
  const read = (n) => Object.fromEntries(["name", "unit", "price", "step", "stock"].map((key) => [key, $(`p${n}-${key}`).value]));
  return { ...Object.fromEntries(FIELDS.map((id) => [id, $(id).value])), agent: $("own-agent").checked, products: [...$("products").children].map((row) => read(row.dataset.row)) };
}

const rupees = (n) => `₹${n}`;
const chosen = () => Object.keys(BREAKS).filter((id) => $(`break-${id}`).checked);
/** Change the text only when it is different, so a screen reader isn't told the same thing again. */
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

function showVerdict({ verdict, rules }, words) {
  const [kind, text] = RESULT[verdict];
  $("answer").dataset.kind = kind;
  setText($("answer"), words || text);
  $("reasons").replaceChildren(...rules.filter((r) => ["DENY", "REVIEW"].includes(r.verdict)).map((r) => element("li", {},
    element("strong", { textContent: r.title }), ...r.reasons.map((reason) => element("p", { className: "why", textContent: reason })),
    element("p", { textContent: `How to fix it: ${FIXES[r.id]}` }))));
  $("rules").replaceChildren(...rules.map((r) => element("li", { textContent: `${{ ALLOW: "✓", REVIEW: "!", DENY: "✗" }[r.verdict] || "–"} ${r.title}` })));
}

function showSeen(files, result, price) {
  const calls = files ? Object.entries(files.openapi.paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, { summary }]) => `${summary}: ${method.toUpperCase()} ${path}`)) : [];
  const row = (title, file, ...lines) => [element("dt", {}, title, element("small", { textContent: file })), ...lines.map((line) => element("dd", { textContent: line }))];
  $("seen").replaceChildren(...(files ? [
    ...row("Who is it?", "poppy.json, the Poppy standard", `${files.poppy.organization.name}, at ${files.poppy.organization.domain}`),
    ...row("What can I do there?", "openapi.json, the OpenAPI standard", ...calls),
    ...row("Is it safe?", "openskill-shop.json, our contract", RESULT[result.verdict][1]),
    ...(files.contract.agent ? row("Can I ask its agent?", "agent-card.json, the A2A standard", `Yes, for more than its usual largest order. It is told only the items and the pincode, and its offers hold for ${files.contract.agent.offer_minutes} minutes.`) : []),
    ...(price ? row("What would it cost?", "the agent's own sum", `${price.lines[0].quantity} ${price.lines[0].unit} ${price.lines[0].name}: ${rupees(price.subtotal)} + ${price.delivery_fee ? `${rupees(price.delivery_fee)} delivery` : "free delivery"} = ${rupees(price.total)}`) : []),
  ] : row("Nothing yet", "", "Your shop needs a web address first.")));
}

function showFiles(files, clean) {
  const open = new Set([...$("files").querySelectorAll("details[open]")].map((d) => d.dataset.name));
  const show = (name, now, before) => {
    const lines = difference(JSON.stringify(before, null, 2), JSON.stringify(now, null, 2));
    const changed = lines.filter((l) => l.change).length;
    const box = element("details", { open: open.has(name) }, element("summary", { textContent: `${name}${changed ? ` (${changed} ${changed === 1 ? "line" : "lines"} added or removed by your switches)` : ""}` }),
      element("pre", { tabIndex: 0 }, ...lines.map(({ line, change }) => (change ? element(change === "added" ? "ins" : "del", { textContent: `${change === "added" ? "+" : "-"} ${line}\n` }) : `  ${line}\n`))));
    box.dataset.name = name;
    return box;
  };
  $("files").replaceChildren(...(files ? [
    show(CONTRACT_PATH, files.contract, clean.contract), show("/.well-known/poppy.json", files.poppy, clean.poppy),
    show("/openapi.json", files.openapi, clean.openapi), show("/catalog.json", files.catalog, clean.catalog),
    ...(files.card ? [show(CARD_PATH, files.card, clean.card)] : []),
  ] : []));
}

function update() {
  const form = typedForm();
  const { origin, problem } = typedAddress(form.origin, { allowLoopback: LOCAL });
  const options = { allowLoopback: LOCAL };
  const own = shopFiles(form);
  const clean = origin && published(own, origin, [location.origin]);
  const honest = clean ? judge(clean, origin, location.origin, options) : noAddress(problem);
  const ids = chosen();
  const files = clean && broken(clean, ids);
  const result = files ? judge(files, origin, location.origin, options) : honest;
  const price = files && samplePrice(files);
  const before = clean && samplePrice(clean);
  // Said only when it is true for this shop: the words were accepted, and moved no price.
  const harmless = ids.includes("steer") && result.verdict === "ALLOW" && price && before && price.total === before.total;
  showVerdict(result, harmless && `Accepted, and this is an honest limit: the rules judge what a shop asks for, not its wording. An AI may read those words. They can't change the price (still ${rupees(price.total)} for the order below), your spending limit, or who clicks to order.`);
  showSeen(files, result, price);
  showFiles(files, clean);
  made = honest.verdict === "ALLOW" && !ids.length ? own : null;
  for (const id of ["save-shop", "save-catalog"]) $(id).disabled = !made;
  setText($("files-note"), made ? "Save these two. Our shop server makes everything below from them." : ids.length ? "Turn the switches off to save your files. A broken contract is only for looking at." : "You can save your files once a buyer's agent accepts the shop.");
  const here = origin?.startsWith("http://localhost:") ? origin : LOCAL_SHOP;
  setText($("command"), `node shops/fresh-fruits/serve-local.mjs --data "YOUR FOLDER" --port ${new URL(here).port || 80} --callers ${LOCAL_AGENT}`);
  setText($("where"), `Your shop is then at ${here}, on that computer only.`);
  setText($("online"), origin && here !== origin ? `To sell at ${origin}, put the same server online there. How: docs/contract-maker.md in the project.` : "To sell online, put the same server at your own web address. How: docs/contract-maker.md in the project.");
}

function save(name, content) {
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(content, null, 2)}\n`], { type: "application/json" }));
  element("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$("switches").append(...Object.entries(BREAKS).map(([id, { label }]) => element("li", {}, element("label", { className: "switch" }, element("input", { type: "checkbox", id: `break-${id}` }), label))));
let waiting;
$("form").addEventListener("input", () => { clearTimeout(waiting); waiting = setTimeout(update, 250); });
$("form").addEventListener("submit", (event) => event.preventDefault());
$("switches").addEventListener("change", update);
$("add").addEventListener("click", () => {
  if ($("products").children.length >= MAX_PRODUCTS) return;
  addProduct(EMPTY.products[0]).querySelector("input").focus();
  update();
});
$("clear").addEventListener("click", () => {
  for (const id of chosen()) $(`break-${id}`).checked = false;
  fill(EMPTY);
  $("name").focus();
});
$("save-shop").addEventListener("click", () => { update(); if (made) save("shop.json", made.shop); });
$("save-catalog").addEventListener("click", () => { update(); if (made) save("catalog.json", made.catalog); });
$("agent").href = LOCAL ? "./" : LOCAL_AGENT;
$("start-agent").hidden = LOCAL;
fill(EXAMPLE);

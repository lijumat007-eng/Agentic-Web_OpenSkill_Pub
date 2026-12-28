// The shop's page for people. It is built from the same catalogue and delivery rules the
// contract gives to agents, so the two can't disagree. It needs no script.
import { art } from "./art.js";
import { CARD_PATH, CONTRACT_PATH, contract } from "./standards.js";

export const esc = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const rupees = (n) => `₹${Number(n).toLocaleString("en-IN")}`;
// "8 kg", "1 dozen", "12 pieces"
const amount = (n, unit) => `${n} ${unit === "piece" && n !== 1 ? "pieces" : unit}`;

// Shared with the order desk, so both look like one shop.
export const STYLE = `
:root{--sign:#0d5238;--sign-deep:#083a27;--marigold:#ffc629;--chilli:#c8321a;--ink:#16271f;--soft:#51635a;--ground:#eef4ee;--card:#fff;--line:#d3dfd5}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--ground);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}
a{color:var(--sign)}
:focus-visible{outline:3px solid var(--chilli);outline-offset:3px}
.wrap{max-width:1120px;margin:0 auto;padding:0 20px}
.demo{background:var(--marigold);color:var(--ink);font-size:14px;font-weight:600;text-align:center;padding:6px 16px}
.sign{background:var(--sign);color:#fff}
.sign .wrap{display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:12px 32px;padding-top:26px;padding-bottom:22px}
.name{margin:0;font:700 clamp(34px,6vw,60px)/1 Bahnschrift,"Avenir Next Condensed","Arial Narrow",sans-serif;color:var(--marigold);letter-spacing:-.01em}
.sign p{margin:8px 0 0;font-size:18px}
.sign nav{display:flex;flex-wrap:wrap;gap:4px 20px}
.sign nav a{color:#fff;font-weight:600;text-underline-offset:4px;padding:6px 0}
.sign nav a:focus-visible{outline-color:var(--marigold)}
.awning{height:30px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='72' height='30'%3E%3Cpath d='M0 0h36v14a18 16 0 0 1-36 0z' fill='%23c8321a'/%3E%3Cpath d='M36 0h36v14a18 16 0 0 1-36 0z' fill='%23fff'/%3E%3C/svg%3E") repeat-x center top;filter:drop-shadow(0 3px 2px rgba(22,39,31,.22))}
h2{font:700 30px/1.15 Bahnschrift,"Avenir Next Condensed","Arial Narrow",sans-serif;margin:0}
footer{background:var(--sign-deep);color:#dbe8df;margin-top:56px;padding:26px 0;font-size:14px}
footer a{color:#fff}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important;scroll-behavior:auto!important}}`;

// Drawn here, like the fruit, so the page asks no other site for anything.
const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%230d5238'/%3E%3Ccircle cx='16' cy='18' r='9' fill='%23ffc629'/%3E%3Cpath d='M16 10c0-4 3-6 6-6 0 4-3 6-6 6z' fill='%23fff'/%3E%3C/svg%3E";

const PAGE_STYLE = `
.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:14px 32px;margin:34px 0 44px;padding:0}
.facts div{border-left:4px solid var(--marigold);padding-left:14px}
.facts dt{color:var(--soft);font-size:14px}
.facts dd{margin:0;font-weight:600}
.head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px 20px;margin-bottom:18px}
.head p{margin:0;color:var(--soft)}
.fruit{display:grid;grid-template-columns:repeat(auto-fill,minmax(225px,1fr));gap:20px;list-style:none;margin:0;padding:0}
.fruit li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px 18px;display:flex;flex-direction:column}
.fruit svg{width:132px;height:132px;display:block;margin:0 auto 10px}
.fruit h3{margin:0 0 10px;font-size:19px;line-height:1.25}
.tag{align-self:start;background:var(--marigold);border-radius:4px;padding:3px 12px 4px;font:700 27px/1.15 Bahnschrift,"Arial Narrow",sans-serif;transform:rotate(-1.5deg);font-variant-numeric:tabular-nums}
.tag small{font:600 14px "Segoe UI",system-ui,sans-serif}
.fruit p{margin:9px 0 0;font-size:15px}
.stock{color:var(--soft)}
.low{color:var(--chilli);font-weight:600}
.off svg{filter:grayscale(1);opacity:.45}
.off .tag{background:#e2e7e3;color:var(--soft)}
.terms{margin-top:56px;background:var(--card);border:1px solid var(--line);border-top:6px solid var(--sign);border-radius:14px;padding:30px}
.terms>p{max-width:68ch}
.terms dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:18px 48px;margin:22px 0}
.terms dt{font-weight:700}
.terms dd{margin:2px 0 0}
.file{background:var(--sign);border-radius:8px;color:#fff;display:inline-block;font-weight:600;padding:10px 18px;text-decoration:none}
.order{margin-top:56px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:30px;display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:24px 48px}
.order p{max-width:60ch}
.order ol{margin:0;padding-left:22px}
.order li{margin-bottom:8px}
.say{background:var(--ground);border-radius:10px;padding:14px 16px;font-size:17px}`;

function card(item, names, pictures = {}) {
  const bulk = item.tiers?.[0];
  const swaps = (item.substitutes || []).map((id) => names.get(id)).filter(Boolean);
  const stock = !item.available
    ? `<p class="low">${esc((item.unavailable_reason || "not available").replace(/^./, (c) => c.toUpperCase()))}</p>${swaps.length ? `<p>Try ${esc(swaps.join(" or "))} instead.</p>` : ""}`
    : item.stock === undefined ? "" : item.stock <= 10
      ? `<p class="low">Only ${esc(amount(item.stock, item.unit))} left</p>`
      : `<p class="stock">${esc(amount(item.stock, item.unit))} in stock</p>`;
  return `<li${item.available ? "" : ' class="off"'}>${art(pictures[item.id] || item.id)}<h3>${esc(item.name)}</h3>
<span class="tag">${rupees(item.price)} <small>per ${esc(item.unit)}</small></span>
${bulk ? `<p><strong>${rupees(bulk.price)} per ${esc(item.unit)}</strong> from ${esc(amount(bulk.min_quantity, item.unit))}</p>` : ""}${stock}</li>`;
}

// A contract's field names, as a customer would say them.
const DETAILS = { items: "the fruit you want", customer_name: "your name", phone: "phone number", address: "address", pincode: "pincode" };

/** The contract in plain words, read from the contract itself, with the real file one click away. */
function terms(shop, items) {
  const { capabilities, adviser, agent } = contract(shop, "", []);
  const needed = capabilities.order.data_received.map((field) => DETAILS[field] || field);
  const rows = [
    ["What we sell", `${items.filter((i) => i.available).length} kinds of fruit, with today’s price and stock for each.`],
    ["What your assistant can do here", "Read our prices, ask what a basket costs with delivery, send an order you approved, and check on it."],
    ["What we need for an order", `${needed.slice(0, -1).join(", ")} and ${needed.at(-1)}. Nothing else: no PIN, password or card details.`.replace(/^./, (c) => c.toUpperCase())],
    ["The price you approve is the price", "If our total is any different, we refuse the order instead of charging more."],
    ...(adviser ? [["Our own adviser", `${adviser.about} It runs on your assistant’s AI, and gets no personal details.`]] : []),
    ...(agent ? [["Our own agent, for bulk orders", `Want more than our usual largest amount? Your assistant can ask our agent. It runs on our server, asks only for the items and the pincode, and never goes above our price list. Its offer holds for ${agent.offer_minutes} minutes.`]] : []),
  ];
  return `<section id="contract" class="terms" aria-labelledby="contract-h"><h2 id="contract-h">Our shop contract</h2>
<p>We don’t run an AI. We publish this contract, and your own assistant checks it before it buys from us.</p>
<dl>${rows.map(([title, text]) => `<div><dt>${esc(title)}</dt><dd>${esc(text)}</dd></div>`).join("\n")}</dl>
<p><a class="file" href="${CONTRACT_PATH}">See the contract file</a></p>
<p>For other assistants, in open standards: <a href="/.well-known/poppy.json">who we are</a> (Poppy) and <a href="/openapi.json">what can be called</a> (OpenAPI)${agent ? `, and <a href="${CARD_PATH}">how to reach our agent</a> (A2A)` : ""}.</p></section>`;
}

/**
 * The shop's front page.
 *
 * :param shop: shop.json: the name, delivery rules and page texts. Our own file, not input.
 * :param items: Catalogue items, as agents get them.
 * :param desk: Show a link to the order desk (only when the shop runs on this computer).
 * :param callers: Buyer sites that may order here, as in the contract. The first one is offered
 *   to people who have no assistant of their own.
 * :return: HTML.
 */
export function storefront(shop, items, { desk = false, callers = [] } = {}) {
  const { name, delivery, page = {} } = shop;
  const colors = Object.entries(page.colors || {}).map(([key, value]) => `--${key}:${value}`).join(";");
  const names = new Map(items.map((i) => [i.id, i.name]));
  const shelf = [...items].sort((a, b) => Number(b.available) - Number(a.available));
  const buyer = callers.find((c) => /^https?:\/\//.test(c));
  const hours = delivery.lead_time_hours;
  const soon = hours ? `${hours} ${hours === 1 ? "hour" : "hours"} after ordering` : "";
  const areas = delivery.areas.map((a) => a.pincode_prefix).join(", ");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)}</title><meta name="description" content="Fruit delivered${page.place ? ` across ${esc(page.place)}` : ""}. A demo shop."><link rel="icon" href="${ICON}"><style>${STYLE}${PAGE_STYLE}${colors ? `:root{${colors}}` : ""}</style></head>
<body><div class="demo">Demo shop. Nothing is charged and nothing is delivered.</div>
<header class="sign"><div class="wrap"><div><h1 class="name">${esc(name)}</h1><p><span lang="ml">പഴങ്ങൾ</span> &nbsp;${esc(page.tagline || "Fresh fruit, delivered")}</p></div>
<nav aria-label="Shop"><a href="#fruit">Fruit</a><a href="#contract">Our shop contract</a><a href="#order">How to order</a><a href="#contact">Contact</a>${desk ? '<a href="/seller">Order desk</a>' : ""}</nav></div></header><div class="awning"></div>
<main class="wrap"><dl class="facts">
<div><dt>Delivery</dt><dd>${rupees(delivery.fee)}${delivery.free_over === undefined ? "" : `, free from ${rupees(delivery.free_over)}`}</dd></div>
<div><dt>Where we deliver</dt><dd>${page.place ? `${esc(page.place)}, pincodes` : "Pincodes"} starting ${esc(areas)}</dd></div>
<div><dt>Smallest order</dt><dd>${rupees(delivery.min_order)} of fruit</dd></div>${delivery.max_order ? `
<div><dt>Largest order</dt><dd>${rupees(delivery.max_order)} of fruit</dd></div>` : ""}${soon ? `
<div><dt>Earliest delivery</dt><dd>${esc(soon)}</dd></div>` : ""}</dl>
<section id="fruit" aria-labelledby="fruit-h"><div class="head"><h2 id="fruit-h">Today’s fruit</h2><p>${items.filter((i) => i.available).length} kinds available</p></div>
<ul class="fruit">${shelf.map((i) => card(i, names, page.pictures)).join("\n")}</ul></section>
${terms(shop, items)}
<section id="order" class="order" aria-labelledby="order-h"><div><h2 id="order-h">Order through your shopping assistant</h2>
<p>Tell your own assistant what you want. It reads our prices, shows you the full order, and sends it to us only when you say yes.</p>${page.example ? `<p class="say">“${esc(page.example)}”</p>` : ""}${buyer ? `
<p>No assistant of your own? <a href="${esc(buyer)}/">Order through OpenSkill</a>. It is the buyer site our contract allows.</p>` : ""}</div>
<ol><li>Your assistant checks <a href="#contract">our shop contract</a>.</li><li>We quote the price, with delivery.</li><li>You type where it should go, and approve the order.</li><li>We give you an order number to follow it.</li></ol></section>
<section id="contact" class="order" aria-labelledby="contact-h"><div><h2 id="contact-h">Contact</h2>
<p>This is a demo shop, so there is no phone number and nobody answers. A real shop puts its phone number and opening hours here, because its contract sends buyers to this page when an order needs a person.</p></div></section></main>
<footer><div class="wrap">${esc(name)} is a demo shop for the OpenSkill project. It has no staff, takes no payment and delivers nothing.</div></footer></body></html>`;
}

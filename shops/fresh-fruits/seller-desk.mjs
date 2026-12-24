// The seller's order desk, for demos on this computer only. It shows customers' details and
// has no login, so it is not among the files scripts/build.mjs uploads, and only
// serve-local.mjs, which listens on loopback, uses it. Everything is in memory: it is gone
// when the shop stops.
import { readFileSync } from "node:fs";
import { STYLE, esc } from "./storefront.js";

const SCRIPT = readFileSync(new URL("./seller-desk-page.js", import.meta.url));
// What the seller may do next from each status. Names are the contract's (§5.4).
export const NEXT = { received: ["confirmed", "rejected"], confirmed: ["out_for_delivery"], out_for_delivery: ["delivered"] };

const page = (name) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Order desk, ${name}</title>
<style>${STYLE}
.sign .name{font-size:34px}
.sums{display:flex;flex-wrap:wrap;gap:12px 40px;margin:28px 0}
.sums div{display:flex;flex-direction:column-reverse}
.sums dt{color:var(--soft);font-size:14px}
.sums dd{margin:0;font:700 34px/1.1 Bahnschrift,"Arial Narrow",sans-serif;font-variant-numeric:tabular-nums}
#empty{background:var(--card);border:2px dashed var(--line);border-radius:14px;padding:44px 24px;text-align:center}
#lost{background:#fff;border:2px solid var(--chilli);border-radius:10px;color:var(--chilli);font-weight:600;padding:10px 16px}
#orders{display:grid;gap:18px;list-style:none;margin:0;padding:0}
.ticket{background:var(--card);border:1px solid var(--line);border-left:8px solid var(--line);border-radius:12px;padding:18px 22px;display:grid;grid-template-columns:minmax(0,3fr) minmax(0,2fr);gap:14px 36px}
.ticket[data-status=received]{border-left-color:var(--marigold)}
.ticket[data-status=confirmed],.ticket[data-status=out_for_delivery]{border-left-color:var(--sign)}
.ticket[data-status=rejected]{border-left-color:var(--chilli)}
.ticket.new{animation:arrive 2.4s ease-out}
@keyframes arrive{from{background:#ffe9a6}to{background:var(--card)}}
.top{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 16px}
.top h3{margin:0;font-size:20px}
.top time{color:var(--soft);font-size:14px}
.status{margin-left:auto;font-weight:700}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
td{padding:5px 0;vertical-align:top}
td+td{text-align:right;padding-left:12px;white-space:nowrap}
tr.total td{border-top:2px solid var(--ink);font-weight:700;padding-top:8px}
.to p{margin:0 0 4px;overflow-wrap:anywhere}
.to p:first-child{color:var(--soft);font-size:14px}
.acts{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:10px}
button{font:600 16px "Segoe UI",system-ui,sans-serif;border-radius:8px;padding:10px 18px;cursor:pointer;border:2px solid var(--sign);background:var(--sign);color:#fff}
button:hover{background:var(--sign-deep)}
button.plain{background:#fff;color:var(--chilli);border-color:var(--chilli)}
button.plain:hover{background:#fdf0ed}
button:disabled{opacity:.5;cursor:default}
.hide{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
[hidden]{display:none!important}
@media (max-width:640px){.ticket{grid-template-columns:minmax(0,1fr)}}
</style></head><body><div class="demo">Demo shop, on this computer only. Orders disappear when the shop is stopped.</div>
<header class="sign"><div class="wrap"><div><h1 class="name">Order desk</h1><p>${name}</p></div><nav aria-label="Shop"><a href="/">Shop front</a></nav></div></header><div class="awning"></div>
<main class="wrap"><dl class="sums"><div><dt>New orders</dt><dd id="n-new">0</dd></div><div><dt>Being prepared or delivered</dt><dd id="n-open">0</dd></div><div><dt>Order value, without declined</dt><dd id="n-value">₹0</dd></div></dl>
<p id="lost" role="alert" hidden>The shop isn’t answering. This page will catch up when it’s back.</p>
<div class="hide" id="say" role="status"></div>
<div id="empty"><h2>No orders yet</h2><p>New orders appear here by themselves. Leave this page open.</p></div>
<h2 class="hide">Orders, newest first</h2><ul id="orders"></ul></main>
<script type="module" src="/seller/desk.js"></script></body></html>`;

/**
 * The order desk for one running shop.
 *
 * :param origin: The shop's own origin on this computer.
 * :param name: The shop's name.
 * :return: {onOrder, handle}: give onOrder to the worker, and let handle answer /seller first.
 */
export function sellerDesk(origin, name = "Fresh Fruits Kochi") {
  const tickets = new Map(); // order_id -> {order, contact}; order is the shop's own record
  const host = new URL(origin).host;
  const send = (res, status, type, body) => {
    res.writeHead(status, {
      "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    res.end(body);
  };
  const json = (res, status, value) => send(res, status, "application/json", JSON.stringify(value));

  return {
    onOrder: (order, contact) => tickets.set(order.order_id, { order, contact }),

    /** Answer /seller addresses. :return: False when the address is not the desk's. */
    async handle(req, res, body) {
      const path = req.url.split("?")[0];
      if (path !== "/seller" && !path.startsWith("/seller/")) return false;
      // Another website in this browser must not read or change orders: it can't have our
      // Host (so a renamed domain fails), and it gets no CORS header.
      if (req.headers.host !== host) { json(res, 403, { error: "Open the order desk at its own address." }); return true; }
      if (req.method === "GET" && path === "/seller") send(res, 200, "text/html; charset=utf-8", page(esc(name)));
      else if (req.method === "GET" && path === "/seller/desk.js") send(res, 200, "text/javascript; charset=utf-8", SCRIPT);
      else if (req.method === "GET" && path === "/seller/orders.json") {
        json(res, 200, { orders: [...tickets.values()].reverse().map(({ order, contact }) => ({ ...order, contact, next: NEXT[order.status] || [] })) });
      } else if (req.method === "POST" && path === "/seller/status") {
        if (req.headers.origin !== origin) { json(res, 403, { error: "Only the order desk may do this." }); return true; }
        let input = {};
        try { input = JSON.parse(body); } catch { /* refused below */ }
        const order = tickets.get(input?.order_id)?.order;
        if (!order || !(NEXT[order.status] || []).includes(input.status)) { json(res, 409, { error: "That order can't move to that status." }); return true; }
        // The shop's own record, so /order-status (and the buyer's assistant) sees it too.
        order.status = input.status;
        order.updated_at = new Date().toISOString();
        json(res, 200, { ok: true });
      } else json(res, 404, { error: "Not found" });
      return true;
    },
  };
}

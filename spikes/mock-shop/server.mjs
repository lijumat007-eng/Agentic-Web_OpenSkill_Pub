// Phase 1 spike: a fake fruit shop on its own origin (http://localhost:8090).
// It plays a small shop that publishes a contract-style catalogue and an order endpoint,
// with CORS, and runs no AI. It logs, for every request, whether a Cookie or an
// Authorization header arrived, to prove the buyer's key never reaches the shop.
//
// Run:  node spikes/mock-shop/server.mjs
// Uses only Node's standard library.
import http from "node:http";
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const PORT = 8090;
// The one buyer origin allowed to place orders (the spike agent site).
const ORDER_CALLERS = ["http://127.0.0.1:8084"];
const LOG_FILE = join(dirname(fileURLToPath(import.meta.url)), "requests.jsonl");

const SHOP = {
  name: "Fresh Fruits Kochi (demo)",
  currency: "INR",
  delivery_fee: 40,
  free_delivery_over: 1000,
  serves_pincodes_starting: ["682"],
};

// Unit is how the item is sold; step is the smallest amount you can order.
const CATALOG = [
  { id: "apple-shimla", name: "Shimla apples", unit: "kg", step: 0.5, price: 220, stock: 40, in_season: true },
  { id: "banana-nendran", name: "Nendran bananas", unit: "dozen", step: 1, price: 70, stock: 25, in_season: true },
  { id: "mango-alphonso", name: "Alphonso mangoes", unit: "kg", step: 0.5, price: 450, stock: 0, in_season: false },
  { id: "orange-nagpur", name: "Nagpur oranges", unit: "kg", step: 0.5, price: 120, stock: 30, in_season: true },
  { id: "grapes-green", name: "Green grapes", unit: "kg", step: 0.5, price: 140, stock: 15, in_season: true },
  { id: "papaya", name: "Papaya", unit: "piece", step: 1, price: 60, stock: 12, in_season: true },
  { id: "pineapple", name: "Pineapple", unit: "piece", step: 1, price: 80, stock: 10, in_season: true },
];

const orders = new Map();
let nextOrder = 1001;

function log(req, status) {
  const entry = {
    time: new Date().toISOString(),
    method: req.method,
    path: req.url,
    origin: req.headers.origin || null,
    status,
    cookie_sent: Boolean(req.headers.cookie),
    authorization_sent: Boolean(req.headers.authorization),
  };
  appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n");
  console.log(JSON.stringify(entry));
}

function send(req, res, status, body, cors) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors });
  res.end(JSON.stringify(body));
  log(req, status);
}

// Public reads: any origin, never with credentials.
const PUBLIC_CORS = { "Access-Control-Allow-Origin": "*" };

// Orders: only exact buyer origins, never "*".
function orderCors(req) {
  const origin = req.headers.origin;
  if (!ORDER_CALLERS.includes(origin)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => {
      data += chunk;
      if (data.length > 20000) reject(new Error("Body too large"));
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

// Checks an order the same way for every caller. Returns {ok:false, reason} or the priced order.
function priceOrder(input) {
  if (!input || !Array.isArray(input.items) || input.items.length === 0 || input.items.length > 20) {
    return { ok: false, reason: "Give 1 to 20 items." };
  }
  if (typeof input.customerName !== "string" || !input.customerName.trim() || input.customerName.length > 80) {
    return { ok: false, reason: "Give the customer's name (at most 80 characters)." };
  }
  const lines = [];
  for (const item of input.items) {
    const product = CATALOG.find(p => p.id === item.id);
    if (!product) return { ok: false, reason: `Unknown item id: ${item.id}.` };
    const qty = Number(item.quantity);
    if (!(qty > 0) || Math.abs(qty / product.step - Math.round(qty / product.step)) > 1e-9) {
      return { ok: false, reason: `${product.name} is sold in steps of ${product.step} ${product.unit}.` };
    }
    if (!product.in_season || product.stock < qty) {
      return { ok: false, reason: `${product.name} is not available in that quantity (in stock: ${product.stock} ${product.unit}).` };
    }
    lines.push({ id: product.id, name: product.name, quantity: qty, unit: product.unit, unit_price: product.price, line_total: qty * product.price });
  }
  const subtotal = lines.reduce((sum, l) => sum + l.line_total, 0);
  const delivery = subtotal >= SHOP.free_delivery_over ? 0 : SHOP.delivery_fee;
  return { ok: true, lines, subtotal, delivery_fee: delivery, total: subtotal + delivery, currency: SHOP.currency };
}

async function handle(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (req.method === "GET" && url.pathname === "/catalog.json") {
    return send(req, res, 200, { shop: SHOP, items: CATALOG, as_of: new Date().toISOString() }, PUBLIC_CORS);
  }
  if (url.pathname === "/order") {
    const cors = orderCors(req);
    if (req.method === "OPTIONS") return send(req, res, 204, {}, cors);
    if (req.method === "POST") {
      if (!cors["Access-Control-Allow-Origin"]) return send(req, res, 403, { ok: false, reason: "Caller origin not allowed." }, cors);
      let input;
      try {
        input = JSON.parse(await readBody(req));
      } catch {
        return send(req, res, 400, { ok: false, reason: "Body must be JSON." }, cors);
      }
      const priced = priceOrder(input);
      if (!priced.ok) return send(req, res, 200, priced, cors);
      const orderId = `FFK-${nextOrder++}`;
      const order = { ok: true, orderId, status: "received (demo, nothing will be delivered)", customerName: input.customerName.trim(), ...priced };
      orders.set(orderId, order);
      return send(req, res, 200, order, cors);
    }
  }
  return send(req, res, 404, { ok: false, reason: "Not found." }, PUBLIC_CORS);
}

// "localhost" can resolve to IPv4 or IPv6; listen on both loopback addresses only.
for (const host of ["127.0.0.1", "::1"]) {
  http.createServer((req, res) => {
    handle(req, res).catch(error => {
      console.error(error);
      if (!res.headersSent) send(req, res, 500, { ok: false, reason: "Shop error." }, PUBLIC_CORS);
    });
  }).listen(PORT, host, () => console.log(`Mock fruit shop on http://localhost:${PORT} (${host})`));
}

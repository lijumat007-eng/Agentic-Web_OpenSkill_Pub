// Runs a demo shop on Google Cloud Run. Settings (environment variables):
//   PUBLIC_ORIGIN      this shop's own address, e.g. https://fresh-fruits-123.asia-south1.run.app
//   CALLERS            agent sites allowed to order, comma-separated
//   FIRESTORE_PROJECT  project whose Firestore keeps the orders
//   PORT               set by Cloud Run
import http from "node:http";
import { pathToFileURL } from "node:url";
import { firestoreStore } from "./firestore.mjs";
import { limiter } from "./limiter.js";
import { AGENT_PATH } from "./standards.js";
import worker, { KEEP_SECONDS } from "./worker.js";

export { limiter };

const MAX_BODY = 20000;
// An offer from the shop's own agent is kept in the store, like an order.
const PER_MINUTE = { visitor: 120, visitorOrders: 10, allOrders: 60, visitorOffers: 20, allOffers: 60 };

/**
 * The shop's web server.
 *
 * :param origin: The shop's public origin. The Host header is never trusted for this.
 * :param callers: Comma-separated agent origins allowed to order.
 * :param db: Order store, see firestore.mjs.
 * :param shop: What answers the requests: this shop, unless another one is given.
 * :return: An http.Server that is not listening yet.
 */
export function shopServer({ origin, callers, db, shop = worker }) {
  if (new URL(origin).origin !== origin) throw new Error("PUBLIC_ORIGIN must be a plain origin, such as https://shop.example");
  const over = limiter();
  return http.createServer(async (req, res) => {
    const refuse = (status, reason) => {
      res.writeHead(status, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store", Connection: "close" });
      res.end(JSON.stringify({ ok: false, code: status === 429 ? "busy" : "invalid_input", reason }));
    };
    try {
      // Cloud Run adds the real caller's address last; anything before it can be made up.
      const visitor = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").at(-1).trim();
      const posted = req.method === "POST" && req.url.split("?")[0];
      const ordering = posted === "/order";
      const asking = posted === AGENT_PATH;
      if (over(`v ${visitor}`, PER_MINUTE.visitor) || (ordering && (over(`o ${visitor}`, PER_MINUTE.visitorOrders) || over("orders", PER_MINUTE.allOrders)))
        || (asking && (over(`a ${visitor}`, PER_MINUTE.visitorOffers) || over("offers", PER_MINUTE.allOffers)))) {
        return refuse(429, "Too many requests. Try again in a minute.");
      }
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) return refuse(413, "The body must be JSON under 20 KB.");
        chunks.push(chunk);
      }
      // "//evil.example/x" would replace the origin, so join the text instead of resolving it.
      if (!/^\/(?!\/)/.test(req.url)) return refuse(400, "Bad address.");
      const request = new Request(origin + req.url, {
        method: req.method,
        headers: Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
        body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
      });
      const response = await shop.fetch(request, { CALLERS: callers, DB: db });
      res.writeHead(response.status, { ...Object.fromEntries(response.headers), "Strict-Transport-Security": "max-age=31536000" });
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      console.error(error.message);
      if (res.headersSent) res.end(); else refuse(400, "Bad request.");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { PUBLIC_ORIGIN, CALLERS, FIRESTORE_PROJECT, PORT = "8080" } = process.env;
  // Fail at start, not at the first order.
  for (const [name, value] of Object.entries({ PUBLIC_ORIGIN, CALLERS, FIRESTORE_PROJECT })) {
    if (!value) throw new Error(`${name} is not set.`);
  }
  const db = firestoreStore({ project: FIRESTORE_PROJECT, keepSeconds: KEEP_SECONDS });
  shopServer({ origin: PUBLIC_ORIGIN, callers: CALLERS, db }).listen(Number(PORT), () => console.log(`Shop on ${PUBLIC_ORIGIN}`));
}

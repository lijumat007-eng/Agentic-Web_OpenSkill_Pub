// Runs the Fresh Fruits shop, or one of your own, on this computer, on loopback only, for development.
//   node shops/fresh-fruits/serve-local.mjs [--port 8090] [--callers http://127.0.0.1:8080] [--data FOLDER]
// People can open http://localhost:8090 (shop front) and /seller (order desk).
//   --data FOLDER runs your own shop instead: the folder holds the shop.json and catalog.json
//   saved from the page that makes a contract (site/make.html), and, if your shop has its own
//   agent, a private.json like the one in shops/harbour-fruits.
// It calls nothing on the internet.
import http from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sellerDesk } from "./seller-desk.mjs";
import freshFruits, { makeShop } from "./worker.js";

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : fallback;
};

/**
 * Start the shop.
 *
 * :param port: Port on localhost.
 * :param callers: Comma-separated buyer origins allowed to order.
 * :param data: Folder with another shop's shop.json, catalog.json and, optionally, private.json.
 * :param onRequest: Optional callback with {method, path, origin, status, cookie_sent, authorization_sent}.
 * :return: The two servers (IPv4 and IPv6 loopback).
 */
export function startShop({ port = 8090, callers = "http://127.0.0.1:8080", data, onRequest = () => {} } = {}) {
  const read = (name) => JSON.parse(readFileSync(join(data, name), "utf8"));
  const own = data && read("shop.json");
  const worker = own ? makeShop(own, read("catalog.json"), existsSync(join(data, "private.json")) ? read("private.json") : {}) : freshFruits;
  const desk = sellerDesk(`http://localhost:${port}`, own?.name);
  const env = { CALLERS: callers, onOrder: desk.onOrder };
  return ["127.0.0.1", "::1"].map((host) => http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (await desk.handle(req, res, Buffer.concat(chunks).toString("utf8"))) return;
    const request = new Request(`http://localhost:${port}${req.url}`, {
      method: req.method,
      headers: Object.entries(req.headers).filter(([, v]) => typeof v === "string"),
      body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks),
    });
    const response = await worker.fetch(request, env);
    onRequest({ method: req.method, path: req.url.split("?")[0], origin: req.headers.origin || null, status: response.status, cookie_sent: Boolean(req.headers.cookie), authorization_sent: Boolean(req.headers.authorization) });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  }).listen(port, host));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(arg("--port", 8090));
  startShop({ port, callers: arg("--callers", "http://127.0.0.1:8080"), data: arg("--data"), onRequest: (r) => console.log(JSON.stringify(r)) });
  console.log(`${arg("--data") ? "Your shop" : "Fresh Fruits"} on http://localhost:${port}`);
}

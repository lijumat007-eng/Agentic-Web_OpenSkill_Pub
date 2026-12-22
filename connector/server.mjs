// The connector: lets the buyer's own assistant use our shops. It has two callers.
//   POST /mcp          the assistant, by the Model Context Protocol
//   POST /link/view    our approval page, for the basket behind a link
//   POST /link/decide  our approval page, once, when the buyer clicks
// It never places an order and never sees a name, phone or address: our page sends those from
// the buyer's browser straight to the shop. Links travel in bodies, so no log holds one.
// Settings on Cloud Run: PAGE_ORIGIN, FIRESTORE_PROJECT, PORT.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { firestoreStore } from "../shops/fresh-fruits/firestore.mjs";
import { limiter } from "../shops/fresh-fruits/limiter.js";
import { KEEP_SECONDS, Links } from "./links.mjs";
import { mcp } from "./mcp.mjs";
import { openShops } from "./shops.mjs";
import { INSTRUCTIONS, connectorTools } from "./tools.mjs";

const MAX_BODY = 20000;
const PER_MINUTE = { caller: 120, all: 600, prepared: 30 };

/**
 * :param page: Our page's origin, where links are opened.
 * :param directory: The curated shops.
 * :param db: Where links are kept.
 * :return: An http.Server that is not listening yet.
 */
export async function connectorServer({ page, directory, db, now }) {
  if (new URL(page).origin !== page) throw new Error("PAGE_ORIGIN must be a plain origin, such as https://agent.example");
  const over = limiter();
  const links = new Links(db, now);
  const tools = connectorTools({ shops: await openShops({ page, directory }), links, page, allowPrepare: () => !over("prepared", PER_MINUTE.prepared) });
  const answer = mcp({ info: { name: "openskill-connector", title: "OpenSkill shops", version: "0.1.0" }, instructions: INSTRUCTIONS, tools });

  return http.createServer(async (req, res) => {
    const path = req.url.split("?")[0];
    const { origin } = req.headers;
    const reply = (status, body, headers = {}) => {
      res.writeHead(status, { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Strict-Transport-Security": "max-age=31536000", ...(body ? { "Content-Type": "application/json" } : {}), ...headers });
      res.end(body ? JSON.stringify(body) : undefined);
    };
    try {
      const forPage = path === "/link/view" || path === "/link/decide";
      const cors = forPage ? { "Access-Control-Allow-Origin": page, Vary: "Origin" } : {};
      if (!forPage && path !== "/mcp") return reply(404, { error: "Not found" });
      // A browser always says which site a request is from. Assistants' servers say nothing.
      if (origin ? origin !== page : forPage) return reply(403, { error: "Not allowed from this site" });
      if (forPage && req.method === "OPTIONS") return reply(204, null, { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "content-type", "Access-Control-Max-Age": "600" });
      if (req.method !== "POST") return reply(405, { error: "Use POST" }, { ...cors, Allow: "POST" });
      const caller = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress).split(",").at(-1).trim();
      if (over(`c ${caller}`, PER_MINUTE.caller) || over("all", PER_MINUTE.all)) return reply(429, { error: "Too many requests. Try again in a minute." }, cors);
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > MAX_BODY) return reply(413, { error: "Too large" }, { ...cors, Connection: "close" });
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch {
        return reply(400, forPage ? { error: "Not JSON" } : { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" } }, cors);
      }
      if (!forPage) {
        const { status, body } = await answer(input, (name) => req.headers[name]);
        return reply(status, body);
      }
      const token = String(input?.token);
      if (path === "/link/decide") return reply(200, await links.decide(token, input.decision), cors);
      const { state, link } = await links.read(token);
      const { request_id, ...shown } = link || {}; // given out only by the one approval
      return reply(200, { state, ...shown }, cors);
    } catch (error) {
      console.error(error.message);
      if (res.headersSent) res.end(); else reply(500, { error: "Something went wrong" });
    }
  });
}

/** Start on Cloud Run. */
export async function main() {
  const { PAGE_ORIGIN, FIRESTORE_PROJECT, PORT = "8080" } = process.env;
  for (const [name, value] of Object.entries({ PAGE_ORIGIN, FIRESTORE_PROJECT })) if (!value) throw new Error(`${name} is not set.`);
  const { shops } = JSON.parse(await readFile(new URL("directory.json", import.meta.url), "utf8"));
  const db = firestoreStore({ project: FIRESTORE_PROJECT, keepSeconds: KEEP_SECONDS, collection: "approval_links" });
  (await connectorServer({ page: PAGE_ORIGIN, directory: shops, db })).listen(Number(PORT), () => console.log(`Connector on port ${PORT}`));
}

// Runs Shady Fruit on Google Cloud Run, on the demo shops' own server. It has no order store,
// because it takes no orders. Settings (environment variables):
//   PUBLIC_ORIGIN  this shop's own address
//   CALLERS        agent sites named in its contract, comma-separated
//   PORT           set by Cloud Run
import { shopServer } from "../fresh-fruits/server.mjs";
import shady from "./worker.js";

const { PUBLIC_ORIGIN, CALLERS, PORT = "8080" } = process.env;
for (const [name, value] of Object.entries({ PUBLIC_ORIGIN, CALLERS })) if (!value) throw new Error(`${name} is not set.`);
shopServer({ origin: PUBLIC_ORIGIN, callers: CALLERS, db: null, shop: shady }).listen(Number(PORT), () => console.log(`Shop on ${PUBLIC_ORIGIN}`));

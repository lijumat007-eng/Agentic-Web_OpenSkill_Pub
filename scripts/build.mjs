// Builds the folders that get uploaded: dist/site, dist/shop and, when their addresses are
// given, dist/harbour, dist/shady, dist/nila and dist/connector. Only what is copied here ever leaves the repo, so notes
// and drafts can't be uploaded by mistake.
//   node scripts/build.mjs --shop https://fresh-fruits-123.asia-south1.run.app [--harbour https://...] [--shady https://...] [--nila https://...] [--connector https://...]
// It calls nothing on the internet.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addressProblem } from "../site/lifecycle/validate.js";
import { AI_PROVIDERS, withAllowlist } from "./csp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOP_FILES = ["server.mjs", "worker.js", "adviser.js", "agent.js", "pricing.js", "standards.js", "storefront.js", "art.js", "firestore.mjs", "limiter.js"];
const SHOP_DATA = ["shop.json", "catalog.json", "private.json"];
export const MAKER = "shops/fresh-fruits/standards.js";

/**
 * Build the folders.
 *
 * :param shop: The shop's public origin.
 * :param harbour: Harbour Fruits' public origin. Without it, that shop is left out.
 * :param shady: Shady Fruit's public origin: the demo shop whose bill is higher than its price
 *   list. Without it, that shop is left out.
 * :param nila: Nila Fruits' public origin. Not listed as a shop: the page offers it as an
 *   example for the "test your shop" box.
 * :param connector: The connector's public origin. Without it, the approval page is left out.
 * :param out: Where to write; emptied first.
 * :param local: Allow loopback addresses, for tests on this computer.
 */
export async function build({ shop, harbour, shady, nila, connector, out = join(ROOT, "dist"), local = false }) {
  for (const [option, origin] of Object.entries({ shop, ...(harbour ? { harbour } : {}), ...(shady ? { shady } : {}), ...(nila ? { nila } : {}), ...(connector ? { connector } : {}) })) {
    const problem = addressProblem(origin, { allowLoopback: local });
    if (problem) throw new Error(`--${option}: ${problem}`);
  }
  await rm(out, { recursive: true, force: true });

  const pages = join(out, "site", "public");
  // The .hocon is the source of the .network.json next to it, and no page reads it.
  await cp(join(ROOT, "site"), pages, { recursive: true, filter: (f) => extname(f) !== ".hocon" });
  // The page that makes a contract writes it with the shops' own code.
  await cp(join(ROOT, MAKER), join(pages, MAKER));
  const directory = JSON.parse(await readFile(join(pages, "directory.json"), "utf8"));
  directory.shops = [
    { name: "Fresh Fruits Kochi", origin: shop, area: "Kochi, pincodes 682xxx", about: "Mixed fruit shop (demo)." },
    ...(shady ? [{ name: "Shady Fruit", origin: shady, area: "Kochi, pincodes 682xxx", about: "Very low prices (demo)." }] : []),
    ...(harbour ? [{ name: "Harbour Fruits Kochi", origin: harbour, area: "Kochi, pincodes 682xxx", about: "Fruit market stall (demo)." }] : []),
  ];
  if (nila) directory.try_shop = nila;
  if (connector) directory.connector = connector;
  await writeFile(join(pages, "directory.json"), JSON.stringify(directory, null, 2) + "\n");
  const index = join(pages, "index.html");
  await writeFile(index, withAllowlist(await readFile(index, "utf8"), [...directory.shops.map((s) => s.origin), ...AI_PROVIDERS]));
  // The page without AI may reach the shops only.
  const buy = join(pages, "buy.html");
  await writeFile(buy, withAllowlist(await readFile(buy, "utf8"), directory.shops.map((s) => s.origin)));
  // The approval page may reach the shops and the connector, and no AI provider.
  const approve = join(pages, "approve.html");
  if (connector) await writeFile(approve, withAllowlist(await readFile(approve, "utf8"), [...directory.shops.map((s) => s.origin), connector]));
  else for (const file of ["approve.html", "approve.js"]) await rm(join(pages, file));
  await cp(join(ROOT, "hosting", "site-server.mjs"), join(out, "site", "server.mjs"));

  // Every shop runs the same code with its own data files.
  const shops = { shop: "fresh-fruits", ...(harbour ? { harbour: "harbour-fruits" } : {}), ...(nila ? { nila: "nila-fruits" } : {}) };
  for (const [folder, source] of Object.entries(shops)) {
    await mkdir(join(out, folder), { recursive: true });
    for (const file of SHOP_FILES) await cp(join(ROOT, "shops", "fresh-fruits", file), join(out, folder, file));
    for (const file of SHOP_DATA) await cp(join(ROOT, "shops", source, file), join(out, folder, file));
  }

  if (shady) {
    // Its own code around the other shops' code, so it keeps the folders they have here.
    const to = join(out, "shady");
    for (const file of [...SHOP_FILES, ...SHOP_DATA]) await cp(join(ROOT, "shops", "fresh-fruits", file), join(to, "shops", "fresh-fruits", file));
    for (const file of ["server.mjs", "worker.js", "shop.json", "catalog.json"]) await cp(join(ROOT, "shops", "shady-fruit", file), join(to, "shops", "shady-fruit", file));
    await writeFile(join(to, "server.mjs"), 'import "./shops/shady-fruit/server.mjs";\n');
  }

  if (connector) {
    // The same folders as here, so the connector runs the site's own rules unchanged.
    const to = join(out, "connector");
    const own = ["server.mjs", "mcp.mjs", "links.mjs", "shops.mjs", "tools.mjs"].map((f) => `connector/${f}`);
    const shared = ["site/lifecycle", "site/runtime/actions.js", "site/site-actions.js", "site/orders.js", "site/spending-limit.js", "site/added-shops.js", "site/basket.js", "shops/fresh-fruits/firestore.mjs", "shops/fresh-fruits/limiter.js"];
    for (const path of [...own, ...shared]) await cp(join(ROOT, path), join(to, path), { recursive: true });
    await cp(join(pages, "directory.json"), join(to, "connector", "directory.json"));
    await writeFile(join(to, "server.mjs"), 'import { main } from "./connector/server.mjs";\nawait main();\n');
  }

  for (const service of ["site", ...Object.keys(shops), ...(shady ? ["shady"] : []), ...(connector ? ["connector"] : [])]) {
    await cp(join(ROOT, "hosting", "Dockerfile"), join(out, service, "Dockerfile"));
    await writeFile(join(out, service, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const option = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
  const [shop, harbour, shady, nila, connector] = ["--shop", "--harbour", "--shady", "--nila", "--connector"].map(option);
  if (!shop) throw new Error("Give the shop's address: --shop https://...");
  await build({ shop, harbour, shady, nila, connector });
  console.log(`Built dist/site, dist/shop${harbour ? ", dist/harbour" : ""}${shady ? ", dist/shady" : ""}${nila ? ", dist/nila" : ""}${connector ? ", dist/connector" : ""}.`);
}

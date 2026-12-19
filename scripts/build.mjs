// Builds the two folders that get uploaded: dist/site and dist/shop. Only what is copied
// here ever leaves the repo, so notes and drafts can't be uploaded by mistake.
//   node scripts/build.mjs --shop https://fresh-fruits-123.asia-south1.run.app
// It calls nothing on the internet.
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addressProblem } from "../site/lifecycle/validate.js";
import { AI_PROVIDERS, withAllowlist } from "./csp.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SHOP_FILES = ["server.mjs", "worker.js", "pricing.js", "storefront.js", "art.js", "firestore.mjs", "catalog.json"];

/**
 * Build both folders.
 *
 * :param shop: The shop's public origin.
 * :param out: Where to write; emptied first.
 * :param local: Allow loopback addresses, for tests on this computer.
 */
export async function build({ shop, out = join(ROOT, "dist"), local = false }) {
  const problem = addressProblem(shop, { allowLoopback: local });
  if (problem) throw new Error(`--shop: ${problem}`);
  await rm(out, { recursive: true, force: true });

  const pages = join(out, "site", "public");
  // The .hocon is the source of the .network.json next to it, and the page never reads it.
  await cp(join(ROOT, "site"), pages, { recursive: true, filter: (f) => extname(f) !== ".hocon" });
  const directory = JSON.parse(await readFile(join(pages, "directory.json"), "utf8"));
  directory.shops = [{ name: "Fresh Fruits Kochi", origin: shop, area: "Kochi, pincodes 682xxx", about: "Mixed fruit shop (demo)." }];
  await writeFile(join(pages, "directory.json"), JSON.stringify(directory, null, 2) + "\n");
  const index = join(pages, "index.html");
  await writeFile(index, withAllowlist(await readFile(index, "utf8"), [shop, ...AI_PROVIDERS]));
  await cp(join(ROOT, "hosting", "site-server.mjs"), join(out, "site", "server.mjs"));

  await mkdir(join(out, "shop"), { recursive: true });
  for (const file of SHOP_FILES) await cp(join(ROOT, "shops", "fresh-fruits", file), join(out, "shop", file));

  for (const service of ["site", "shop"]) {
    await cp(join(ROOT, "hosting", "Dockerfile"), join(out, service, "Dockerfile"));
    await writeFile(join(out, service, "package.json"), JSON.stringify({ private: true, type: "module" }) + "\n");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf("--shop");
  if (i < 0) throw new Error("Give the shop's address: --shop https://...");
  await build({ shop: process.argv[i + 1] });
  console.log("Built dist/site and dist/shop.");
}

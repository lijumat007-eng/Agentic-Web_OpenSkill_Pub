// Harbour Fruits Kochi: a second demo shop, for comparing prices. It is only data
// (shop.json, catalog.json, and private.json for its own agent); the code is the Fresh Fruits
// shop's. When deployed, the build puts these files in place of the Fresh Fruits ones, so this
// file isn't needed.
import { makeShop } from "../fresh-fruits/worker.js";
import catalog from "./catalog.json" with { type: "json" };
import own from "./private.json" with { type: "json" };
import shop from "./shop.json" with { type: "json" };

export default makeShop(shop, catalog, own);

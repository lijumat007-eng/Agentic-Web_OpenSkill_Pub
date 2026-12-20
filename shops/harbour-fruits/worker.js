// Harbour Fruits Kochi: a second demo shop, for comparing prices. It is only data
// (shop.json and catalog.json); the code is the Fresh Fruits shop's. When deployed, the
// build puts these two files in place of the Fresh Fruits ones, so this file isn't needed.
import { makeShop } from "../fresh-fruits/worker.js";
import catalog from "./catalog.json" with { type: "json" };
import shop from "./shop.json" with { type: "json" };

export default makeShop(shop, catalog);

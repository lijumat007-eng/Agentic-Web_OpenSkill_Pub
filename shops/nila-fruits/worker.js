// Nila Fruits: a demo shop that is in no directory, for trying the page's "Add a shop" box.
// Only data; the code is the Fresh Fruits shop's (see ../harbour-fruits/worker.js).
import { makeShop } from "../fresh-fruits/worker.js";
import catalog from "./catalog.json" with { type: "json" };
import shop from "./shop.json" with { type: "json" };

export default makeShop(shop, catalog);

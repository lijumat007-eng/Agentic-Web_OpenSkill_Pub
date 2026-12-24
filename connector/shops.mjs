// Runs the site's own shop code here, so an outside assistant gets the same trust rules, prices
// and refusals as a visitor to our page. There is one set of rules, not two. That code expects
// to run in a page, so it is told which page: the one where the buyer approves the order.
const RECHECK_MS = 5 * 60000;

/**
 * :param page: Our page's origin; the shops' contracts must allow it to order.
 * :param directory: The curated shops, as in directory.json.
 * :return: {Shops, ShopActions, shopJson, recheck}. Call it once per process.
 */
export async function openShops({ page, directory }) {
  Object.defineProperty(globalThis, "location", { value: new URL(page), configurable: true });
  const { DEV, Shops } = await import("../site/lifecycle/bind.js");
  const { addressProblem } = await import("../site/lifecycle/validate.js");
  for (const { origin } of directory) {
    const problem = addressProblem(origin, { allowLoopback: DEV });
    if (problem) throw new Error(`Directory: ${problem}`);
  }
  Shops.directory = directory.map((shop) => ({ about: "", area: "", ...shop }));
  // Reading a listed shop sends it nothing about the buyer; the assistant's request is the OK.
  Shops.askToContact = async () => true;
  // Nobody here can look a doubtful shop over, so it is left out.
  Shops.askToReview = async (entry, reasons) => {
    throw new Error(`${entry.name} was left out, because a person has to look at it first: ${reasons.join(" ")}`);
  };
  const { ShopActions } = await import("../site/site-actions.js");
  const { shopJson } = await import("../site/lifecycle/net.js");
  let checkedAt = Date.now();
  return {
    Shops, ShopActions, shopJson,
    /** Forget what the shops said a while ago. A page does this by being closed. */
    recheck() {
      if (Date.now() - checkedAt < RECHECK_MS) return;
      checkedAt = Date.now();
      Shops.bound.clear();
      Shops.refused.clear();
      Shops.caught.clear();
    },
  };
}

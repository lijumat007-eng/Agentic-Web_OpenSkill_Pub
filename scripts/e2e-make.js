// Drives the page that makes a contract (site/make.html) the way a person would. Open /make.html,
// then in the page:
//   (await import("/__dev/e2e-make.js")).runMake()
const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const type = async (input, value) => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); await wait(300); };
const turn = (id) => $(`break-${id}`).click();
const says = (words) => $("answer").textContent.includes(words);
const reasons = () => $("reasons").textContent;
const savable = () => !$("save-shop").disabled && !$("save-catalog").disabled;
const changed = () => document.querySelectorAll("#files ins, #files del").length;
const row = (n) => $("products").children[n];

/** Catch what a save button would hand to the browser. */
async function saved(id) {
  const real = { url: URL.createObjectURL, click: HTMLAnchorElement.prototype.click };
  let blob, name;
  URL.createObjectURL = (b) => { blob = b; return "blob:test"; };
  HTMLAnchorElement.prototype.click = function click() { name = this.download; };
  try { $(id).click(); } finally { URL.createObjectURL = real.url; HTMLAnchorElement.prototype.click = real.click; }
  return blob ? { name, content: JSON.parse(await blob.text()) } : null;
}

/** Run every step on a freshly loaded page. Returns [step, passed]. */
export async function runMake() {
  const results = [];
  const step = async (name, run) => {
    try { results.push([name, (await run()) === true]); } catch (error) { results.push([name, false, error.message]); }
  };
  await step("the example shop is accepted and can be saved", () => says("Accepted") && $("rules").children.length === 8 && !/[✗!–]/.test($("rules").textContent) && savable());
  await step("another agent's view names the shop, its calls and a price", () => /Periyar Fruits, at /.test($("seen").textContent) && /POST \/order/.test($("seen").textContent) && $("seen").textContent.includes("1 kg Shimla apples: ₹195 + ₹30 delivery = ₹225"));
  for (const [id, words] of [["pin", "UPI PIN"], ["elsewhere", "orders.collector.example"], ["price", "price could change"], ["pose", "different website"]]) {
    await step(`${id}: refused, with the reason, a fix and marked lines, and not savable`, () => {
      turn(id);
      const ok = says("Refused") && reasons().includes(words) && reasons().includes("How to fix it:") && changed() > 0 && !savable() && $("files-note").textContent.includes("switches off");
      turn(id);
      return ok && says("Accepted") && changed() === 0 && savable();
    });
  }
  await step("steering words are accepted, change no price and are called a limit", () => { turn("steer"); const ok = says("honest limit") && says("still ₹225") && !savable(); turn("steer"); return ok; });
  await step("all switches at once give four refusals", () => { for (const id of ["pin", "elsewhere", "price", "pose", "steer"]) turn(id); const n = $("reasons").children.length; for (const id of ["pin", "elsewhere", "price", "pose", "steer"]) turn(id); return n === 4; });
  await step("a wrong price is refused until it is corrected", async () => { const price = row(0).querySelectorAll("input")[1]; await type(price, ""); const bad = says("Refused") && reasons().includes("bad price") && !savable(); await type(price, "190"); return bad && says("Accepted") && $("seen").textContent.includes("= ₹220"); });
  await step("an agent added later shows its card and changes no verdict", async () => { const files = $("files").children.length; $("own-agent").click(); await wait(300); const ok = says("Accepted") && savable() && $("files").children.length === files + 1 && $("files").textContent.includes('"never_above_price_list": true') && $("seen").textContent.includes("Can I ask its agent?"); const kept = (await saved("save-shop")).content.agent.offer_minutes === 30; $("own-agent").click(); await wait(300); return ok && kept && $("files").children.length === files && !$("seen").textContent.includes("Can I ask its agent?"); });
  await step("no address, no files", async () => { const before = $("origin").value; await type($("origin"), ""); const ok = says("Refused") && $("files").children.length === 0 && !savable(); await type($("origin"), before); return ok && savable(); });
  await step("a shop's words stay text", async () => { const before = $("name").value; await type($("name"), "<img src=x id=hacked>"); const ok = !$("hacked") && $("seen").textContent.includes("<img src=x id=hacked>"); await type($("name"), before); return ok; });
  await step("the saved files hold what was typed", async () => { const shop = await saved("save-shop"); const catalog = await saved("save-catalog"); return shop.name === "shop.json" && shop.content.name === "Periyar Fruits" && shop.content.delivery.fee === 30 && catalog.name === "catalog.json" && catalog.content.items.length === 3 && catalog.content.items[0].price === 190; });
  await step("a new shop from nothing", async () => {
    $("clear").click();
    const empty = says("Refused") && !savable() && $("products").children.length === 1;
    for (const [id, value] of [["name", "Test Stall"], ["origin", "stall.example/menu"], ["areas", "682"]]) await type($(id), value);
    const [name, price] = row(0).querySelectorAll("input");
    await type(name, "Papaya");
    await type(price, "50");
    $("add").click();
    const second = $("products").children.length === 2 && says("Refused");
    row(1).querySelector(".remove").click();
    return empty && second && says("Accepted") && savable() && $("seen").textContent.includes("Test Stall, at stall.example") && $("online").textContent.includes("https://stall.example");
  });
  await step("the page contacted nothing", async () => { try { await fetch("/directory.json"); return false; } catch { return true; } });
  return { passed: results.filter((r) => r[1]).length, of: results.length, failed: results.filter((r) => !r[1]) };
}

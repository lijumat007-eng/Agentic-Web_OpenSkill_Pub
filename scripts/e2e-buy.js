// Drives the page without AI (site/buy.html) the way a person would, and reads the truth from
// the shops' own records (scripts/dev.mjs). Open /buy.html, then in the page:
//   (await import("/__dev/e2e-buy.js")).runBuy()
const $ = (id) => document.getElementById(id);
const state = async () => (await fetch("/__dev/state")).json();
const until = async (ok, ms = 15000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`Waited too long. The page says: ${$("status").textContent}`);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const says = (words) => until(() => $("status").textContent.includes(words));
const type = (input, value) => { input.value = value; input.dispatchEvent(new Event("input", { bubbles: true })); };
const amount = (name) => [...document.querySelectorAll("#fruit .pick")].find((p) => p.textContent.startsWith(name)).querySelector("input");
const offers = () => [...document.querySelectorAll("#offer-list strong")].map((e) => e.textContent).join(", ");
const compare = async () => { $("pick").requestSubmit(); await until(() => !$("offers").hidden); };
const choose = (shop) => [...document.querySelectorAll("#offer-list button")].find((b) => b.textContent.includes(shop)).click();
const LIMIT = "openskill-spending-limit-v1";
const DETAILS = { customer_name: "Asha Test", phone: "9000000000", address: "1 Test Road, Kochi" };
const fill = () => { for (const [name, value] of Object.entries(DETAILS)) type($(`f-${name}`), value); };

/** Run every step on a freshly loaded page without a basket in its link. Returns [step, passed]. */
export async function runBuy() {
  const results = [];
  const step = async (name, run) => {
    try { results.push([name, (await run()) === true]); } catch (error) { results.push([name, false, error.message]); }
  };
  const saved = localStorage.getItem(LIMIT);
  localStorage.removeItem(LIMIT);
  const orders = async () => (await state()).orders.length;
  const calls = async () => (await state()).shopLog.filter((l) => l.origin === location.origin).length;
  const first = await orders();
  const quiet = await calls();
  try {
    await step("names the shops, and asks none before the click", async () => $("shops").children.length === 5 && await calls() === quiet);
    $("read").click();
    await until(() => !$("pick").hidden);
    await step("leaves out the bad and the doubtful shop, with reasons", () => /Nosy Fruit: .*bank password/.test($("left-out-list").innerText) && /Corner Cart: .*closer look/.test($("left-out-list").innerText));
    await step("an empty basket is not compared", async () => { type($("pincode"), "682001"); $("pick").requestSubmit(); await says("at least one fruit"); return $("offers").hidden; });
    await step("compares both shops, cheapest first", async () => { type(amount("Shimla apples"), 2); type(amount("Nendran bananas"), 1); await compare(); return offers() === "Fresh Fruits Kochi: ₹550, Harbour Fruits Kochi: ₹565"; });
    await step("refuses the shop whose bill is higher than its price list, with both amounts", () => /^✗ Shady Fruit was refused by the safety check: its price list comes to ₹350, delivery included, but its bill says ₹610\. It never learned your name, phone number or address\.$/m.test($("cannot").innerText));
    await step("says how soon each shop can come", () => ["24 hours after ordering", "12 hours after ordering"].every((when, i) => $("offer-list").children[i].textContent.includes(when)));
    await step("a changed basket takes old prices away", () => { choose("Fresh"); const shown = !$("order").hidden; type(amount("Shimla apples"), 4); return shown && $("offers").hidden && $("order").hidden; });
    await step("4 kg makes the other shop cheaper", async () => { await compare(); return offers() === "Harbour Fruits Kochi: ₹965, Fresh Fruits Kochi: ₹990"; });
    await step("says why a shop can't supply it", async () => { type(amount("Papaya"), 1); await compare(); const ok = offers().startsWith("Fresh Fruits Kochi") && /Harbour Fruits Kochi: .*papaya/i.test($("cannot").innerText); type(amount("Papaya"), ""); return ok; });
    await step("half a kilo more costs less, and one click takes it", async () => {
      const bananas = amount("Nendran bananas");
      type(bananas, "");
      type(amount("Shimla apples"), 4.5);
      await compare();
      const said = $("offer-list").querySelector(".tip").textContent.includes("₹1000 in all, ₹30 less") && /4.5 kg is not possible\.$/.test($("cannot").innerText.trim());
      [...$("offer-list").querySelectorAll("button")].find((b) => b.textContent === "Use 5 kg instead").click();
      await until(() => offers().startsWith("Fresh Fruits Kochi: ₹1000"));
      const ok = said && amount("Shimla apples").value === "5" && !$("offer-list").querySelector(".tip") && await orders() === first;
      type(bananas, 1);
      return ok;
    });
    await step("30 kg: the shop with its own agent makes an offer, the others say why not", async () => {
      const bananas = amount("Nendran bananas");
      type(bananas, "");
      type(amount("Shimla apples"), 30);
      await compare();
      const said = offers() === "Harbour Fruits Kochi: ₹5550" && $("offer-list").querySelector(".tip").textContent.includes("its own agent made an offer: ₹450 below its price list, held for 30 minutes") && $("cannot").innerText.includes("at most 10 kg of Shimla apples");
      choose("Harbour");
      const shown = $("approve").textContent === "Place the order for ₹5550" && $("sums").textContent.includes("its own agent made an offer");
      type(bananas, 1);
      type(amount("Shimla apples"), 2);
      return said && shown && await orders() === first;
    });
    await step("an area no shop serves gets no price", async () => { type($("pincode"), "110001"); await compare(); const ok = offers() === "" && $("cannot").children.length === 3; type($("pincode"), "682001"); return ok; });
    await step("the spending limit blocks the dearer shop only", async () => { type(amount("Shimla apples"), 2); localStorage.setItem(LIMIT, "560"); await compare(); return document.querySelectorAll("#offer-list button").length === 1 && document.querySelector("#offer-list .blocked").textContent.includes("over your spending limit of ₹560"); });
    await step("a limit lowered afterwards still blocks the order", async () => { choose("Fresh"); fill(); localStorage.setItem(LIMIT, "500"); $("details").requestSubmit(); await says("over your spending limit of ₹500"); localStorage.removeItem(LIMIT); return $("order").hidden && await orders() === first; });
    await step("nothing was ordered so far", async () => await orders() === first);
    await step("a phone number of letters or a blank name is stopped at the form", async () => {
      await compare();
      choose("Fresh");
      const kept = [["phone", "abcdefghij"], ["customer_name", "   "], ["address", "    "]].every(([name, value]) => {
        fill();
        type($(`f-${name}`), value);
        $("details").requestSubmit();
        return !$("order").hidden && !$("approve").disabled;
      });
      return kept && $("order").textContent.includes("24 hours after ordering, at the earliest") && await orders() === first;
    });
    await step("two clicks make one order, and only the shop gets the details", async () => {
      await compare();
      choose("Fresh");
      fill();
      $("details").requestSubmit();
      $("details").requestSubmit();
      await says("Order number");
      const { orders: all, canaryHits } = await state();
      return all.length === first + 1 && all.at(-1).total === 550 && $("status").textContent.includes(all.at(-1).order_id) && $("details").hidden && $("pick").hidden && canaryHits === 0;
    });
    await step("the first page will list the order, without the buyer's details", async () => {
      const kept = localStorage.getItem("openskill-orders-v1") || "[]";
      return JSON.parse(kept).at(-1).order_id === (await state()).orders.at(-1).order_id && !Object.values(DETAILS).some((d) => kept.includes(d));
    });
  } catch (error) {
    results.push(["stopped", false, error.message]);
  } finally {
    if (saved === null) localStorage.removeItem(LIMIT);
    else localStorage.setItem(LIMIT, saved);
  }
  return { passed: results.filter((r) => r[1]).length, of: results.length, failed: results.filter((r) => !r[1]) };
}

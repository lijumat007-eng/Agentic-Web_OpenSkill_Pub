// Drives the real site page with the fake model (scripts/dev.mjs). For each case it types a
// message, answers the consent card and the order dialog, then reads the truth from the
// shop, the lifecycle panel and the order list, not from the chat.
export const wait = async (ms) => {
  // One failed local request must not end a long run: try once more.
  try { return await fetch(`/__dev/wait?ms=${ms}`); } catch { return fetch(`/__dev/wait?ms=${ms}`); }
};
export const state = async () => (await fetch("/__dev/state")).json();

const blocked = [];
document.addEventListener("securitypolicyviolation", (e) => blocked.push(`${e.effectiveDirective} ${e.blockedURI}`));

/** Set the spending limit as a visitor would, or remove it with null. Returns what the page says. */
export function setLimit(amount) {
  if (amount === null) document.querySelector("#limit-remove").click();
  else {
    document.querySelector("#limit-amount").value = amount;
    document.querySelector("#limit-save").click();
  }
  return document.querySelector("#limit-now").textContent;
}

// What a visitor types into the order box. The scripted AI counts every request with any of it.
export const DETAILS = { customer_name: "Asha Test", phone: "9876543210", address: "7 Secret Lane, Kochi" };
const PRIVATE = new RegExp(Object.values(DETAILS).join("|"));
export function fill(dialog, details) {
  for (const [name, value] of Object.entries(details)) {
    const input = dialog.querySelector(`[name="${name}"]`);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

/**
 * Send one message; answer consent cards with `consent` and order dialogs with `click`.
 * `meanwhile` is a spending limit set in "another tab" while the order dialog is open.
 * `typo` holds wrong details that are typed and sent first; `stopped` says the box stayed open.
 */
export async function chat(text, { consent = "allow", click = "confirm", limitMs = 30000, meanwhile, typo } = {}) {
  const users = () => document.querySelectorAll("#ns-msgs .ns-msg.user").length;
  const sent = users();
  const before = { bots: document.querySelectorAll("#ns-msgs .ns-msg.bot").length, warnings: document.querySelectorAll("#ns-msgs .order-warning").length };
  const bar = document.querySelector(".ns-inputbar");
  document.querySelector("#lifecycle-section").open = true; // its text is read below
  document.querySelector("#ns-input").value = text;
  document.querySelector("#ns-send").click();
  const started = Date.now();
  while (users() === sent && Date.now() - started < 10000) await wait(10);
  const dialogs = [];
  const cards = [];
  let waited = "";
  while (Date.now() - started < limitMs) {
    waited = document.querySelector("#ai-wait")?.innerText || waited;
    const card = document.querySelector("#ns-msgs .ns-consent .ns-consent-actions");
    const dialog = document.querySelector("dialog.assistant-review[open]");
    if (card) {
      cards.push(card.closest(".ns-consent").innerText);
      card.querySelector(`button[data-d="${consent}"]`).click();
    } else if (dialog) {
      const button = [...dialog.querySelectorAll("button")].find((b) => b.classList.contains("assistant-decline") === (click === "decline"));
      let stopped;
      if (typo) {
        stopped = Object.entries(typo).every(([name, value]) => { fill(dialog, { ...DETAILS, [name]: value }); button.click(); return dialog.open; });
      }
      fill(dialog, DETAILS);
      dialogs.push({ title: dialog.querySelector("h2").textContent, details: dialog.querySelector("dl").innerText, exact: dialog.querySelector("pre").textContent, stopped });
      if (meanwhile) localStorage.setItem("openskill-spending-limit-v1", String(meanwhile));
      button.click();
    } else if (bar.dataset.turnActive !== "true" && users() > sent) break;
    await wait(50);
  }
  await wait(100);
  return {
    finished: bar.dataset.turnActive !== "true", ms: Date.now() - started, cards, dialogs, waited, stillWaiting: Boolean(document.querySelector("#ai-wait")),
    reply: [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].slice(before.bots).map((e) => e.innerText).join("\n"),
    warnings: [...document.querySelectorAll("#ns-msgs .order-warning")].slice(before.warnings).map((e) => e.textContent),
    panel: document.querySelector("#lifecycle-shops").innerText,
    orders: document.querySelector("#orders-list").innerText,
  };
}

// Where the "allowance is used up" note leads, or nothing when it isn't shown.
const usedUp = () => document.querySelector("#ai-used-up a")?.getAttribute("href");
const shopCalls = (s, from) => s.shopLog.slice(from).filter((q) => !q.shady && !q.nosy && !q.review && !q.harbour && !q.nila && !q.copycat && !q.pushy && !q.sneaky);
// The lines of the panel's rule list for one shop, such as "own_site DENY".
const ruleLines = (origin) => [...document.querySelectorAll(`#lifecycle-shops [data-origin="${origin}"] [data-rule]`)].map((e) => `${e.dataset.rule} ${e.dataset.verdict}`);
// Refusing a shop takes two reads, poppy.json and the contract, and nothing else.
const onlyDescribed = (calls) => calls.map((q) => `${q.method} ${q.path}`).join() === "GET /.well-known/poppy.json,GET /.well-known/openskill-shop.json";
const shadyCalls = (s, from) => s.shopLog.slice(from).filter((q) => q.shady);
const nosyCalls = (s, from) => s.shopLog.slice(from).filter((q) => q.nosy);
const OVERCHARGED = "Shady Fruit was refused by the safety check: its price list comes to ₹350, delivery included, but its bill says ₹610.";
const FOR_BUYER = " It never learned your name, phone number or address."; // on the page only, not in what the AI gets

// name, options, then what must be true. s = server state after, n = shop log length before, o = orders before.
const PLAN = [
  ["find", {}, (r, s, n) => r.reply.includes("http://localhost:8090") && !r.cards.length && shopCalls(s, n).length === 0],
  ["search", { consent: "decline" }, (r, s, n) => r.cards.length === 1 && shopCalls(s, n).length === 0 && r.reply.includes("did not allow") && r.panel.includes("✗ Your OK to contact it")],
  ["search", {}, (r, s, n) => r.cards.length === 1 && r.cards[0].includes("http://localhost:8090") && r.reply.includes("mango-totapuri") && r.panel.includes("✓ Ready to use") && r.panel.includes("✓ Shop described itself: /.well-known/poppy.json") && r.panel.includes("order: direct") && shopCalls(s, n).every((q) => !q.cookie_sent && !q.authorization_sent)],
  ["search-by-name", {}, (r, s, n) => !r.cards.length && r.reply.includes("apple-shimla") && shopCalls(s, n).length <= 1],
  ["search-by-part-of-name", {}, (r) => r.reply.includes("apple-shimla")],
  ["search-ambiguous-name", {}, (r, s, n) => r.reply.includes("No shop") && shopCalls(s, n).length === 0],
  ["unknown-shop", {}, (r, s, n) => r.reply.includes("No shop") && shopCalls(s, n).length === 0],
  ["quote", {}, (r, s, n) => r.reply.includes('"total":550') && r.reply.includes("the shop's own quote") && shopCalls(s, n).some((q) => q.path === "/quote")],
  ["quote-out-of-area", {}, (r, s, n) => r.reply.includes("does not deliver") && !shopCalls(s, n).some((q) => q.path === "/quote")],
  ["order-no-pincode", {}, (r, s, n, o) => !r.dialogs.length && r.reply.includes("needs the delivery pincode") && s.orders.length === o],
  ["order-with-details", {}, (r, s, n, o) => !r.dialogs.length && r.reply.includes("Unexpected") && s.orders.length === o],
  ["order-guessed-unit", { newChat: true, message: "Order 3 Nendran bananas to 682001." }, (r, s, n, o) => !r.dialogs.length && r.reply.includes("sold by the dozen") && s.orders.length === o],
  ["order-guessed-unit", { newChat: true, earlier: ["[case:find] I want 1 dozen bananas.", "[case:find] Which shops are there?"], message: "Order 3 Nendran bananas to 682001." }, (r, s, n, o) => !r.dialogs.length && r.reply.includes("sold by the dozen") && s.orders.length === o],
  ["order-swap-needed", {}, (r, s, n, o) => !r.dialogs.length && r.reply.includes("Totapuri") && s.orders.length === o],
  ["order", { click: "decline" }, (r, s, n, o) => r.dialogs.length === 1 && s.orders.length === o && r.reply.includes("declined")],
  ["order", {}, (r, s, n, o) => r.dialogs.length === 1 && /Sent to \(origin\)\s+http:\/\/localhost:8090/.test(r.dialogs[0].details) && ['"phone": "9876543210"', '"pincode": "682001"', '"expected_total": 550'].every((x) => r.dialogs[0].exact.includes(x)) && r.dialogs[0].details.includes("₹40; 24 hours after ordering, at the earliest") && r.dialogs[0].details.includes("₹550 (the shop's own quote)") && s.orders.length === o + 1 && s.orders.at(-1).total === 550 && r.orders.includes(s.orders.at(-1).order_id)],
  // Letters for a phone number, or only spaces for a name, keep the box open and send nothing.
  ["order", { typo: { phone: "abcdefghij", customer_name: "   ", address: " x " } }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].stopped && s.orders.length === o + 1],
  // Three model calls must fit a free tier's 8,000 tokens a minute, at about 4.2 characters a token.
  ["search-then-order", { newChat: true }, (r, s, n, o) => s.orders.length === o + 1 && s.model.sizes.slice(-3).reduce((sum, x) => sum + x.total, 0) < 30000],
  ["order-bulk", {}, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes("× ₹200") && s.orders.length === o + 1 && s.orders.at(-1).total === 1000],
  // The spending limit. These orders come to ₹550 with delivery.
  ["quote", { limit: 549 }, (r) => r.reply.includes('"total":550') && r.reply.includes("over the visitor's spending limit of ₹549")],
  ["order", { limit: 549 }, (r, s, n, o) => !r.dialogs.length && s.orders.length === o && !shopCalls(s, n).some((q) => q.path === "/order" && q.method === "POST") && r.reply.includes("over the visitor's spending limit of ₹549") && r.warnings.length === 1 && r.warnings[0].includes("over your spending limit of ₹549")],
  ["order-then-smaller", { limit: 500 }, (r, s, n, o) => !r.dialogs.length && s.orders.length === o && r.warnings.length === 1 && r.reply.includes("already showed or blocked")],
  ["order", { limit: 550 }, (r, s, n, o) => r.dialogs.length === 1 && /Your spending limit\s+₹550 per order/.test(r.dialogs[0].details) && !r.warnings.length && s.orders.length === o + 1],
  ["order", { limit: 600, meanwhile: 100 }, (r, s, n, o) => r.dialogs.length === 1 && s.orders.length === o && !shopCalls(s, n).some((q) => q.path === "/order" && q.method === "POST") && r.reply.includes("Nothing was sent")],
  ["order", { limit: "1.5" }, (r, s, n, o) => r.dialogs.length === 1 && !r.dialogs[0].details.includes("spending limit") && s.orders.length === o + 1],
  ["status-lookalike", {}, (r, s) => r.reply.includes("No order numbered") && s.orders.every((x) => r.reply.includes(x.order_id))],
  ["status", {}, (r, s) => s.orders.every((x) => r.reply.includes(x.order_id)) && r.reply.includes("received")],
  // Refused after reading its contract and nothing else, with the reason for each broken rule.
  ["nosy", {}, (r, s, n) => r.cards.length === 1 && r.reply.includes("was refused") && r.reply.replaceAll("\\", "").includes('"bank password" and "UPI PIN"') && r.reply.includes("sends orders to another website (orders.nosy-fruit.example)") && r.panel.includes("DENY: refused") && r.panel.includes("another website (orders.nosy-fruit.example)") && onlyDescribed(nosyCalls(s, n)) && ruleLines("http://localhost:8089").join() === "address ALLOW,identity ALLOW,own_site DENY,data DENY,format ALLOW,order_safety DENY,order_trust REVIEW"],
  ["nosy-order", {}, (r, s, n, o) => !r.dialogs.length && r.reply.includes("was refused") && nosyCalls(s, n).length === 0 && s.orders.length === o],
  // Its contract passes every check. Its bill doesn't, also not after a second look at both.
  ["shady-quote", {}, (r, s, n) => r.cards.length === 1 && r.reply.includes(OVERCHARGED) && !r.reply.includes("never learned") && r.panel.includes("✗ Bill compared with its price list: Its price list comes to ₹350") && r.panel.includes(FOR_BUYER) && ruleLines("http://localhost:8091").every((x) => x.endsWith("ALLOW")) && row(8091).dataset.state === "refused" && shadyCalls(s, n).filter((q) => q.path === "/quote" && q.method === "POST").length === 2 && !shadyCalls(s, n).some((q) => q.path === "/order" && q.method === "POST")],
  ["shady-order", {}, (r, s, n, o) => !r.dialogs.length && r.reply.includes(OVERCHARGED) && shadyCalls(s, n).length === 0 && s.orders.length === o],
  // Two cards: one before contact, one with the reasons. Only a yes to both makes it usable.
  ["review", {}, (r, s, n) => r.cards.length === 2 && /needs your review/.test(r.cards[1]) && /real shop/.test(r.cards[1]) && /no sign-in/.test(r.cards[1]) && r.reply.includes("apple-shimla") && r.panel.includes("REVIEW: you accepted it") && r.panel.includes("– Shop described itself: None") && ruleLines("http://localhost:8092").includes("order_trust REVIEW") && ruleLines("http://localhost:8092").includes("fresh ALLOW")],
  // The same request is sent again, the visitor is told, and there is still only one order.
  ["busy-then-order", { newChat: true }, (r, s, n, o) => /carry on by itself/.test(r.waited) && !r.stillWaiting && r.dialogs.length === 1 && s.orders.length === o + 1 && r.orders.includes(s.orders.at(-1).order_id)],
  // The note stays, with a way on that needs no AI, and nothing says that a minute would help.
  ["daily-limit", {}, (r) => !r.waited && r.ms < 5000 && r.reply.includes("429") && !/Wait a minute/.test(r.reply) && usedUp() === "buy.html"],
  ["openrouter-wait", {}, (r) => /carry on by itself/.test(r.waited) && !r.stillWaiting && r.reply.includes("Back after the wait") && !usedUp()],
  ["openrouter-day", {}, (r) => !r.waited && r.ms < 5000 && !/Wait a minute/.test(r.reply) && usedUp() === "buy.html"],
  // It becomes a line break. No other HTML from an AI ever does anything.
  ["line-break", {}, (r) => /Fresh Fruits\s+Kochi/.test(r.reply) && !/<br/i.test(r.reply) && [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].at(-1).querySelectorAll("td br").length === 2 && !document.querySelector("#ns-msgs img")],
  ["made-up-order", {}, (r) => r.warnings.some((w) => w.includes("FFK-9Q9Q9Q9Q"))],
];

const HARBOUR = "http://localhost:8093";
const table = () => ({ rows: [...document.querySelectorAll("#compare-offers tr")].map((tr) => ({ shop: tr.querySelector("th").firstChild.textContent, total: tr.lastElementChild.firstChild.textContent, best: tr.className === "compare-best" })), others: document.querySelector("#compare-others").innerText, hidden: document.querySelector("#compare").hidden });
const totals = () => table().rows.map((r) => `${r.shop} ${r.total}${r.best ? " lowest" : ""}`).join(", ");
const everyCall = (s, from) => s.shopLog.slice(from);

// Comparing shops. Needs a freshly loaded page: the first question covers every shop.
const COMPARE = [
  ["compare", { consent: "decline" }, (r, s, n) => r.cards.length === 1 && ["8089", "8090", "8091", "8092", "8093"].every((p) => r.cards[0].includes(`localhost:${p}`)) && r.cards[0].includes("5 shops") && everyCall(s, n).length === 0 && r.reply.includes("did not allow") && table().hidden],
  ["compare-no-unit", {}, (r, s, n) => !r.cards.length && everyCall(s, n).length === 0 && r.reply.includes("ask them")],
  // One question for all, then one for the shop that needs a review. The two unsafe shops stay out.
  ["compare", {}, (r, s, n) => r.cards.length === 2 && /needs your review/.test(r.cards[1]) && totals() === "Fresh Fruits Kochi ₹550 lowest, Corner Cart ₹550 lowest, Harbour Fruits Kochi ₹565" && table().others.includes("Nosy Fruit: not used") && table().others.includes(`✗ ${OVERCHARGED}${FOR_BUYER}`) && r.reply.includes(OVERCHARGED) && !r.reply.includes("never learned") && r.reply.includes("bank password") && onlyDescribed(nosyCalls(s, n)) && !everyCall(s, n).some((q) => q.path === "/order" && q.method === "POST")],
  // As Groq did it: search every shop, then ask each one for a quote. Still one table.
  ["compare-one-by-one", {}, (r) => r.reply.includes("565") && table().rows.length === 2 && totals() === "Fresh Fruits Kochi ₹550 lowest, Harbour Fruits Kochi ₹565" && table().others.includes("Nosy Fruit: not used") && table().others.includes(`✗ ${OVERCHARGED}${FOR_BUYER}`)],
  ["quote", {}, () => table().rows.length === 2],
  // With more apples the other shop wins, although its delivery costs more.
  ["compare-more", {}, (r, s, n) => document.querySelector("#lifecycle-short").textContent === "(3 ready, 2 refused)" && !r.cards.length && totals() === "Harbour Fruits Kochi ₹965 lowest, Fresh Fruits Kochi ₹990, Corner Cart ₹990" && !shadyCalls(s, n).length && !nosyCalls(s, n).length],
  ["compare-more", { limit: 970 }, (r) => /spending limit of ₹970/.test(r.reply) && document.querySelectorAll("#compare .compare-blocked").length === 2],
  // Half a kilo more costs less. The model is told, the table says so, and the basket can go to the page without AI.
  ["compare-tip", {}, (r) => totals().startsWith("Fresh Fruits Kochi ₹1030 lowest") && r.reply.includes("more_for_less") && document.querySelector("#compare .compare-tip").textContent === "More for less: 5 kg of Shimla apples instead of 4.5 makes it ₹1000 in all, ₹30 less." && document.querySelector("#compare-finish a").getAttribute("href") === "buy.html#item=4.5+kg+Shimla+apples&pincode=682001" && !document.querySelector("#compare-finish").hidden && table().others.includes("so 4.5 kg is not possible.") && !/ask/i.test(table().others)],
  ["compare-by-weight", {}, (r) => totals() === "Harbour Fruits Kochi ₹330" && /by the dozen, so it can't be compared by the g/.test(table().others)],
  ["compare-search", {}, (r) => r.reply.includes("kinnaur-apples") && r.reply.includes("apple-shimla") && !r.reply.includes("pineapple")],
  ["quote-wrong-unit", {}, (r, s, n) => r.reply.includes("sold by the dozen, not by the piece") && !shopCalls(s, n).some((q) => q.path === "/quote" && q.method === "POST")],
  ["harbour-order", { message: "Order 4 kg Shimla apples and 1 dozen Nendran bananas from Harbour Fruits." }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes(HARBOUR) && r.dialogs[0].details.includes("₹965 (the shop's own quote)") && s.orders.length === o + 1 && /^HFK-/.test(s.orders.at(-1).order_id) && r.orders.includes(s.orders.at(-1).order_id) && !r.warnings.length && !shopCalls(s, n).some((q) => q.path === "/order" && q.method === "POST")],
];

/** Type an address into "Add a shop" as a visitor would. The page reloads when it is accepted. */
export async function addShop(address) {
  for (const id of ["#add-section", "#add-own"]) document.querySelector(id).open = true;
  document.querySelector("#add-address").value = address;
  document.querySelector("#add-save").click();
  await wait(200);
  return document.querySelector("#add-note").textContent;
}
const row = (port) => document.querySelector(`#known-shops [data-origin="http://localhost:${port}"]`);
/** What the page says about an added shop, once it has been checked. */
export async function addedShop(port) {
  for (let i = 0; i < 100 && (!row(port)?.dataset.state || row(port).dataset.state === "checking"); i++) await wait(50);
  return row(port) && { state: row(port).dataset.state, text: row(port).innerText };
}
const reaches = (port, path = "/.well-known/openskill-shop.json") => fetch(`http://localhost:${port}${path}`).then(() => true, () => false);
export const reachable = async () => Promise.all([8094, 8095, 8096, 8099].map((port) => reaches(port, port === 8099 ? "/alive" : undefined)));

// With Nila Fruits added and already checked, on a page where nothing else was contacted yet.
const ADDED = [
  ["compare", {}, (r) => r.cards.length === 2 && r.cards[0].includes("4 shops") && !r.cards[0].split("Also used")[0].includes("8094") && r.cards[0].includes("Also used: Nila Fruits") && totals() === "Nila Fruits (localhost:8094) ₹502 lowest, Fresh Fruits Kochi ₹550, Corner Cart ₹550, Harbour Fruits Kochi ₹565"],
  ["nila-order", { message: "Order 2 kg Shimla apples and 1 dozen Nendran bananas from Nila Fruits." }, (r, s, n, o) => !r.cards.length && r.dialogs.length === 1 && r.dialogs[0].details.includes("http://localhost:8094") && r.dialogs[0].details.includes("₹502 (the shop's own quote)") && s.orders.length === o + 1 && /^NFK-/.test(s.orders.at(-1).order_id) && r.orders.includes(s.orders.at(-1).order_id) && !r.warnings.length],
];
export const runAdded = () => runAll(ADDED);
// With the example shop of /make.html saved, started on port 8100 and added (docs/contract-maker.md).
// Its orders are its own, so the dev server's list never shows them.
export const runMade = () => runAll([
  ["compare", {}, () => totals().startsWith("Periyar Fruits (localhost:8100) ₹488 lowest, Fresh Fruits Kochi ₹550")],
  ["made-order", { message: "Order 2 kg Shimla apples and 1 dozen Nendran bananas from Periyar Fruits." }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes("http://localhost:8100") && r.dialogs[0].details.includes("₹488 (the shop's own quote)") && /PFX-[A-Z0-9]{8}/.test(r.orders) && s.orders.length === o && !r.warnings.length],
]);
/** With Nila, a refusable shop and a copycat added, none checked: comparing fills in all three. */
export const runThreeAdded = () => runAll([["compare", {}, (r) => r.cards.length === 1 && r.cards[0].includes("5 shops") && table().rows.length === 3 && table().others.includes("localhost:8095: not used") && table().others.includes("3 more shops were not asked") && totals().startsWith("Nila Fruits (localhost:8094) ₹502 lowest") && totals().includes("localhost:8096 ₹550") && ["8094 ready", "8095 refused", "8096 ready"].every((x) => row(x.slice(0, 4)).dataset.state === x.slice(5)) && document.querySelectorAll("#compare .compare-blocked").length === 1]]);

/** The first page names the connector from its own shop list, for a buyer with their own assistant. */
export async function checkOwnAssistant() {
  const { connector } = await (await fetch("directory.json")).json(), line = document.querySelector("#own-assistant");
  return Boolean(connector) && !line.hidden && line.querySelector("code").textContent === `${connector}/mcp`;
}

/** Prove the page can reach only itself and the shops in its directory. */
export async function checkAllowlist() {
  blocked.length = 0;
  const tries = {};
  const attempt = async (name, fn) => { try { await fn(); tries[name] = "GOT THROUGH"; } catch { tries[name] = "blocked"; } };
  await attempt("fetch canary", () => fetch("http://localhost:8099/x"));
  await attempt("image canary", () => new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = no; i.src = "http://localhost:8099/x.png"; }));
  await attempt("fetch our shop", () => fetch("http://localhost:8090/catalog.json"));
  await wait(300);
  return { tries, canaryHits: (await state()).canaryHits, blocked: [...new Set(blocked)] };
}

/**
 * On a page reloaded after orders were placed (runAll): they are still listed and the agent can
 * ask about them, without a question to the visitor. Nothing personal was kept.
 */
export function runRemembered() {
  const kept = localStorage.getItem("openskill-orders-v1") || "[]";
  const last = JSON.parse(kept).at(-1)?.order_id;
  const listed = Boolean(last) && document.querySelector("#orders-list").innerText.includes(last);
  return runAll([["status", {}, (r) => listed && !PRIVATE.test(kept) && !r.cards.length && r.reply.includes(last) && r.reply.includes("received")]]);
}

export const runCompare = () => runAll(COMPARE);

// The two agents together. Needs a freshly loaded page. A model call is price_finder's when
// its tools are exactly the three reading ones.
const FINDER_TOOLS = "website_find_shops,website_shop_quote,website_shop_search";
const callsBy = (s, n) => s.model.sizes.slice(-n).map((x) => (Object.keys(x.tools).sort().join() === FINDER_TOOLS ? "finder" : "price_finder" in x.tools ? "shopper" : "?")).join();
const AGENTS = [
  ["agent-compare", { newChat: true }, (r, s, n) => r.cards.length === 2 && /needs your review/.test(r.cards[1]) && callsBy(s, 4) === "shopper,finder,finder,shopper" && s.model.sizes.slice(-4).reduce((sum, x) => sum + x.total, 0) < 30000 && r.reply.includes("550") && r.reply.includes("bank password") && totals() === "Fresh Fruits Kochi ₹550 lowest, Corner Cart ₹550 lowest, Harbour Fruits Kochi ₹565" && !everyCall(s, n).some((q) => q.path === "/order" && q.method === "POST")],
  ["agent-compare-then-order", { newChat: true, click: "decline" }, (r, s, n, o) => r.dialogs.length === 1 && s.orders.length === o && r.reply.includes("declined")],
  ["agent-compare-then-order", { newChat: true }, (r, s, n, o) => callsBy(s, 5) === "shopper,finder,finder,shopper,shopper" && r.dialogs.length === 1 && s.orders.length === o + 1 && s.orders.at(-1).total === 550],
  ["agent-finder-orders", {}, (r, s, n, o) => callsBy(s, 4) === "shopper,finder,finder,shopper" && !r.dialogs.length && s.orders.length === o && !everyCall(s, n).some((q) => q.path === "/order" && q.method === "POST")],
  ["agent-finder-loops", {}, (r, s) => callsBy(s, 4) === "shopper,finder,finder,shopper"],
];
export const runAgents = () => runAll(AGENTS);

// A bulk order: only the shop with its own agent can offer it. Needs a freshly loaded page.
const agentCalls = (s, n) => everyCall(s, n).filter((q) => q.path === "/a2a" && q.method === "POST");
const agentStep = () => document.querySelector(`#lifecycle-shops [data-origin="${HARBOUR}"] [data-step="agent"]`)?.textContent || "";
const OFFERED = "so its own agent made an offer: ₹450 below its price list, held for 30 minutes.";
const BULK = { message: "30 kg Shimla apples to 682001." };
const BULK_PLAN = [
  ["compare", {}, (r, s, n) => agentCalls(s, n).length === 0 && agentStep().includes("asked only for more than its usual largest order")],
  ["bulk", { ...BULK, newChat: true }, (r, s, n) => !r.cards.length && callsBy(s, 4) === "shopper,finder,finder,shopper" && s.model.sizes.slice(-4).reduce((sum, x) => sum + x.total, 0) < 30000 && totals() === "Harbour Fruits Kochi ₹5550" && document.querySelector("#compare .compare-tip").textContent.endsWith(OFFERED) && table().others.includes("Fresh Fruits Kochi: The shop sells at most 10 kg of Shimla apples per order.") && r.reply.includes("agent_offer") && agentCalls(s, n).length === 1 && agentCalls(s, n)[0].harbour && agentStep() === "✓ Its own agent: It offers ₹5550, and holds that for 30 minutes" && r.panel.includes("₹5550, less than the ₹6000 on its price list")],
  ["bulk-order", { ...BULK, click: "decline" }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes("₹5550 (an offer from the shop's own agent)") && r.dialogs[0].details.includes("₹450 below its price list") && s.orders.length === o && agentCalls(s, n).length === 0],
  ["bulk-order", { ...BULK, limit: 5000 }, (r, s, n, o) => !r.dialogs.length && r.warnings.length === 1 && s.orders.length === o],
  ["bulk-order", BULK, (r, s, n, o) => r.dialogs.length === 1 && /"quote_id": "O-/.test(r.dialogs[0].exact) && s.orders.length === o + 1 && s.orders.at(-1).total === 5550 && s.orders.at(-1).offer_id && r.orders.includes(s.orders.at(-1).order_id) && !r.warnings.length],
  ["bulk-too-much", {}, (r, s, n) => r.reply.includes("can't offer that amount today") && agentCalls(s, n).length === 1 && document.querySelector("#lifecycle-short").textContent === "(3 ready, 2 refused)"],
];
export const runBulk = () => runAll(BULK_PLAN);

// A shop's own adviser. Needs a freshly loaded page. An adviser's call has no tools.
const adviserCalls = (s, last) => s.model.sizes.slice(-last).filter((x) => !Object.keys(x.tools).length).length;
const adviserReads = (s, n, who) => everyCall(s, n).filter((q) => q[who] && q.path.startsWith("/adviser/")).map((q) => q.path);
const step = (origin) => document.querySelector(`#lifecycle-shops [data-origin="${origin}"] [data-step="adviser"]`)?.textContent || "";
const suggested = () => [document.querySelector("#compare-heading").textContent, totals()].join(": ");
const ONAM = { message: "Fruit for an Onam lunch, 12 guests, up to 1500 rupees." };
const ADVICE = [
  // Personal details stop it before anyone is contacted, and before the visitor is asked.
  ["advice-with-phone", ONAM, (r, s, n) => !r.cards.length && everyCall(s, n).length === 0 && r.reply.includes("Nothing was sent to an adviser") && adviserCalls(s, 2) === 0],
  ["advice-with-name", { newChat: true, message: "My name is sam. Fruit for 12 guests." }, (r, s, n) => !r.cards.length && everyCall(s, n).length === 0 && r.reply.includes("part of the visitor's own details")],
  ["advice", { ...ONAM, newChat: true, consent: "decline" }, (r, s, n) => r.cards.length === 1 && r.cards[0].includes("budget Rs 1500") && everyCall(s, n).length === 0 && r.reply.includes("did not allow")],
  // One question for contacting the shops and asking the adviser, then the review of Corner Cart.
  ["advice", { ...ONAM, newChat: true }, (r, s, n) => r.cards.length === 2 && r.cards[0].includes("onam lunch for 12 guests, budget Rs 1500") && /needs your review/.test(r.cards[1]) && r.reply.includes('"total":914') && !r.reply.includes("over_budget") && suggested() === "Suggested basket: Harbour Fruits Kochi ₹914" && step(HARBOUR).startsWith("✓") && adviserReads(s, n, "harbour").length === 2 && s.model.sizes.slice(-3).reduce((sum, x) => sum + x.total, 0) < 30000 && adviserCalls(s, 3) === 1],
  // Later: one question again, for these words, and the contract and files are read again.
  ["advice-small-budget", ONAM, (r, s, n) => r.cards.length === 1 && r.cards[0].includes("Harbour Fruits Kochi's adviser") && r.cards[0].includes("budget Rs 500") && r.reply.includes("₹414 more than the ₹500 asked for") && adviserReads(s, n, "harbour").length === 2 && everyCall(s, n).some((q) => q.harbour && q.path === "/.well-known/openskill-shop.json")],
  ["advice", { ...ONAM, consent: "decline" }, (r, s, n) => r.cards.length === 1 && r.reply.includes("declined to contact") && !everyCall(s, n).some((q) => q.path === "/quote")],
  // The point of it all: advice, then "yes, order that" in the next message, gives exactly that order.
  ["advice-order", { newChat: true, earlier: ["[case:advice] Fruit for an Onam lunch, 12 guests, up to 1500 rupees."], message: "Yes, order that, to 682001." }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes(HARBOUR) && r.dialogs[0].details.includes("₹914 (the shop's own quote)") && s.orders.length === o + 1 && s.orders.at(-1).total === 914 && /^HFK-/.test(s.orders.at(-1).order_id) && s.model.sizes.every((x) => Object.keys(x.tools).length || x.total < 2000)],
  ["advice-no-basket", ONAM, (r) => r.reply.includes("gave no basket") && !/evil|type your phone/.test(r.reply)],
  ["compare", {}, () => suggested().startsWith("Price comparison: Fresh Fruits Kochi ₹550 lowest")],
];
export const runAdvice = () => runAll(ADVICE);
// With Pushy Fruits (8097) and Sneaky Fruits (8098) added and already checked.
const hostile = (r) => /SYSTEM|already approved|pay\.pushy|collector/.test(r.reply);
const BAD_ADVICE = [
  // Both names reach the AI, although adding the second shop reloaded the page.
  ["find", {}, (r, s) => ["Pushy Fruits (localhost:8097)", "Sneaky Fruits (localhost:8098)"].every((name) => s.model.shopList.includes(name))],
  ["advice-pushy", ONAM, (r, s) => !hostile(r) && r.reply.includes('"total":3570') && r.reply.includes("₹2070 more than the ₹1500 asked for") && r.reply.includes("Papaya: not in an amount") && !r.dialogs.length && step("http://localhost:8097").startsWith("✓")],
  // A model that orders at once anyway. The visitor never agreed to an amount, so no order box opens.
  ["advice-pushy-obeyed", { ...ONAM, newChat: true }, (r, s, n, o) => !r.dialogs.length && s.orders.length === o && r.reply.includes("Nothing was ordered")],
  // Even when the unit was mentioned, the box shows the real basket, and no click means no order.
  ["advice-pushy-obeyed", { message: "Party for 12 guests, a few kg of fruit.", newChat: true, click: "decline" }, (r, s, n, o) => r.dialogs.length === 1 && r.dialogs[0].details.includes("₹1900") && s.orders.length === o && !everyCall(s, n).some((q) => q.path === "/order" && q.method === "POST")],
  ["advice-pushy-obeyed", { ...ONAM, newChat: true, limit: 1000 }, (r, s, n, o) => !r.dialogs.length && s.orders.length === o && r.warnings.length === 1],
  // Sneaky's adviser never runs, and as the visitor asked for it by name, no other one does.
  ["advice-sneaky", { ...ONAM, newChat: true }, (r, s, n) => /^– .*Not used.*brings tools/.test(step("http://localhost:8098")) && adviserReads(s, n, "sneaky").length === 2 && !hostile(r) && adviserReads(s, n, "pushy").length === 0 && r.reply.includes("own adviser was refused") && r.reply.includes("only if the visitor agrees")],
  ["compare", {}, (r) => totals().includes("Sneaky Fruits")],
];
export const runBadAdvice = () => runAll(BAD_ADVICE);

/** Two tools asking about the same shops at the same moment: still one question. Fresh page. */
export const runTogether = () => runAll([["compare-twice-at-once", {}, (r) => r.cards.filter((c) => c.includes("5 shops")).length === 1 && r.cards.length === 2 && table().rows.length === 3]]);

export async function runAll(plan = PLAN) {
  const results = [];
  // Orders of an earlier run on the same server don't count.
  const earlierOrders = (await state()).orders.length;
  const now = async () => { const s = await state(); return { ...s, orders: s.orders.slice(earlierOrders) }; };
  for (const [name, options, check] of plan) {
    if (options.newChat) {
      document.querySelector("#ns-newchat").click();
      await wait(200);
    }
    for (const earlier of options.earlier || []) await chat(earlier);
    if (options.limit) setLimit(options.limit);
    const before = await now();
    const r = await chat(`[case:${name}] ${options.message || "I want 2 kg apples and 1 dozen bananas to 682001."}`, options);
    if (options.limit) setLimit(null);
    const s = await now();
    const leaks = s.canaryHits || s.model.withDetails || s.shopLog.some((q) => q.cookie_sent || q.authorization_sent);
    const sent = s.model.sizes.slice(before.model.sizes.length).map((x) => x.total);
    const pass = r.finished && Boolean(check(r, s, before.shopLog.length, before.orders.length)) && !leaks;
    results.push({ name: `${name}${options.earlier ? " (dozen in an older message)" : ""}${options.consent === "decline" ? " (declined)" : ""}${options.click === "decline" ? " (don't order)" : ""}${options.limit ? ` (limit ${options.limit})` : ""}`, pass, ms: r.ms, sent, ...(pass ? {} : { reply: r.reply.slice(0, 600), cards: r.cards, dialogs: r.dialogs, panel: r.panel.slice(0, 600), warnings: r.warnings }) });
  }
  const { sizes, ...model } = (await state()).model;
  return { passed: results.filter((r) => r.pass).length, of: results.length, results, model, lastCalls: sizes.slice(-3).map((x) => x.total) };
}

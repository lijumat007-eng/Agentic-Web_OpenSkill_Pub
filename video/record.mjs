// Films the real pages for the video, one shot per line of narration.json.
//
//   node video/record.mjs --voice <folder of wav files> --out <folder> --profile <folder> [--only shot,shot]
//   node video/record.mjs --key --profile <folder>
//
// It films the live sites, unless --page, --shop and --shady name others. It starts its own Chrome with
// its own profile and clicks through the pages. Pictures, mouse positions and zooms go to <out>/<shot>/;
// make.py turns them into the video. Waiting for an answer is left out.
// With --key it only opens an ordinary window, in which the narrator saves their own AI key, and closes
// it when that is done. The key stays in that profile folder; this program never reads it.
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);
const live = (name) => `https://${name}-199289338663.asia-south1.run.app`;
const PAGE = option("page", live("openskill-agent")), SHOP = option("shop", live("fresh-fruits"));
const KEY = flag("key"), VOICE = resolve(option("voice", ".")), OUT = resolve(option("out", ".")), PROFILE = resolve(option("profile"));
const ONLY = option("only", "")?.split(",").filter(Boolean);
const CHROME = option("chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe");
const SHADY = `#lifecycle-shops [data-origin="${option("shady", live("shady-fruit"))}"]`;
const SIZE = { width: 1440, height: 696, scale: 2 };
const PAUSE = Number(option("pause", "0.8")), SCRIPT = option("script", "narration.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const wavSeconds = async (path) => { const b = await readFile(path); return (b.length - 44) / b.readUInt32LE(28); };
const lines = JSON.parse(await readFile(join(HERE, SCRIPT), "utf8"));
const seconds = KEY ? {} : Object.fromEntries(await Promise.all(lines.map(async (l) => [l.shot, (await wavSeconds(join(VOICE, `${l.shot}.wav`))) + PAUSE + (l.hold || 0)])));

// Chrome over a pipe: no open port, so nothing else on this computer can drive it.
const chrome = spawn(CHROME, [...(KEY ? [] : ["--headless=new", `--force-device-scale-factor=${SIZE.scale}`]), "--remote-debugging-pipe", `--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", KEY ? "--window-size=1100,860" : `--window-size=${SIZE.width},${SIZE.height + 140}`, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const waiting = new Map(), listeners = new Set();
let id = 0, rest = Buffer.alloc(0);
chrome.stdio[4].on("data", (part) => {
  rest = Buffer.concat([rest, part]);
  for (let end; (end = rest.indexOf(0)) >= 0; rest = rest.subarray(end + 1)) {
    const m = JSON.parse(rest.subarray(0, end).toString());
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(m.error.message)); else w.ok(m.result); }
    else for (const l of listeners) l(m);
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); chrome.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`); });

class Tab {
  static async open(url) {
    const tab = new Tab();
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    ({ sessionId: tab.session } = await send("Target.attachToTarget", { targetId, flatten: true }));
    tab.target = targetId; tab.mouse = { x: 760, y: 420 };
    await tab.cdp("Page.enable");
    if (!KEY) await tab.cdp("Emulation.setDeviceMetricsOverride", { width: SIZE.width, height: SIZE.height, deviceScaleFactor: 0, mobile: false });
    if (!KEY) await tab.cdp("Emulation.setScrollbarsHidden", { hidden: true });
    await tab.go(url);
    return tab;
  }
  cdp(method, params) { return send(method, params, this.session); }
  async go(url) { await this.cdp("Page.navigate", { url }); await sleep(400); await this.until("document.readyState === 'complete'"); await sleep(1500); }
  async js(code) {
    const { result, exceptionDetails: e } = await this.cdp("Runtime.evaluate", { expression: `(async () => { ${/^\s*(return|const|let|for|if|await)/.test(code) ? code : `return ${code}`} })()`, awaitPromise: true, returnByValue: true });
    if (e) throw new Error(e.exception?.description || e.text);
    return result.value;
  }
  async until(code, ms = 20000) { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await this.js(code).catch(() => false)) return; throw new Error(`Waited too long for: ${code}`); }
  rect(selector) { return this.js(`const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height };`); }
}

// One shot at a time is filmed. Its clock stops while cut() waits for something.
let shot = null;
listeners.add((m) => {
  if (m.method !== "Page.screencastFrame") return;
  send("Page.screencastFrameAck", { sessionId: m.params.sessionId }, m.sessionId).catch(() => {});
  if (shot && m.sessionId === shot.tab.session && !shot.held) { const file = `${String(shot.frames.length).padStart(5, "0")}.jpg`; shot.frames.push({ t: now(), file }); shot.writes.push(writeFile(join(shot.folder, file), Buffer.from(m.params.data, "base64"))); }
});
const now = () => (shot.held || performance.now()) - shot.start - shot.skipped;
const address = async () => { const url = await shot.tab.js("location.href"); shot.events.push({ t: now(), type: "url", url: url.startsWith("file:") ? "" : url.split("#")[0] }); };
async function film(name, tab, play, url) {
  if (ONLY.length && !ONLY.includes(name)) { shot = { tab, frames: [], events: [], writes: [], held: 1, start: 0, skipped: 0, quick: true }; await play(); shot = null; return; }
  const folder = join(OUT, name);
  await rm(folder, { recursive: true, force: true }); await mkdir(folder, { recursive: true });
  await send("Target.activateTarget", { targetId: tab.target });
  shot = { tab, folder, frames: [], events: [{ t: 0, type: "at", ...tab.mouse }], writes: [], held: 0, start: performance.now(), skipped: 0 };
  // The first picture, taken at once: the screencast only sends a picture when something changes.
  const first = await tab.cdp("Page.captureScreenshot", { format: "jpeg", quality: 92 });
  shot.start = performance.now(); await writeFile(join(folder, "first.jpg"), Buffer.from(first.data, "base64")); shot.frames.push({ t: 0, file: "first.jpg" });
  await tab.cdp("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: SIZE.width * SIZE.scale, maxHeight: SIZE.height * SIZE.scale });
  if (url) shot.events.push({ t: 0, type: "url", url }); else await address();
  await play();
  const left = seconds[name] * 1000 - now(); if (left > 0) await sleep(left);
  const length = now() / 1000;
  await tab.cdp("Page.stopScreencast");
  await Promise.all(shot.writes);
  await writeFile(join(folder, "shot.json"), JSON.stringify({ length, voice: seconds[name], size: SIZE, frames: shot.frames, events: shot.events }));
  console.log(`${name.padEnd(12)} ${length.toFixed(1)} s for ${seconds[name].toFixed(1)} s of voice, ${shot.frames.length} pictures`);
  shot = null;
}
async function cut(wait) { if (shot.quick) return wait(); shot.held = performance.now(); await wait(); await sleep(250); shot.skipped += performance.now() - shot.held; shot.held = 0; const { data } = await shot.tab.cdp("Page.captureScreenshot", { format: "jpeg", quality: 92 }); const file = `cut${shot.frames.length}.jpg`; await writeFile(join(shot.folder, file), Buffer.from(data, "base64")); shot.frames.push({ t: now(), file }); await address(); }
const beat = (s) => sleep(shot.quick ? 0 : s * 1000);
async function move(x, y, s = 0.7) { const { tab } = shot; shot.events.push({ t: now(), type: "move", x, y, s }); tab.mouse = { x, y }; await beat(s); await tab.cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x, y }); }
async function click(selector, { s = 0.7, at = 0.5 } = {}) {
  const r = await shot.tab.rect(selector); if (!r) throw new Error(`Not on the page: ${selector}`);
  const x = r.x + r.w * at, y = r.y + r.h / 2; await move(x, y, s); await beat(0.12); shot.events.push({ t: now(), type: "click", x, y });
  for (const type of ["mousePressed", "mouseReleased"]) await shot.tab.cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
}
async function type(text, ms = 24) { for (const c of text) { await shot.tab.cdp("Input.insertText", { text: c }); await sleep(shot.quick ? 0 : ms); } }
/** Zoom in on part of the page, or out again with null. */
async function zoom(selector, pad = 40, s = 0.8) { const r = selector && await shot.tab.rect(selector); shot.events.push({ t: now(), type: "zoom", s, ...(r ? { x: r.x - pad, y: r.y - pad, w: r.w + pad * 2, h: r.h + pad * 2 } : { x: 0, y: 0, w: SIZE.width, h: SIZE.height }) }); }
const scroll = (selector, block = "start") => shot.tab.js(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ behavior: "smooth", block: "${block}" })`);
const mark = (selector, find) => shot.tab.js(`const e = [...document.querySelectorAll(${JSON.stringify(selector)})].${find}; document.querySelectorAll("[data-film]").forEach((x) => x.removeAttribute("data-film")); e.setAttribute("data-film", "")`);
const ALLOW = ".ns-consent:not([data-answer]) .ns-consent-actions button[data-d=allow]";

/** Nobody is answering any more. */
const IDLE = "document.querySelector('[data-turn-active]')?.dataset.turnActive !== 'true'";
const LONG = 150000;
const wanted = (...names) => !ONLY.length || names.some((n) => ONLY.includes(n));
const card = async () => { const tab = await Tab.open(pathToFileURL(join(HERE, "cards.html")).href); tab.mouse = { x: -100, y: -100 }; return tab; };

async function cards() {
  if (!wanted("intro", "how", "json", "end")) return;
  const tab = await card();
  await film("intro", tab, () => tab.js(`show("intro", [100, 300, 2800, 5300, 5300, 6000, 6600, 7200])`));
  // Heading, browser, two agents, code; three arrows; shops and the three of them; two lines below.
  await film("how", tab, () => tab.js(`show("how", [100, 5500, 7200, 8250, 11000, 2200, 8900, 12600, 300, 700, 1100, 1500, 13300, 14500])`));
  const from = `${SHOP}/.well-known/openskill-shop.json`;
  if (wanted("json")) { const contract = await (await fetch(from)).json(); await tab.js(`contract("openskill-shop.json", ${JSON.stringify(contract)})`); }
  await film("json", tab, () => tab.js(`(show("json", [100, 2900, 4750, 6700]), point([2900, 4750, 6700]))`), from);
  await film("end", tab, () => tab.js(`show("end", [100, 2000, 4900, 5100])`));
}

async function chat() {
  if (!wanted("ask", "allow", "refused", "checked", "choose", "order", "receipt", "bulk", "adviser", "basket")) return;
  const tab = await Tab.open(PAGE);
  if (await tab.js("document.querySelector('#assistant').classList.contains('needs-key')")) throw new Error("No AI key in this profile. Run with --key first.");
  // The whole chat with its input line, at the bottom of the picture.
  const chatInView = async () => { await tab.js("scrollBy({ top: document.querySelector('#ns-input').getBoundingClientRect().bottom - innerHeight + 22, behavior: 'instant' })"); await sleep(400); };
  await chatInView();
  await film("ask", tab, async () => { await beat(1.6); await click("#ns-input", { s: 0.6, at: 0.2 }); await type("Compare the price of 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to pincode 682001.", 10); await click("#ns-send", { s: 0.4 }); });
  await film("allow", tab, async () => { await cut(() => tab.until(`document.querySelector('${ALLOW}')`, LONG)); await zoom(".ns-consent:last-of-type", 60); await beat(1.5); await click(ALLOW); await beat(0.5); });
  await tab.until(`document.querySelector('.compare-refused') && ${IDLE}`, LONG); await chatInView();
  await film("refused", tab, async () => { const r = await tab.rect(".compare-refused"); await move(1000, 420, 0.8); await beat(1.4); await zoom(".compare-refused", 70, 1); await move(r.x + r.w - 40, r.y + r.h - 16, 1); });
  if (wanted("checked")) {
    await tab.js(`document.querySelector('#lifecycle-section').open = true`); await tab.js(`document.querySelector(${JSON.stringify(SHADY)}).scrollIntoView()`); await sleep(400);
    await film("checked", tab, async () => { const r = await tab.rect(SHADY); await move(r.x + 30, r.y + 170, 0.5); await move(r.x + 30, r.y + 330, 1.2); await zoom(`${SHADY} ol > li:last-child`, 90, 0.8); await move(r.x + 40, r.y + r.h - 8, 0.7); });
    await tab.js(`document.querySelector('#lifecycle-section').open = false`);
  }
  if (wanted("choose", "order", "receipt")) {
    await chatInView();
    await film("choose", tab, async () => { await click("#ns-input", { s: 0.4, at: 0.2 }); await type("Order it from Fresh Fruits.", 22); await click("#ns-send", { s: 0.4 }); });
    await film("order", tab, async () => {
      await cut(() => tab.until("document.querySelector('dialog[open] input')", LONG));
      for (const text of ["Sam", "9000000000", "12 Demo Lane, Kochi"]) { await mark("dialog[open] input", "filter((i) => !i.value)[0]"); await click("[data-film]", { s: 0.35, at: 0.2 }); await type(text, 18); }
      await mark("dialog[open] button", "find((b) => /^Send/.test(b.textContent.trim()))"); await scroll("[data-film]", "end"); await sleep(600); await click("[data-film]", { s: 0.7 });
    });
    await tab.until(`!document.querySelector('dialog[open]') && document.querySelector('#orders-list li') && ${IDLE}`, LONG);
    await tab.js("document.querySelector('#orders-heading').scrollIntoView({ block: 'center' })"); await sleep(400);
    await film("receipt", tab, async () => { const r = await tab.rect("#orders-list li"); await zoom("#orders-list", 110, 0.8); await move(r.x + 60, r.y + r.h + 8, 0.8); });
  }
  // A free AI plan has a limit per minute. Start each of the next questions with a fresh minute.
  if (wanted("bulk")) {
    if (wanted("ask")) await sleep(65000);
    await tab.js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'New chat').click()"); await sleep(800); await chatInView();
    await film("bulk", tab, async () => {
      await click("#ns-input", { s: 0.3, at: 0.2 }); await type("30 kg Shimla apples, delivered to 682001. Which shop is best?", 12); await click("#ns-send", { s: 0.3 });
      // The shops are already allowed when the earlier questions were filmed too.
      await cut(() => tab.until(`(document.querySelector('${ALLOW}')?.click(), /^30 kg/.test(document.querySelector('#compare p')?.textContent || '') && ${IDLE})`, LONG));
      await tab.js("document.querySelector('#compare').scrollIntoView()"); await beat(0.6); await zoom("#compare", 30, 0.9); await beat(1.5);
    });
  }
  if (wanted("adviser", "basket")) {
    if (wanted("ask", "bulk")) await sleep(65000);
    await tab.js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'New chat').click()"); await sleep(800); await chatInView();
    await film("adviser", tab, async () => { await click("#ns-input", { s: 0.3, at: 0.2 }); await type("I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.", 8); await click("#ns-send", { s: 0.3 }); await cut(() => tab.until(`document.querySelector('${ALLOW}')`, LONG)); await zoom(".ns-consent:last-of-type", 60); await beat(1.2); await click(ALLOW, { s: 0.6 }); await beat(0.3); });
    await tab.until(`(document.querySelector('${ALLOW}')?.click(), document.querySelector('#compare-heading').textContent === 'Suggested basket' && !document.querySelector('#compare').hidden && ${IDLE})`, LONG);
    await tab.js("document.querySelector('#compare').scrollIntoView()"); await sleep(600);
    await film("basket", tab, async () => { await zoom("#compare", 30, 0.9); const r = await tab.rect("#compare"); await move(r.x + r.w - 60, r.y + 130, 0.8); });
  }
  // What the AI wrote, to compare with the pictures afterwards.
  await writeFile(join(OUT, "answers.txt"), await tab.js("document.querySelector('#ns-msgs').innerText"));
}

/** With --bulk-without-ai, the 30 kilos are asked on the page that needs no key. */
async function bulkWithoutAI() {
  const tab = await Tab.open(`${PAGE}/buy.html#item=30+kg+Shimla+apples&pincode=682001`); await tab.js("scrollTo(0, 0)");
  await tab.until("!document.querySelector('#read').disabled");
  await film("bulk", tab, async () => {
    await click("#read", { s: 0.7 });
    await cut(async () => { await tab.until("!document.querySelector('#pick').hidden && [...document.querySelectorAll('#fruit input')].some((i) => i.value === '30')"); await mark("#fruit input", "find((i) => i.value === '30').parentElement"); await tab.js("document.querySelector('[data-film]').scrollIntoView({ block: 'center' })"); });
    await zoom("[data-film]", 160, 0.7); await beat(0.9); await zoom(null, 0, 0.4); await click("#pick button[type=submit]", { s: 0.6 });
    await cut(async () => { await tab.until("/its own agent made an offer/.test(document.querySelector('#offer-list').innerText)"); await tab.js("document.querySelector('#offers').scrollIntoView()"); });
    await beat(0.3); await zoom("#offers", 40, 0.9); await beat(1.5);
  });
}

/** The scenes that only demo.json has. All of them are the live sites, and none needs an AI key. It places one demo order. */
async function demo() {
  const said = (s) => sleep(shot.quick ? 0 : Math.max(0, s * 1000 - now())); // wait for this second of the voice
  const cardShots = async () => {
    const tab = await card();
    await film("thesis", tab, () => tab.js(`show("thesis", [100, 2200, 4100, 6800, 8000])`));
    await film("web", tab, () => tab.js(`show("web", [100, 200, 1200, 2000, 2700, 5500])`));
    const from = `${SHOP}/.well-known/openskill-shop.json`, contract = await (await fetch(from)).json();
    await tab.js(`contract("openskill-shop.json", ${JSON.stringify(contract)})`);
    await film("json", tab, () => tab.js(`(show("json", [100, 2400, 4100, 4900]), point([2400, 4100, 4900]))`), from);
    await film("how", tab, () => tab.js(`show("how", [100, 200, 1100, 1500, 2500, 400, 1900, 4300, 400, 500, 600, 700, 4700, 5100])`));
    const call = async (name, args) => (await (await fetch(`${option("connector", live("openskill-connector"))}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json()).result.structuredContent;
    const { offers } = await call("compare_prices", { items: [{ name: "Nagpur oranges", quantity: 2, unit: "kg" }, { name: "Pineapple", quantity: 1, unit: "piece" }], pincode: "682001" });
    const order = await call("prepare_order", { shop: offers[0].origin, items: offers[0].lines.map(({ id, quantity, unit }) => ({ id, quantity, unit })), pincode: "682001" });
    await tab.js(`const rows = document.querySelector("#call-offers"); document.querySelector("#call-1").textContent = "compare_prices  →  ${offers.length} offers"; document.querySelector("#call-2").textContent = "prepare_order  →  a link for me to approve. Nothing is ordered yet";
      rows.replaceChildren(...${JSON.stringify(offers.map((o) => [o.shop, `${o.lines.map((l) => `${l.name} ₹${l.line_total}`).join(", ")}, delivery ₹${o.delivery_fee}`, `₹${o.total}`]))}.map((r) => { const tr = document.createElement("tr"); tr.append(...r.map((t) => Object.assign(document.createElement("td"), { textContent: t }))); return tr; }));`);
    await film("assistant", tab, () => tab.js(`show("assistant", [100, 500, 1500, 2000, 3400, 2200])`));
    await film("end", tab, () => tab.js(`show("end", [100, 1400, 4100, 4300])`));
    const page = await Tab.open(order.approval_link);
    await page.until("!document.querySelector('#order').hidden"); await page.js("document.querySelector('#title').scrollIntoView()"); await sleep(300);
    await film("approve", page, async () => { const r = await page.rect("#sums"); await move(r.x + r.w - 30, r.y + r.h + 6, 0.8); await beat(0.3); await page.js("document.querySelector('#details').scrollIntoView({ behavior: 'smooth', block: 'end' })"); await beat(0.8); const b = await page.rect("#approve"); await move(b.x + b.w * 0.6, b.y + b.h * 0.6, 0.6); });
  };
  const sites = async () => {
    const tab = await Tab.open(PAGE); await tab.js("scrollTo(0, 0)");
    await film("sites", tab, async () => {
      const times = option("sites-at", "3.3,5.8,8.8,9.95").split(",").map(Number);
      for (const [i, name] of ["fresh-fruits", "harbour-fruits", "nila-fruits", "shady-fruit"].entries()) { await said(times[i]); await cut(() => tab.go(live(name))); await beat(0.35); await tab.js("scrollBy({ top: 40, behavior: 'smooth' })"); }
    });
    await tab.go(PAGE);
    await tab.js("const a = document.querySelector('#add-address'); document.querySelector('#add-section').open = true; document.querySelector('#add-own').open = true; a.spellcheck = false; a.scrollIntoView({ block: 'center' });"); await sleep(400);
    await film("nila", tab, async () => {
      await zoom("#add-controls", 120, 0.6); await click("#add-address", { s: 0.5, at: 0.3 }); await type(live("nila-fruits"), 4); await click("#add-save", { s: 0.4 });
      await cut(async () => { await sleep(1500); await tab.until("/Passed the checks/.test(document.querySelector('#known-shops')?.textContent || '')"); await tab.js("const a = document.querySelector('#add-section'); a.open = true; a.scrollIntoView()"); });
      await zoom("#known-shops > li", 70, 0.6); await beat(1.4);
    });
  };
  const fruits = async () => {
    const tab = await Tab.open(`${PAGE}/buy.html#item=5+kg+Totapuri+mangoes&item=1+kg+Green+grapes&pincode=682001`); await tab.js("scrollTo(0, 0)"); await tab.until("!document.querySelector('#read').disabled");
    await film("fruits", tab, async () => {
      await click("#read", { s: 0.6 });
      await cut(() => tab.until("!document.querySelector('#pick').hidden")); await tab.js("document.querySelector('#pick button[type=submit]').scrollIntoView({ block: 'end' }); scrollBy(0, 24)"); await beat(0.9);
      await click("#pick button[type=submit]", { s: 0.5 }); await cut(async () => { await tab.until("!document.querySelector('#offers').hidden"); await tab.js("document.querySelector('#offers').scrollIntoView()"); }); await beat(1.2);
    });
    console.log((await tab.js("document.querySelector('#offers').innerText")).replace(/\s+/g, " ").slice(0, 500));
    await film("fruits2", tab, async () => {
      await mark("#offer-list button", "find((b) => /Harbour/.test(b.textContent))"); await click("[data-film]", { s: 0.4 });
      await cut(async () => { await tab.until("!document.querySelector('#order').hidden"); const v = ["Sam", "9000000000", "12 Demo Lane, Kochi"]; for (const [i, text] of v.entries()) { await mark("#fields input", `filter((i) => !i.readOnly && !i.value)[0]`); await tab.js("document.querySelector('[data-film]').focus()"); await tab.cdp("Input.insertText", { text }); } await tab.js("document.querySelector('#details').scrollIntoView({ block: 'end' })"); });
      await beat(0.5); await click("#approve", { s: 0.5 });
      await cut(async () => { await tab.until("/Order placed/.test(document.querySelector('#title').textContent + document.querySelector('main').innerText)"); await tab.js("scrollTo(0, 0)"); }); await zoom("#status", 60, 0.5); await beat(1);
    });
    console.log(await tab.js("document.querySelector('#status').innerText"));
  };
  const only = (...names) => !ONLY.length || names.some((n) => ONLY.includes(n));
  if (only("thesis", "web", "json", "how", "assistant", "end", "approve")) await cardShots();
  if (only("sites", "nila")) await sites();
  if (only("fruits", "fruits2")) await fruits();
}

async function maker() {
  if (!wanted("make", "pin")) return;
  const tab = await Tab.open(PAGE); await tab.js("scrollTo(0, 0)");
  if (SCRIPT !== "demo.json") await film("make", tab, async () => {
    await mark("a", "find((a) => /Make your shop.s contract/.test(a.textContent))"); await beat(0.3); await click("[data-film]", { s: 0.6 });
    await cut(() => tab.until("location.pathname.endsWith('make.html') && document.querySelector('#answer')?.textContent"));
    await click("#name", { s: 0.5, at: 0.6 }); await tab.js("const n = document.querySelector('#name'); n.spellcheck = false; n.select()"); await type("Kadal Fruits", 40); await beat(0.2); await scroll("#break-title"); await beat(0.7); await zoom("#verdict", 60, 0.7);
  });
  if (SCRIPT === "demo.json") {
    await tab.go(`${PAGE}/make.html`);
    await film("make", tab, async () => {
      await click("#name", { s: 0.4, at: 0.6 }); await tab.js("const n = document.querySelector('#name'); n.spellcheck = false; n.select()"); await type("Kadal Fruits", 12); await beat(0.2);
      await cut(() => tab.js("document.querySelector('#break-title').scrollIntoView()")); await beat(0.1); await zoom("#verdict", 60, 0.5); await beat(1.1);
    });
  }
  await film("pin", tab, async () => { await zoom(null, 0, 0.3); await mark("#switches label", "find((l) => l.textContent.includes('UPI PIN'))"); await click("[data-film]", { s: 0.7, at: 0.1 }); await beat(0.2); await zoom("#verdict", 60, 0.7); });
}

let failed = 0;
try {
  if (KEY) {
    const tab = await Tab.open(PAGE); await tab.js("document.querySelector('#assistant').scrollIntoView()");
    console.log("Waiting for the AI key in the Chrome window, up to 30 minutes.");
    await tab.until("!document.querySelector('#assistant').classList.contains('needs-key')", 1800000); await sleep(3000);
    console.log("A key is saved. The window closes now.");
  } else if (SCRIPT === "demo.json") { await demo(); await maker(); if (wanted("bulk")) await bulkWithoutAI(); } else { await cards(); await maker(); if (flag("bulk-without-ai")) await bulkWithoutAI(); else await chat(); }
} catch (e) { failed = 1; console.error(String(e.message || e).slice(0, 300));
} finally {
  await send("Browser.close").catch(() => {});
}
process.exit(failed);

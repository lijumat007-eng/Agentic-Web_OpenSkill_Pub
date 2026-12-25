// Films the real pages for the video, one shot per line of narration.json.
//
//   node video/record.mjs --voice <folder of wav files> --out <folder> --profile <folder>
//     [--page http://127.0.0.1:8084] [--shop http://localhost:8090] [--show] [--key] [--only shot,shot]
//
// It starts its own Chrome with its own profile and clicks through the pages. Pictures, mouse
// positions and zooms go to <out>/<shot>/; make.py turns them into the video. Waiting for an answer
// is left out. With --key it first waits until the narrator has saved an AI key in that window.
import { spawn } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const option = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const flag = (name) => process.argv.includes(`--${name}`);
const PAGE = option("page", "http://127.0.0.1:8084"), SHOP = option("shop", "http://localhost:8090");
const VOICE = resolve(option("voice")), OUT = resolve(option("out")), PROFILE = resolve(option("profile"));
const ONLY = option("only", "")?.split(",").filter(Boolean);
const CHROME = option("chrome", "C:/Program Files/Google/Chrome/Application/chrome.exe");
const SHADY = `#lifecycle-shops [data-origin="${option("shady", SHOP.replace(/0$/, "1"))}"]`;
const SIZE = { width: 1440, height: 720, scale: 2 };
const PAUSE = 0.3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const wavSeconds = async (path) => { const b = await readFile(path); return (b.length - 44) / b.readUInt32LE(28); };
const lines = JSON.parse(await readFile(join(HERE, "narration.json"), "utf8"));
const seconds = Object.fromEntries(await Promise.all(lines.map(async (l) => [l.shot, (await wavSeconds(join(VOICE, `${l.shot}.wav`))) + PAUSE])));

// Chrome over a pipe: no open port, so nothing else on this computer can drive it.
const chrome = spawn(CHROME, [...(flag("show") ? [] : ["--headless=new"]), "--remote-debugging-pipe", `--user-data-dir=${PROFILE}`, "--no-first-run", "--no-default-browser-check", "--disable-sync", `--force-device-scale-factor=${SIZE.scale}`, "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--window-size=${SIZE.width},${SIZE.height + 140}`, "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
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
    await tab.cdp("Emulation.setDeviceMetricsOverride", { width: SIZE.width, height: SIZE.height, deviceScaleFactor: 0, mobile: false });
    await tab.cdp("Emulation.setScrollbarsHidden", { hidden: true });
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
async function film(name, tab, play) {
  if (ONLY.length && !ONLY.includes(name)) { shot = { tab, frames: [], events: [], writes: [], held: 1, start: 0, skipped: 0, quick: true }; await play(); shot = null; return; }
  const folder = join(OUT, name);
  await rm(folder, { recursive: true, force: true }); await mkdir(folder, { recursive: true });
  await send("Target.activateTarget", { targetId: tab.target });
  shot = { tab, folder, frames: [], events: [{ t: 0, type: "at", ...tab.mouse }], writes: [], held: 0, start: performance.now(), skipped: 0 };
  // The first picture, taken at once: the screencast only sends a picture when something changes.
  const first = await tab.cdp("Page.captureScreenshot", { format: "jpeg", quality: 92 });
  shot.start = performance.now(); await writeFile(join(folder, "first.jpg"), Buffer.from(first.data, "base64")); shot.frames.push({ t: 0, file: "first.jpg" });
  await tab.cdp("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: SIZE.width * SIZE.scale, maxHeight: SIZE.height * SIZE.scale });
  await play();
  const left = seconds[name] * 1000 - now(); if (left > 0) await sleep(left);
  const length = now() / 1000;
  await tab.cdp("Page.stopScreencast");
  await Promise.all(shot.writes);
  await writeFile(join(folder, "shot.json"), JSON.stringify({ length, voice: seconds[name], size: SIZE, frames: shot.frames, events: shot.events }));
  console.log(`${name.padEnd(12)} ${length.toFixed(1)} s for ${seconds[name].toFixed(1)} s of voice, ${shot.frames.length} pictures`);
  shot = null;
}
async function cut(wait) { if (shot.quick) return wait(); shot.held = performance.now(); await wait(); await sleep(250); shot.skipped += performance.now() - shot.held; shot.held = 0; const { data } = await shot.tab.cdp("Page.captureScreenshot", { format: "jpeg", quality: 92 }); const file = `cut${shot.frames.length}.jpg`; await writeFile(join(shot.folder, file), Buffer.from(data, "base64")); shot.frames.push({ t: now(), file }); }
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

try {
  const wanted = (...names) => !ONLY.length || names.some((n) => ONLY.includes(n));
  if (wanted("intro-why", "intro-built")) {
    const cards = await Tab.open(pathToFileURL(join(HERE, "cards.html")).href); cards.mouse = { x: -100, y: -100 };
    await film("intro-why", cards, () => cards.js(`show("intro-why", [100, 300, 3000, 6300, 6300, 8800, 10200, 11600])`));
    await film("intro-built", cards, () => cards.js(`show("intro-built", [100, 700, 3000, 4900, 7000])`));
  }
  if (wanted("ask", "allow", "refused", "checked", "choose", "order", "desk", "adviser", "basket")) {
    const chat = await Tab.open(PAGE);
    if (flag("key")) { console.log("Waiting for the AI key in the Chrome window (up to 10 minutes)."); await chat.until("!document.querySelector('#assistant').classList.contains('needs-key')", 600000); await chat.go(PAGE); }
    // The whole chat with its input line, at the bottom of the picture.
    const chatInView = async () => { await chat.js("scrollBy({ top: document.querySelector('#ns-input').getBoundingClientRect().bottom - innerHeight + 22, behavior: 'instant' })"); await sleep(400); };
    await chatInView();
    await film("ask", chat, async () => { await click("#ns-input", { s: 0.4, at: 0.2 }); await type("Compare the price of 2 kg Shimla apples and 1 dozen Nendran bananas, delivered to pincode 682001.", 5); await click("#ns-send", { s: 0.3 }); });
    await film("allow", chat, async () => { await cut(() => chat.until(`document.querySelector('${ALLOW}')`)); await zoom(".ns-consent:last-of-type", 60); await beat(1.6); await click(ALLOW); await beat(0.4); await cut(() => chat.until("!document.querySelector('#compare').hidden && document.querySelector('.compare-refused')", 90000)); await zoom(null); });
    await chat.until("!document.querySelector('.ns-typing, .ns-busy') && !document.querySelector('#ns-send').disabled", 90000).catch(() => {});
    await chat.js("document.querySelector('#compare').scrollIntoView()"); await sleep(400);
    await film("refused", chat, async () => { await move(1240, 250, 0.9); await beat(2.2); const r = await chat.rect(".compare-refused"); await zoom(".compare-refused", 70, 1); await move(r.x + r.w - 40, r.y + r.h - 16, 1); });

    if (wanted("checked")) {
      await chat.js("document.querySelector('#lifecycle-section').open = true; ");
      await chat.js(`document.querySelector(${JSON.stringify(SHADY)}).scrollIntoView()`); await sleep(400);
      await film("checked", chat, async () => { const r = await chat.rect(SHADY); await zoom(SHADY, 20, 0.8); await move(r.x + 30, r.y + 170, 0.8); await move(r.x + 30, r.y + 330, 2); await beat(0.8); await move(r.x + 40, r.y + r.h - 50, 0.8); });
    }
    if (wanted("choose", "order", "desk")) {
      await chat.js("document.querySelector('#compare').scrollIntoView()"); await sleep(400);
      await film("choose", chat, async () => { await zoom(".compare-best", 120, 0.8); const r = await chat.rect(".compare-best"); await move(r.x + r.w - 40, r.y + 24, 0.8); await beat(2.2); await zoom(null); await chatInView(); await click("#ns-input", { at: 0.2 }); await type("Order it from Fresh Fruits.", 26); await click("#ns-send", { s: 0.3 }); });
      await film("order", chat, async () => {
        await cut(() => chat.until("document.querySelector('dialog[open] input')", 90000)); await zoom("dialog[open]", 30, 0.6);
        for (const [n, text] of ["Sam", "9000000000", "12 Demo Lane, Kochi"].entries()) { await mark("dialog[open] input", `filter((i) => !i.value)[0]`); await click("[data-film]", { s: 0.35, at: 0.2 }); await type(text, 18); if (n === 2) await beat(0.2); }
        await mark("dialog[open] button", "find((b) => /^Send/.test(b.textContent.trim()))"); await scroll("[data-film]", "end"); await sleep(600); await click("[data-film]", { s: 0.7 }); await beat(0.5);
      });
      await chat.until("!document.querySelector('dialog[open]')");
      if (wanted("desk")) { await sleep(1500); const desk = await Tab.open(`${SHOP}/seller`); await film("desk", desk, async () => { await move(420, 330, 0.8); }); }
    }
    if (wanted("adviser", "basket")) {
      await sleep(2500); await send("Target.activateTarget", { targetId: chat.target });
      await chat.js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'New chat').click()"); await sleep(800);
      await chatInView();
      await film("adviser", chat, async () => { await click("#ns-input", { s: 0.3, at: 0.2 }); await type("I need fruit for an Onam lunch for 12 guests, budget ₹1,500. Ask Harbour Fruits for advice.", 14); await click("#ns-send", { s: 0.3 }); await cut(() => chat.until(`document.querySelector('${ALLOW}')`, 90000)); await zoom(".ns-consent:last-of-type", 60); await beat(1.4); await click(ALLOW, { s: 0.6 }); await beat(0.3); });
      await chat.until(`(document.querySelector('${ALLOW}')?.click(), document.querySelector('#compare-heading').textContent === 'Suggested basket' && !document.querySelector('#compare').hidden)`, 90000);
      await chat.js("document.querySelector('#compare').scrollIntoView()"); await sleep(600);
      await film("basket", chat, async () => { await zoom("#compare", 60, 0.9); const r = await chat.rect("#compare"); await move(r.x + r.w - 60, r.y + 200, 1); });
    }
  }
  if (wanted("contract")) {
    const shop = await Tab.open(SHOP); await film("contract", shop, async () => { await mark("a", "find((a) => a.textContent.trim() === 'Our shop contract')"); await beat(0.5); await click("[data-film]", { s: 0.8 }); });
  }
  if (wanted("make", "pin")) {
    const make = await Tab.open(PAGE);
    await make.js("scrollTo(0, 0)");
    await film("make", make, async () => {
      await mark("a", "find((a) => /Make your shop.s contract/.test(a.textContent))"); await beat(0.6); await click("[data-film]", { s: 0.6 });
      await cut(() => make.until("location.pathname.endsWith('make.html') && document.querySelector('#answer')?.textContent"));
      await click("#name", { s: 0.5, at: 0.6 }); await make.js("const n = document.querySelector('#name'); n.spellcheck = false; n.select()"); await type("Kadal Fruits", 50); await beat(0.4); await scroll("#break-title"); await beat(0.8); await zoom("#verdict", 60, 0.8);
    });
    await film("pin", make, async () => { await zoom(null, 0, 0.4); await mark("#switches label", "find((l) => l.textContent.includes('UPI PIN'))"); await click("[data-film]", { s: 0.9, at: 0.1 }); await beat(0.3); await zoom("#verdict", 60, 0.8); });
  }
  if (wanted("end")) { const card = await Tab.open(pathToFileURL(join(HERE, "cards.html")).href); card.mouse = { x: -100, y: -100 }; await film("end", card, () => card.js(`show("end", [100, 1400, 4200, 4200])`)); }
} finally {
  await send("Browser.close").catch(() => {});
}
process.exit(0);

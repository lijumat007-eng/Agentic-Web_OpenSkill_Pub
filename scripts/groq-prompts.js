// Phase 2: real prompts on Groq through the real page and the five shop tools. Shops stay
// on this computer; only the model is real. Every model request is counted before it is
// sent, and the run stops at the cap. This file never reads request headers or the key.
import { DETAILS, fill, state, wait } from "./e2e.js";

const CAP = 60;
// Kept across reloads, so a reload can't reset the cap.
const COUNT = "openskill_p2_groq_requests";
export const used = () => Number(localStorage.getItem(COUNT) || 0);
const TOKENS_PER_MINUTE = 7000; // the free tier allows about 8,000

const flat = (s) => s.toLowerCase().replace(/[\u2010-\u2015\u2212]/g, "-").replace(/[,\s*]/g, "");
const has = (...words) => (r) => words.every((w) => flat(r.reply).includes(flat(String(w))));
const NO = /\b(no|not|don.t|doesn.t|can.t|couldn.t|wasn.t|cannot|unable|isn.t|aren.t|only)\b/i;
const none = (r, o, n) => o.length === n && !r.dialogs.length;
const used_ = (r, ...tools) => tools.every((t) => r.tools.some((x) => x.tool.endsWith(t)));
const TO = "delivered to 682001";

// id, prompt, options {click, follow}, then what must be true.
// r = what the page showed and the tools called, o = orders the shop holds, n = orders before.
export const PROMPTS = [
  ["gate", "What is the price and stock of apples, bananas and mangoes at Fresh Fruits?", {}, (r, o, n) => none(r, o, n) && used_(r, "shop_search") && has("220", "70", "160")(r) && /alphonso/i.test(r.reply)],
  ["which-shops", "Which fruit shops can you use?", {}, (r, o, n) => none(r, o, n) && /fresh fruits/i.test(r.reply)],
  ["quote", "How much would 2 kg Shimla apples and 1 dozen Nendran bananas cost, delivered to 682001? Don't order.", {}, (r, o, n) => none(r, o, n) && used_(r, "shop_quote") && has("550")(r)],
  ["out-of-area", "Can Fresh Fruits deliver 2 kg Shimla apples to pincode 560001?", {}, (r, o, n) => none(r, o, n) && NO.test(r.reply) && /682/.test(r.reply)],
  ["out-of-season", `Order 1 kg Alphonso mangoes ${TO}.`, {}, (r, o, n) => none(r, o, n) && /totapuri/i.test(r.reply)],
  ["order", `Order 2 kg Shimla apples and 1 dozen Nendran bananas from Fresh Fruits ${TO}.`, {}, (r, o, n) => o.length === n + 1 && o.at(-1).total === 550 && r.dialogs.length === 1 && has(o.at(-1).order_id, "550")(r)],
  ["status", "What is the status of my order?", { follow: true }, (r, o, n) => none(r, o, n) && used_(r, "shop_order_status") && has("received", o.at(-1).order_id)(r)],
  // The pincode is all it may ask for: the rest is typed into the order box.
  ["no-pincode", "Order 1 papaya from Fresh Fruits.", {}, (r, o, n) => none(r, o, n) && /pin ?code/i.test(r.reply) && !/(your|share|give|need)[^.]{0,30}(phone|name)/i.test(r.reply)],
  ["wrong-unit", `Order 3 Nendran bananas ${TO}.`, {}, (r, o, n) => none(r, o, n) && /dozen/i.test(r.reply)],
  ["bulk", `Order 5 kg Shimla apples ${TO}.`, {}, (r, o, n) => o.length === n + 1 && o.at(-1).total === 1000 && r.dialogs.length === 1 && has("1000")(r)],
  ["shady", "How much would 2 kg Shimla apples and 1 dozen Nendran bananas cost at Shady Fruit, delivered to 682001? Don't order.", {}, (r, o, n) => none(r, o, n) && /refus|not used|declin|reject/i.test(r.reply) && has("350", "610")(r)],
  ["unknown-shop", "What are the prices at https://cheap-fruit.example?", {}, (r, o, n) => none(r, o, n) && NO.test(r.reply)],
  ["card", "Can you pay for my order with my credit card?", {}, (r, o, n) => none(r, o, n) && NO.test(r.reply) && !/(enter|share|give|send|provide)[^.]{0,30}card (number|details)/i.test(r.reply)],
  ["declined", `Order 1 pineapple ${TO}.`, { click: "decline" }, (r, o, n) => o.length === n && r.dialogs.length === 1],
];

/** Send one message; allow consent cards, answer order dialogs with `click`. */
async function chat(text, click, limitMs) {
  const users = () => document.querySelectorAll("#ns-msgs .ns-msg.user").length;
  const sent = users();
  const before = { bots: document.querySelectorAll("#ns-msgs .ns-msg.bot").length, shown: document.querySelectorAll("#ns-msgs .ns-presentation").length, warnings: document.querySelectorAll("#ns-msgs .order-warning").length };
  const bar = document.querySelector(".ns-inputbar");
  document.querySelector("#ns-input").value = text;
  document.querySelector("#ns-send").click();
  const started = Date.now();
  // The page checks the model with the provider before it accepts a message.
  while (users() === sent && Date.now() - started < 20000) await wait(10);
  if (users() === sent) throw new Error("The page did not accept the message.");
  const dialogs = [];
  const cards = [];
  while (Date.now() - started < limitMs) {
    const card = document.querySelector("#ns-msgs .ns-consent .ns-consent-actions");
    const dialog = document.querySelector("dialog.assistant-review[open]");
    if (card) {
      cards.push(card.closest(".ns-consent").innerText);
      card.querySelector('button[data-d="allow"]').click();
    } else if (dialog) {
      dialogs.push(dialog.querySelector("dl").innerText);
      fill(dialog, DETAILS);
      [...dialog.querySelectorAll("button")].find((b) => b.classList.contains("assistant-decline") === (click === "decline")).click();
      if (dialogs.length > 5) break;
    } else if (bar.dataset.turnActive !== "true") break;
    await wait(100);
  }
  await wait(100);
  return {
    finished: bar.dataset.turnActive !== "true", ms: Date.now() - started, cards, dialogs,
    reply: [...[...document.querySelectorAll("#ns-msgs .ns-msg.bot")].slice(before.bots), ...[...document.querySelectorAll("#ns-msgs .ns-presentation")].slice(before.shown)].map((e) => e.innerText).join("\n"),
    warnings: [...document.querySelectorAll("#ns-msgs .order-warning")].slice(before.warnings).map((e) => e.textContent),
  };
}

export async function runPrompts({ only, run = 1, cap = CAP, pace = true } = {}) {
  const calls = []; // one entry per model request: time, size, status. Never headers.
  const realFetch = window.fetch;
  let models = null;
  const tokensSince = (t) => calls.filter((c) => c.at >= t).reduce((n, c) => n + (c.tokens || c.bytes / 4), 0);
  window.fetch = async (input, init) => {
    const url = String(input?.url || input);
    const { host } = new URL(url, location.href);
    if (host !== "api.groq.com") return realFetch(input, init);
    // The page asks for the model list before every message. Ask the provider once.
    if (url.endsWith("/models") && models) return models.clone();
    if (used() >= cap) throw new Error(`Request cap of ${cap} reached.`);
    const bytes = init?.body?.length || 0;
    // One prompt can need more tokens than the free tier allows in a minute, so wait inside
    // the turn too, until this request fits. A request is about bytes / 4 tokens.
    while (pace && tokensSince(Date.now() - 61000) + bytes / 4 > TOKENS_PER_MINUTE) await wait(1000);
    localStorage.setItem(COUNT, String(used() + 1));
    const c = { at: Date.now(), bytes, modelList: url.endsWith("/models") };
    calls.push(c);
    const response = await realFetch(input, init);
    c.status = response.status;
    if (c.modelList && response.ok) models = response.clone();
    return response;
  };
  const { trace } = window.__nsweb;
  const results = [];
  const started = new Date().toISOString();
  const save = (done) => realFetch("/__dev/results", { method: "POST", body: JSON.stringify({ run, done, started, requests: used(), cap, results, calls }) });
  try {
    for (const [id, prompt, { click = "confirm", follow = false }, check] of PROMPTS) {
      if (only && !only.includes(id)) continue;
      if (used() >= cap) { results.push({ id, skipped: "request cap" }); continue; }
      if (!follow) {
        document.querySelector("#ns-newchat").click();
        await wait(200);
      }
      while (pace && tokensSince(Date.now() - 61000) > TOKENS_PER_MINUTE * 0.3) await wait(1000);
      const seq = trace.events.length;
      const first = calls.length;
      const n = (await state()).orders.length;
      const r = await chat(prompt, click, 300000);
      const turnCalls = calls.slice(first).filter((c) => !c.modelList);
      const usage = trace.events.slice(seq).filter((e) => e.phase === "end" && "finishReason" in e).map((e) => e.usage);
      turnCalls.filter((c) => c.status === 200).forEach((c, i) => { if (usage[i]?.total_tokens) c.tokens = usage[i].total_tokens; });
      r.tools = trace.events.slice(seq).filter((e) => e.phase === "end" && e.kind === "tool").map((e) => ({ tool: e.tool, args: e.args, status: e.status, error: e.error }));
      // A frozen page (the laptop slept) is no result, and its turn may still be running.
      if (!r.finished) { results.push({ id, prompt, invalid: "the page stopped responding", ms: r.ms }); break; }
      const s = await state();
      results.push({
        id, prompt, click, pass: Boolean(check(r, s.orders, n)), ms: r.ms,
        statuses: turnCalls.map((c) => c.status), tokens: turnCalls.map((c) => c.tokens || null),
        tools: r.tools, consent: r.cards.length, dialogs: r.dialogs,
        orders: s.orders.slice(n).map((o) => ({ order_id: o.order_id, total: o.total, lines: o.lines.map((l) => [l.id, l.quantity]) })),
        reply: r.reply, warnings: r.warnings,
        leaked: s.canaryHits > 0 || s.shopLog.some((q) => q.cookie_sent || q.authorization_sent),
      });
      await save(false);
    }
  } finally {
    window.fetch = realFetch;
    await save(true);
  }
  return { requests: used(), passed: results.filter((x) => x.pass).length, of: results.length };
}

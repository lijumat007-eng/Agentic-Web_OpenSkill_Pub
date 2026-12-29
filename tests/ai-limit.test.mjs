// Waiting out an AI provider's per-minute limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { AI_PROVIDERS } from "../scripts/csp.mjs";
import { isUsedUp, patientFetch, waitMs } from "../site/ai-limit.js";
import { OpenRouterConnect } from "../site/runtime/openrouter-connect.js";
import { OtariConnect } from "../site/runtime/otari-connect.js";

globalThis.location = { href: "https://site.example/" };
const AI = "https://api.example/openai/v1/chat/completions";
const limited = (wait) => new Response(JSON.stringify({ error: { message: `Rate limit reached. Please try again in ${wait}.` } }), { status: 429 });
const post = (more = {}) => ({ method: "POST", body: '{"a":1}', ...more });

test("reads how long to wait, and gives up when waiting won't help", () => {
  assert.equal(waitMs("Please try again in 7.66s. Need more tokens?"), 8160);
  assert.equal(waitMs("Please try again in 820ms."), 1320);
  assert.equal(waitMs("Please try again in 1m2s."), 62500);
  assert.equal(waitMs("Please retry in 34.07s."), 34570);
  assert.equal(waitMs("", "20"), 20500);
  for (const [text, header] of [["Please try again in 2h14m3.5s."], ["Please try again in 12m."], ["You exceeded your current quota."], ["", "86400"], ["try again in a while"], [""]]) assert.equal(waitMs(text, header), null, text);
});

// OpenRouter names the moment inside the reply, because a page can't read its headers.
const openRouter = (message, inMs) => JSON.stringify({ error: { message, code: 429, metadata: { headers: { "X-RateLimit-Limit": "20", "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(Date.now() + inMs) } } } });
const GOOGLE_DAY = '[{"error":{"code":429,"message":"You exceeded your current quota. Please retry in 23.4s.","details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}]';

test("reads the moment OpenRouter names, and waits a little when it is only busy", () => {
  const ms = waitMs(openRouter("Rate limit exceeded: free-models-per-min. ", 30_000));
  assert.ok(ms > 29_500 && ms <= 30_500, String(ms));
  assert.equal(waitMs(openRouter("Rate limit exceeded: free-models-per-min. ", -5_000)), 500);
  assert.equal(waitMs(openRouter("Rate limit exceeded: free-models-per-day. ", 9 * 3_600_000)), null);
  assert.equal(waitMs('{"error":{"message":"Provider returned error","code":429,"metadata":{"raw":"a-model:free is temporarily rate-limited upstream. Please retry shortly."}}}'), 8500);
  assert.equal(waitMs(GOOGLE_DAY), null);
});

test("knows a used-up allowance from a short wait and from an unclear reply", () => {
  for (const [status, text] of [[429, openRouter("Rate limit exceeded: free-models-per-day. ", 9 * 3_600_000)], [429, "tokens per day (TPD): Limit 200000. Please try again in 7m12s."], [429, "You exceeded your current quota, please check your plan."], [429, GOOGLE_DAY], [402, "This request requires more credits."]]) assert.equal(isUsedUp(status, text), true, text);
  for (const [status, text] of [[429, openRouter("Rate limit exceeded: free-models-per-min. ", 30_000)], [429, "tokens per day (TPD): Limit 200000. Please try again in 20s."], [429, "You exceeded your current quota. Please retry in 23.4s."], [429, "Too many requests"], [429, ""], [500, "daily"], [401, "credit"]]) assert.equal(isUsedUp(status, text), false, text);
});

test("tells the page when the allowance is used up, and never when waiting can help", async () => {
  const run = async (status, body) => {
    let told = 0; let n = 0;
    const reply = await patientFetch(async () => { n++; return new Response(body, { status }); }, () => {}, () => told++)(AI, post());
    assert.equal(await reply.text(), body); // the provider's own reply still reaches the chat
    return [reply.status, n, told];
  };
  assert.deepEqual(await run(429, "Please try again in 2h."), [429, 1, 1]);
  assert.deepEqual(await run(402, "Insufficient credits"), [402, 1, 1]);
  assert.deepEqual(await run(429, "Please try again in 1ms."), [429, 4, 0]);
  assert.deepEqual(await run(500, "daily"), [500, 1, 0]);
});

test("the page may contact every AI provider its settings offer", async () => {
  const ui = await readFile(new URL("../site/runtime/ui.js", import.meta.url), "utf8");
  const listed = [...ui.matchAll(/router: "(https:[^"]+)"/g)].map((m) => m[1]);
  assert.ok(listed.length >= 4, "the runtime's list of providers wasn't found");
  const connect = [OtariConnect.TOKEN_URL, OtariConnect.ROUTER, OtariConnect.EU_ROUTER, ...Object.values(Object.getOwnPropertyDescriptors(OpenRouterConnect)).map((d) => d.value).filter((v) => typeof v === "string" && v.startsWith("https:"))];
  assert.ok(connect.length >= 4);
  for (const url of [...listed, ...connect]) assert.ok(AI_PROVIDERS.includes(new URL(url).origin), url);
});

test("sends the same request again, then returns the answer", async () => {
  const sent = []; const waits = [];
  const f = patientFetch(async (url, init) => { sent.push(init.body); return sent.length === 1 ? limited("10ms") : new Response("ok"); }, (ms) => waits.push(ms));
  assert.equal(await (await f(AI, post())).text(), "ok");
  assert.deepEqual(sent, ['{"a":1}', '{"a":1}']);
  assert.deepEqual(waits, [510, 0]);
});

test("stops after four tries and shows the provider's own reply", async () => {
  let n = 0;
  const reply = await patientFetch(async () => { n++; return limited("1ms"); }, () => {})(AI, post());
  assert.equal(n, 4);
  assert.match(await reply.text(), /Rate limit/);
});

test("never repeats any other request, such as an order to a shop", async () => {
  let n = 0;
  const f = patientFetch(async () => { n++; return limited("1ms"); }, () => {});
  await f("https://shop.example/order", post());
  await f("https://api.example/openai/v1/models");
  assert.equal(n, 2);
});

test("Stop ends the wait at once", async () => {
  const stop = new AbortController(); const waits = [];
  const answer = patientFetch(async () => limited("30s"), (ms) => waits.push(ms))(AI, post({ signal: stop.signal }));
  setTimeout(() => stop.abort(), 20);
  await assert.rejects(answer, { name: "AbortError" });
  assert.deepEqual(waits, [30500, 0]);
});

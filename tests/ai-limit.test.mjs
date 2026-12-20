// Waiting out an AI provider's per-minute limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { patientFetch, waitMs } from "../site/ai-limit.js";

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

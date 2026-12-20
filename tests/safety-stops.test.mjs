// What stops a broken network, two agents that call each other for ever, a model that never
// answers, and a site we don't allow (spec §3.1, §6). Runs the copied runtime itself, with
// every request answered here: nothing leaves this computer.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";
import { Engine } from "../site/runtime/engine.js";
import { OUT_OF_TIME } from "../site/runtime/runner.js";

const SITE = "https://site.example";
const AI = "https://ai.example/v1";
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const OURS = read("../site/personal_shopper.network.json");
const OUR_MANIFEST = read("../site/agent-manifest.json");

const agent = (name, tools = [], more = {}) => ({ name, function: { description: name }, instructions: `You are ${name}.`, tools, ...more });
const network = (...tools) => ({ llm_config: { model_name: "test-model" }, tools });
const says = (content) => ({ content });
const calls = (name) => ({ content: "", tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: '{"request":"again"}' } }] });

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

/**
 * A site with this network, whose AI answers with `model(body, signal)`.
 *
 * :return: The engine, and the address of every request it made.
 */
function site(net, model) {
  const asked = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input?.url || input);
    asked.push(url);
    if (url === `${SITE}/agent-manifest.json`) return Response.json({ networks: [{ name: "net", front_man: net.tools[0]?.name, hocon: "./net.json" }], llm_router: { base_url: AI, publisher_funded: true }, allowed_peers: OUR_MANIFEST.allowed_peers, peer_policy: OUR_MANIFEST.peer_policy });
    if (new URL(url).href === `${SITE}/net.json`) return Response.json(net);
    if (!url.startsWith(AI)) return new Response("", { status: 404 });
    const body = JSON.parse(init.body);
    const message = { role: "assistant", ...(await model(body, init.signal)) };
    const finish_reason = message.tool_calls ? "tool_calls" : "stop";
    if (!body.stream) return Response.json({ choices: [{ index: 0, message, finish_reason }] });
    return new Response(`data: ${JSON.stringify({ choices: [{ index: 0, delta: message, finish_reason }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  };
  return { engine: new Engine({ originUrl: SITE }), asked, aiCalls: () => asked.filter((u) => u.startsWith(AI)).length };
}

test("a good two-agent network runs, so the stops below are not just a broken setup", async () => {
  const { engine, aiCalls } = site(network(agent("front", ["helper"]), agent("helper")), ({ messages }) => {
    if (messages[0].content.includes("You are helper")) return says("helper's answer");
    const tool = messages.find((m) => m.role === "tool");
    return tool ? says(`Got: ${tool.content}`) : calls("helper");
  });
  assert.match(await engine.run("hello"), /Got: .*helper's answer/);
  assert.equal(aiCalls(), 3);
});

test("a broken network never runs and the AI is never called", async () => {
  for (const [why, net] of [
    ["calls an agent that does not exist", network(agent("front", ["ghost"]))],
    ["has no agents", network()],
  ]) {
    const { engine, aiCalls } = site(net, () => says("I ran"));
    await assert.rejects(engine.run("hello"), /failed validation/, why);
    assert.equal(aiCalls(), 0, why);
  }
});

test("two agents that keep calling each other are stopped", async () => {
  const started = new Set();
  let refused = 0;
  const { engine, aiCalls } = site(network(agent("ping", ["pong"]), agent("pong", ["ping"])), ({ messages, tools }) => {
    started.add(JSON.stringify(messages[0]));
    refused += messages.at(-1).role === "tool" && /limit of 24 agent/.test(messages.at(-1).content) ? 1 : 0;
    return messages.at(-1).role === "tool" ? says("Stopping here.") : calls(tools[0].function.name);
  });
  assert.equal(await engine.run("go"), "Stopping here.");
  assert.equal(started.size, 2);
  assert.equal(refused, 1, "the 25th agent call is refused");
  assert.equal(aiCalls(), 48); // 24 agents, each asked twice
});

test("an agent that only ever calls tools is stopped, not taken as an answer", async () => {
  const { engine, aiCalls } = site({ ...network(agent("front", ["helper"]), agent("helper")), max_steps: 4 }, ({ messages }) => (messages[0].content.includes("You are helper") ? says("ok") : calls("helper")));
  await assert.rejects(engine.run("go"), /used all 4 of its steps/);
  assert.equal(aiCalls(), 8);
});

test("a model that never answers is cut off after 90 seconds", { timeout: 10_000 }, async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let asked;
  const waiting = new Promise((resolve) => { asked = resolve; });
  const { engine } = site(network(agent("front")), (_, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
    asked();
  }));
  let ended = false;
  const run = engine.run("go").finally(() => { ended = true; });
  run.catch(() => {});
  await waiting;
  t.mock.timers.tick(89_000);
  await new Promise((r) => setImmediate(r));
  assert.equal(ended, false);
  t.mock.timers.tick(1_000);
  await assert.rejects(run, (e) => e.message.includes(OUT_OF_TIME));
});

test("a site outside our allowed list is never contacted, even if the visitor says yes", async () => {
  let told = "";
  const { engine, asked } = site(network(agent("front", ["https://stranger.example/their_network"])), ({ messages, tools }) => {
    if (messages.at(-1).role !== "tool") return calls(tools[0].function.name);
    told = messages.at(-1).content;
    return says("I could not reach it.");
  });
  engine.onConsent = async () => "allow";
  assert.equal(await engine.run("go"), "I could not reach it.");
  assert.match(told, /not in .* allowed_peers; refusing to contact it/);
  assert.deepEqual(asked.filter((u) => u.includes("stranger")), []);
});

// The runtime runs the last of two agents that share a name (seen at 588a6b1), so check here.
test("every agent in our network has its own name", () => {
  const names = OURS.tools.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
});

test("our price_finder can only read, and can't call another agent", () => {
  const tools = Object.fromEntries(OURS.tools.map((t) => [t.name, t.tools || []]));
  assert.deepEqual(tools.price_finder, ["website_find_shops", "website_shop_search", "website_shop_quote"]);
  assert.ok(tools.shopping_agent.includes("price_finder"));
  assert.equal(OUR_MANIFEST.networks[0].front_man, "shopping_agent");
  assert.deepEqual(OUR_MANIFEST.allowed_peers, []);
});

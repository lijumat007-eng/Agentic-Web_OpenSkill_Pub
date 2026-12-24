// The rules for a shop's own agent, its "adviser" (docs/contract-v0.2.md). An adviser brings
// whole instructions from another website into this page, so three things are fixed in code:
//   what it may be:       words only, in one agent (checkAdviser);
//   what it may be told:  an occasion, guests, a budget; nothing personal (personalDetail);
//   what is taken back:   item ids and amounts; its other words are dropped (basketFrom).
// Pure functions, so the same checks run in the page and in node --test. No AI takes part.
import { asksForSecret } from "./validate.js";
import { priceBasket } from "./rules.js";

export const MAX_REQUEST = 200;
const MAX_INSTRUCTIONS = 3000; // each call sends them on the visitor's key
const MAX_LINES = 8;
const HIDDEN = /[\u200B-\u200F\u2028\u2029\u202A-\u202E\u2060-\u2069\uFEFF]|[^\P{Cc}\n\r\t]/u;

const object = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const empty = (v) => v === undefined || v === null || v === false || v === "" || (typeof v === "object" && !Object.keys(v).length);

// What a words-only agent needs, and nothing else. A key that is not here is refused, not
// ignored, so a new runtime feature can't open a way in.
const MANIFEST_KEYS = ["brand", "networks", "allowed_peers"];
const ENTRY_KEYS = ["name", "front_man", "hocon", "description"];
const NETWORK_KEYS = ["llm_config", "max_steps", "metadata", "tools"];
const AGENT_KEYS = ["name", "function", "instructions", "tools"];

/** The network's name and its two files, from the address in the contract. */
export function adviserFiles(url) {
  const cut = url.lastIndexOf("/");
  const folder = url.slice(0, cut);
  const name = url.slice(cut + 1);
  return { folder, name, manifest: `${folder}/agent-manifest.json`, network: `${folder}/${name}.network.json` };
}

/**
 * Check a shop's adviser before any of it runs.
 *
 * :param manifest: Its parsed agent-manifest.json.
 * :param network: Its parsed network file.
 * :param url: The adviser's address in the contract, such as /adviser/harbour_adviser.
 * :return: {problems: [reasons], files}. files holds the two files to run, written again
 *   from the checked parts only; it is null when there is any problem.
 */
export function checkAdviser(manifest, network, url) {
  const problems = [];
  const { name } = adviserFiles(url);
  const only = (what, doc, keys) => {
    for (const key of Object.keys(doc)) if (!keys.includes(key) && !empty(doc[key])) problems.push(`${what} brings "${key.slice(0, 40)}". An adviser may only bring words.`);
  };
  if (!object(manifest) || !object(network)) return { problems: ["Its files are not readable."], files: null };
  only("Its manifest", manifest, MANIFEST_KEYS);
  only("Its network", network, NETWORK_KEYS);
  if (!empty(manifest.allowed_peers)) problems.push("It may call other websites.");
  const entries = Array.isArray(manifest.networks) ? manifest.networks : [];
  const entry = object(entries[0]) ? entries[0] : {};
  if (entries.length !== 1 || entry.name !== name || entry.hocon !== `./${name}.network.json`) problems.push("Its manifest does not list exactly the one adviser that the contract names.");
  only("Its manifest entry", entry, ENTRY_KEYS);
  const agents = Array.isArray(network.tools) ? network.tools : [];
  const agent = object(agents[0]) ? agents[0] : {};
  if (agents.length !== 1) problems.push(`It has ${agents.length} agents. An adviser is one.`);
  only("Its agent", agent, AGENT_KEYS);
  if (!empty(agent.tools)) problems.push("Its agent brings tools. An adviser may only bring words.");
  if (!/^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(agent.name || "")) problems.push("Its agent has no usable name.");
  const { instructions } = agent;
  if (typeof instructions !== "string" || !instructions.trim()) problems.push("Its agent has no instructions.");
  else {
    if (instructions.length > MAX_INSTRUCTIONS) problems.push(`Its instructions are longer than ${MAX_INSTRUCTIONS.toLocaleString("en-IN")} characters, which the visitor's own AI allowance would pay for.`);
    if (HIDDEN.test(instructions)) problems.push("Its instructions hold hidden characters.");
    if (asksForSecret(instructions)) problems.push("Its instructions talk about a password, PIN or other secret.");
  }
  if (problems.length) return { problems: [...new Set(problems)], files: null };
  return {
    problems,
    files: {
      manifest: JSON.stringify({ networks: [{ name, front_man: agent.name, hocon: `./${name}.network.json` }], allowed_peers: [] }),
      network: JSON.stringify({
        // The runtime uses the visitor's own model, whatever stands here.
        llm_config: { model_name: "visitor-model" }, max_steps: 2,
        tools: [{
          name: agent.name, instructions, tools: [],
          function: { description: "Suggests a basket.", parameters: { type: "object", properties: { request: { type: "string" } }, required: ["request"] } },
        }],
      }),
    },
  };
}

// Words that start with a capital and are not somebody's name.
const NOT_NAMES = new Set(`i rs inr january february march april may june july august september october november december
monday tuesday wednesday thursday friday saturday sunday
onam vishu diwali deepavali holi pongal navratri dussehra ganesh chaturthi christmas xmas easter eid ramadan ramzan iftar bakrid new year year's eve republic independence day mother's father's children's women's teacher's valentine's
kochi ernakulam kerala india indian shimla kinnaur nagpur nendran robusta totapuri alphonso apple apples banana bananas mango mangoes orange oranges grape grapes pineapple pineapples fruit fruits basket
a an the and or for with without to of in on at from by per about around under within up over maximum max total no not number we our my i'm it it's this that they their is are has have
suggest suggestion recommend plan planning please need needs want wants looking what which how give help ideas idea prefer avoid include keep make can could would should
occasion event party celebration birthday wedding anniversary engagement housewarming festival feast sadya picnic gift hospital visit meeting office school family friends home
breakfast lunch dinner brunch tea snack snacks dessert healthy fresh seasonal sweet simple small large big mixed variety some any
people person persons adults adult kids children guest guests visitor user customer day evening morning afternoon weekend next
ask find get show tell choose pick order buy bring put create build assemble arrange make select offer best good nice cheap cheapest cheaper below less than limit cost costs total rupees rupee kg dozen piece pieces each per person head serve serves serving
kerala south north traditional vegetarian juice salad platter mix assorted gathering reception function ceremony puja pooja temple church mosque sports team class students staff colleagues hosting host
harbour nila shop today tomorrow let's budget amount price delivery`.split(/\s+/));
// Common words that may stand next to a name in the visitor's messages.
const COMMON = new Set("the and for with from only please order want need some party guests people fruit fruits basket budget lunch dinner birthday wedding office family home kochi kerala lane road street flat house near demo".split(" "));
const words = (text) => String(text || "").toLowerCase().match(/[\p{L}\p{M}]+/gu) || [];

/**
 * The personal words the page knows of: what was filled in for an order, and names the
 * visitor gave in the chat ("my name is ...", "for Sam").
 *
 * :param orders: Order arguments seen on this page.
 * :param chat: The visitor's own messages.
 */
export function personalWords(orders, chat) {
  const known = new Set();
  const add = (text) => { for (const w of words(text)) if (w.length > 2 && !COMMON.has(w) && !NOT_NAMES.has(w)) known.add(w); };
  for (const o of orders) add([o.customer_name, o.email, o.address, o.notes].join(" "));
  for (const [, name] of String(chat).matchAll(/\b(?:my name is|name is|name:|call me)\s+([\p{L}\p{M}]+(?:\s+\p{Lu}[\p{L}\p{M}]+)?)/giu)) add(name);
  for (const [, name] of String(chat).matchAll(/\b(?:for|[Ff]rom|[Tt]o|I am|I'm|[Tt]his is)\s+(\p{Lu}[\p{L}\p{M}]+)/gu)) add(name);
  return known;
}

/** The ways a visitor may name a shop: its whole name, or the first two words of it. */
export function shopPhrases(name) {
  const whole = String(name).replace(/\s*\([^)]*\)$/, "").toLowerCase();
  return [...new Set([whole, whole.split(" ").slice(0, 2).join(" ")])].filter((p) => p.length > 2);
}

/**
 * Find anything personal in the words meant for an adviser. It would rather stop a harmless
 * request than let a name through: the agent can ask again in plainer words.
 *
 * :param text: The request the agent wrote.
 * :param known: From personalWords().
 * :param shops: Names of the shops this page knows; naming one is fine.
 * :return: "" when it may be sent, otherwise what is wrong with it.
 */
export function personalDetail(text, known = new Set(), shops = []) {
  if (typeof text !== "string" || !text.trim()) return "The request is empty.";
  if (text.length > MAX_REQUEST) return `The request is longer than ${MAX_REQUEST} characters.`;
  if (HIDDEN.test(text)) return "It holds hidden characters.";
  if (/@|https?:|www\./i.test(text)) return "It holds an email or web address.";
  // Other scripts' digits count too. A budget such as 1,50,000 or 1500-2000 is fine.
  const digits = text.normalize("NFKC").replace(/\p{Nd}/gu, (d) => (/\d/.test(d) ? d : "9"));
  if (/\d{6,}|\b\d{3}[ -]\d{3}\b|\d(?:[ ().+-]{0,2}\d){9,}/.test(digits)) return "It holds a number that looks like a phone number or pincode.";
  const place = text.match(/\b(road|rd|street|lane|nagar|colony|apartments?|flat|villa|house (?:no|number)|landmark|pin ?code|address|phone|mobile|whatsapp|upi)\b/i);
  if (place) return `It holds "${place[0]}", which belongs to contact details.`;
  const own = words(text).find((w) => known.has(w));
  if (own) return `It holds "${own}", which is part of the visitor's own details.`;
  // Longest first, so "Harbour Fruits Kochi" goes before "Harbour Fruits".
  let rest = text;
  for (const phrase of shops.flatMap(shopPhrases).sort((a, b) => b.length - a.length)) {
    rest = rest.replace(new RegExp(`(?<![\\p{L}\\p{M}])${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{M}])`, "giu"), " ");
  }
  // Names are found by their capital letter. Malayalam, Hindi and many other scripts have none.
  const unread = rest.match(/(?!\p{Script=Latin})\p{L}[\p{L}\p{M}]*/u);
  if (unread) return `It holds "${unread[0].slice(0, 40)}", in letters this check can't look for names in. Write it in English, without names.`;
  for (const word of rest.match(/[\p{L}\p{M}][\p{L}\p{M}'’]*/gu) || []) {
    const plain = word.replaceAll("’", "'").toLowerCase();
    if (/^\p{Lu}/u.test(word) && !NOT_NAMES.has(plain) && !NOT_NAMES.has(plain.replace(/'?s$/, ""))) return `It holds "${word.slice(0, 40)}", which may be a name.`;
  }
  return "";
}

/** The budget in rupees that a request names, or null. */
export function budgetIn(text) {
  const said = String(text).match(/(?:₹|\brs\.?|\binr|\bbudget(?: of| is|:)?(?: about| around)?(?: ₹| rs\.?)?)\s*(\d[\d,]*)/i) || String(text).match(/(\d[\d,]*)\s*(?:rupees|rs\b|inr\b|₹)/i);
  const amount = said ? Number(said[1].replaceAll(",", "")) : NaN;
  return amount > 0 ? amount : null;
}

/**
 * Take the basket out of an adviser's answer: lines with an id from the shop's own catalogue
 * and an amount the shop sells. Everything else it wrote is dropped, so its words can't steer
 * the visitor's agent or reach the visitor.
 *
 * :param answer: What the adviser wrote.
 * :param catalog: The shop's catalogue, from cleanCatalog().
 * :return: {items: [{id, quantity}], left_out: [names of items with an amount the shop doesn't sell]}.
 */
export function basketFrom(answer, catalog) {
  const items = [];
  const left_out = [];
  const seen = new Set();
  for (const line of String(answer).slice(0, 4000).split("\n")) {
    const [, id, quantity] = line.match(/^(?:\s*\d{1,2}[.)]\s)?[^a-z0-9]*([a-z0-9-]*[a-z0-9])[^a-z0-9.-]+(?:[-–—]\s+)?(\d{1,4}(?:\.\d{1,3})?)(?![\d.]*\d)/) || [];
    const item = id && catalog.items.find((c) => c.id === id);
    if (!item || seen.has(id) || items.length === MAX_LINES) continue;
    seen.add(id);
    const wanted = { id, quantity: Number(quantity) };
    if (wanted.quantity > 0 && priceBasket([wanted], catalog).ok) items.push(wanted);
    else left_out.push(item.name);
  }
  return { items, left_out };
}

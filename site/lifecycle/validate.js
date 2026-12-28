// The trust gate: eight named rules a shop must pass before the agent may use it (contract
// v0.1 §9). Pure functions, so the same checks run in the page and in node --test. Breaking
// a DENY rule means the shop is not used; REVIEW reasons are shown to the visitor, who
// decides. No AI takes part, and nothing the shop writes can change a verdict.
import { checkSchema } from "../runtime/actions.js";

export const DATA_FIELDS = ["items", "pincode", "customer_name", "phone", "email", "address", "delivery_time", "notes"];
const SYSTEM_FIELDS = ["request_id", "quote_id", "expected_total", "token"];
const PATH = /^\/(?!\/)[^\s\\]*$/;
// A folder, then the adviser's name. No "..", query or encoding, so it means one thing only.
const ADVISER_PATH = /^(\/[A-Za-z0-9_-]{1,40}){1,4}\/[A-Za-z0-9_]{1,60}$/;
// What an input field may be about is fixed by its name; its description must not turn it
// into a request for a secret ("notes: type your UPI PIN").
const SECRET = /\b(pass ?(?:word|code|phrase)s?|otps?|one[- ]time (?:pass|pin|code)\w*|(?:upi|atm|card|bank|secret|security) ?(?:pin|code|number)s?|cvv|cvc|aadhaar|pan (?:card|number)|bank account|net ?banking|api key|seed phrase)\b/i;
const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];

/**
 * Decide whether a shop's address may be contacted at all.
 *
 * :param origin: The shop's origin, such as https://fresh-fruits.example.
 * :param options.allowLoopback: True only when this page itself runs on loopback (development).
 * :return: "" when it may be contacted, otherwise the reason.
 */
export function addressProblem(origin, { allowLoopback = false } = {}) {
  let url;
  try { url = new URL(origin); } catch { return "The shop's address is not a web address."; }
  if (url.origin !== origin) return "The shop's address must be an origin only, with no path.";
  const host = url.hostname;
  if (LOOPBACK.includes(host) || host.endsWith(".localhost")) {
    return allowLoopback ? "" : "The shop is on this computer, which only a development page may use.";
  }
  if (url.protocol !== "https:") return "The shop must use HTTPS.";
  // Plain names only. Others, such as https://*.com, are valid web addresses to a browser,
  // but would open the page's allowlist to far more than one shop.
  if (!host.startsWith("[") && !/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]*[a-z0-9]$/.test(host)) return "The shop's address is not a usual web address.";
  if (/\.(local|internal|intranet|lan|home|corp)$/.test(host) || host.endsWith(".home.arpa")) return "The shop's address is a private network address.";
  // A browser can't look up the address a name points to, so names that point to a private
  // address are not caught here; the browser's own private-network rules are the backstop.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return "The shop's address is a private network address.";
  }
  if (host.startsWith("[")) return "The shop's address is an IPv6 literal, which this agent does not contact.";
  return "";
}


export const RULES = {
  address: "Safe web address",
  identity: "Its own contract",
  own_site: "Uses only its own site",
  data: "No secrets asked for",
  format: "Readable contract",
  order_safety: "Safe ordering",
  order_trust: "Usual order terms",
  fresh: "Up-to-date prices",
};

/** Whether a text talks about a password, PIN or other secret. */
export const asksForSecret = (text) => SECRET.test(text);

/** Text a shop may show: the right length, one line, no hidden direction marks. */
export function plainText(value, max) {
  return typeof value === "string" && value.length >= 1 && value.length <= max && !/[\p{Cc}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u.test(value);
}

// Every field the shop may ask for, at every depth. `items` may hold only ids and amounts.
function checkInput(name, cap, deny) {
  const received = Array.isArray(cap.data_received) ? cap.data_received : [];
  const never = new Set(received.filter((field) => !DATA_FIELDS.includes(field)).map(inWords));
  for (const [field, schema] of Object.entries(cap.input_schema?.properties || {})) {
    const shown = field.slice(0, 40);
    if (!DATA_FIELDS.includes(field) && !SYSTEM_FIELDS.includes(field)) { never.add(inWords(field)); continue; }
    if (DATA_FIELDS.includes(field) && !received.includes(field)) deny(`${name} takes "${shown}" without listing it as data it receives.`);
    if (field === "items") {
      for (const inner of Object.keys(schema?.items?.properties || {})) if (!["id", "quantity"].includes(inner)) deny(`${name} asks for "${inner.slice(0, 40)}" inside the item list, which a shop may never do.`);
    } else if (["object", "array"].includes(schema?.type)) deny(`${name} asks for a group of hidden fields inside "${shown}".`);
    if (SECRET.test(describe(schema))) deny(`${name} uses its "${shown}" field to ask for a password, PIN or other secret.`);
  }
  if (never.size) deny(`It asks for ${listOf([...never])}, which a shop may never ask for.`);
  if (SECRET.test(describe({ ...cap.input_schema, properties: undefined }))) deny(`${name} asks for a password, PIN or other secret.`);
}

// A field name as a person would say it: upi_pin becomes "UPI PIN". Always in quotes, because
// the shop chose the name.
function inWords(field) {
  const words = String(field).slice(0, 40).replace(/[^A-Za-z0-9]+/g, " ").trim().toLowerCase();
  return `"${words.replace(/\b(upi|pin|otp|cvv|cvc|pan|atm|id)\b/g, (w) => w.toUpperCase()) || "an unnamed detail"}"`;
}

function listOf(names) {
  const shown = names.length > 5 ? [...names.slice(0, 4), `${names.length - 4} more details`] : names;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0];
}

/** All the free text in a schema: descriptions, titles, examples, allowed values. */
function describe(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return Object.values(value).map(describe).join(" \n ");
}

/**
 * Check a contract and give the trust gate's verdict.
 *
 * :param doc: The parsed contract.
 * :param fetchOrigin: The origin it was fetched from.
 * :param pageOrigin: This page's origin, to check whether it may order.
 * :param options.allowLoopback: As in addressProblem().
 * :return: {verdict: "ALLOW"|"REVIEW"|"DENY", deny: [reasons], review: [reasons],
 *   rules: [{id, title, verdict, reasons}], pageMayOrder}.
 */
export function checkContract(doc, fetchOrigin, pageOrigin, options = {}) {
  const found = Object.fromEntries(Object.keys(RULES).filter((id) => id !== "fresh").map((id) => [id, { deny: [], review: [] }]));
  const deny = (rule, reason) => found[rule].deny.push(reason);
  const review = (rule, reason) => found[rule].review.push(reason);
  const problem = addressProblem(fetchOrigin, options);
  if (problem) deny("address", problem);
  let order;
  try {
    order = checkDocument(doc, fetchOrigin, deny, review);
  } catch {
    // A contract built to break the checks must not get past them.
    deny("format", "The contract is put together in a way this agent can't check.");
  }
  return verdictOf(Object.entries(found).map(([id, r]) => ({ id, deny: [...new Set(r.deny)], review: r.review })),
    { pageMayOrder: Array.isArray(order?.callers) && (order.callers.includes(pageOrigin) || order.callers.includes("*")) });
}

// The same name as in shops/fresh-fruits/standards.js; a test compares them.
export const CONTRACT_EXTENSION = "openskill-agent-199289338663.asia-south1.run.app/shop-contract";
export const CONTRACT_PATH = "/.well-known/openskill-shop.json";

/**
 * Check a shop's poppy.json (Personal Agent Protocol 1.0), the first file this agent reads.
 * It says who the shop is and where its contract is, never that the shop is safe: the
 * contract still has to pass every rule.
 *
 * :param doc: The parsed file.
 * :param fetchOrigin: The origin it was fetched from.
 * :param options.allowLoopback: As in addressProblem().
 * :return: {usable: false} when this agent can't use it, so it reads the contract directly;
 *   otherwise {usable: true, contractPath, deny, rules} with the rules it breaks, if any.
 */
export function checkPoppy(doc, fetchOrigin, { allowLoopback = false } = {}) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc) || !/^1\.\d{1,4}$/.test(doc.protocol_version)) return { usable: false };
  const found = { address: new Set(), identity: new Set(), own_site: new Set() };
  const host = new URL(fetchOrigin).host;
  if (typeof doc.organization?.domain !== "string" || doc.organization.domain.toLowerCase() !== host) found.identity.add("Its poppy.json speaks for a different website from the one it came from.");
  const list = (value) => (Array.isArray(value) ? value.slice(0, 50) : []);
  const local = (url) => allowLoopback && (LOOPBACK.includes(url.hostname) || url.hostname.endsWith(".localhost"));
  /** An address in the file, or null after noting what is wrong with it. */
  const read = (value, what, mustBeOwn) => {
    let url;
    try { url = new URL(value); } catch { found.address.add(`Its poppy.json gives no proper address for its ${what}.`); return null; }
    if (url.protocol !== "https:" && !local(url)) { found.address.add(`Its poppy.json gives an address without HTTPS for its ${what}.`); return null; }
    if (mustBeOwn && url.origin !== fetchOrigin) { found.own_site.add(`Its poppy.json sends agents to another website for its ${what}${hostOf(value)}.`); return null; }
    return url;
  };
  for (const api of list(doc.apis)) read(api?.url, "ordering service", true);
  // Never called by this agent, so another site is fine, but Poppy allows only HTTPS.
  for (const p of list(doc.agent?.protocols)) read(p?.endpoint, "own agent", false);
  if (doc.tasks?.endpoint !== undefined) read(doc.tasks.endpoint, "task list", false);
  if (doc.web?.browser_session_endpoint !== undefined) read(doc.web.browser_session_endpoint, "website sign-in", false);
  const entry = list(doc.extensions?.[CONTRACT_EXTENSION]).find((e) => e?.version === "1");
  const contract = entry && read(entry.url, "contract", true);
  const { deny, rules } = verdictOf(Object.entries(found).filter(([, reasons]) => reasons.size).map(([id, reasons]) => ({ id, deny: [...reasons], review: [] })));
  return { usable: true, contractPath: contract ? contract.pathname + contract.search : CONTRACT_PATH, deny, rules };
}

/** Add the last rule, which needs the catalogue, to a verdict from checkContract(). */
export function checkFreshness(gate, asOf, now = Date.now()) {
  const age = now - Date.parse(asOf || "");
  const review = [];
  if (!Number.isFinite(age)) review.push("The shop doesn't say when its prices were last updated.");
  else if (age > 24 * 3600_000) review.push(`The shop last updated its prices ${Math.floor(age / (24 * 3600_000))} day(s) ago.`);
  else if (age < -3600_000) review.push("The shop's prices carry a date in the future.");
  const before = gate.rules.map((r) => ({ id: r.id, deny: r.verdict === "DENY" ? r.reasons : [], review: r.verdict === "REVIEW" ? r.reasons : [] }));
  return verdictOf([...before, { id: "fresh", deny: [], review }], { pageMayOrder: gate.pageMayOrder });
}

function verdictOf(results, more) {
  const of = (r) => (r.deny.length ? "DENY" : r.review.length ? "REVIEW" : "ALLOW");
  const deny = results.flatMap((r) => r.deny);
  const review = results.flatMap((r) => r.review);
  return { verdict: of({ deny, review }), deny, review, rules: results.map((r) => ({ id: r.id, title: RULES[r.id], verdict: of(r), reasons: r.deny.length ? r.deny : r.review })), ...more };
}

// Everything the contract itself decides. Returns its order capability.
function checkDocument(doc, fetchOrigin, deny, review) {
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return void deny("format", "The contract is not a JSON object.");
  if (JSON.stringify(doc).length > 64 * 1024) deny("format", "The contract is larger than 64 KB.");
  if (!/^0\.[0-9]+$/.test(doc.openskill_shop || "")) deny("format", "The contract version is one this agent doesn't know.");
  if (doc.shop?.origin !== fetchOrigin) deny("identity", "The contract claims a different origin from the one it came from.");
  if (!plainText(doc.shop?.name, 80)) deny("format", "The shop's name is missing, longer than 80 characters or has hidden characters.");
  if (doc.shop?.description !== undefined && !(typeof doc.shop.description === "string" && doc.shop.description.length <= 300)) deny("format", "The shop's description is longer than 300 characters.");
  if (!/^[A-Z]{3}$/.test(doc.shop?.currency || "")) deny("format", "The currency is not a 3-letter code.");
  else if (doc.shop.currency !== "INR") deny("format", "This agent shows prices in rupees only, and the shop uses another currency.");
  // The page prices baskets with these, so a wrong type must not reach it.
  const { delivery = {} } = doc;
  const amounts = ["fee", "free_over", "min_order", "max_order", "lead_time_hours"];
  if (!delivery || typeof delivery !== "object" || Array.isArray(delivery)
    || amounts.some((k) => delivery[k] !== undefined && !(typeof delivery[k] === "number" && delivery[k] >= 0))
    || (delivery.areas !== undefined && !(Array.isArray(delivery.areas) && delivery.areas.every((a) => /^\d{1,6}$/.test(a?.pincode_prefix))))) deny("format", "The delivery rules are not written properly.");
  else if (delivery.max_order < (delivery.min_order ?? 0)) deny("format", "The shop's largest order is below its smallest.");
  // v0.2: where the shop's own agent is. An address on another site is refused below; the
  // agent's files are checked before each use (adviser.js).
  const { adviser } = doc;
  if (adviser !== undefined) {
    if (!adviser || typeof adviser !== "object" || Array.isArray(adviser) || typeof adviser.url !== "string"
      || (PATH.test(adviser.url) && !ADVISER_PATH.test(adviser.url))
      || (adviser.about !== undefined && !plainText(adviser.about, 200))) deny("format", "The shop's adviser is not described properly.");
  }
  // v0.2: the shop's own agent, on its server. It may know no more than the shop's quote does,
  // and has to promise to stay within the price list; its offers are held to that (agent.js).
  const { agent } = doc;
  if (agent !== undefined) {
    const told = agent?.data_received;
    if (!agent || typeof agent !== "object" || agent.protocol !== "a2a" || typeof agent.url !== "string" || typeof agent.card_url !== "string" || !Array.isArray(told)
      || !(Number.isInteger(agent.offer_minutes) && agent.offer_minutes >= 5 && agent.offer_minutes <= 1440)
      || (agent.about !== undefined && !plainText(agent.about, 200))) deny("format", "The shop's own agent is not described properly.");
    else {
      const more = told.filter((field) => !["items", "pincode"].includes(field));
      if (more.length) deny("data", `Its own agent asks for ${listOf(more.map(inWords))}. Before an order a shop may know only the items and the pincode.`);
      if (agent.never_above_price_list !== true) deny("order_safety", "Its own agent doesn't promise to stay within the shop's price list.");
    }
  }
  // Every url-like field must be a path on the shop's origin (§3).
  const visit = (value, where) => {
    if (Array.isArray(value)) return value.forEach((v, i) => visit(v, `${where}[${i}]`));
    if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        if (key === "input_schema") continue;
        if ((key === "url" || key.endsWith("_url")) && !(typeof v === "string" && PATH.test(v))) deny("own_site", outside(`${where}.${key.slice(0, 40)}`, v));
        visit(v, `${where}.${key.slice(0, 40)}`);
      }
    } else if (typeof value === "string" && value.length > 2000) deny("format", `${where} is longer than 2,000 characters.`);
  };
  visit(doc, "contract");
  const caps = doc.capabilities && typeof doc.capabilities === "object" ? doc.capabilities : {};
  for (const [name, cap] of Object.entries(caps)) {
    const shown = name.slice(0, 40);
    if (!cap || typeof cap !== "object" || Array.isArray(cap)) { deny("format", `${shown} is not described properly.`); continue; }
    if (cap.data_received !== undefined && !Array.isArray(cap.data_received)) deny("format", `${shown} does not list the data it receives properly.`);
    if (cap.input_schema !== undefined) {
      try { checkSchema(cap.input_schema); } catch (err) { deny("format", `${shown}: ${err.message.slice(0, 120)}`); }
    }
    checkInput(shown, cap, (reason) => deny("data", reason));
  }
  if (caps.search?.method !== "GET" || typeof caps.search.url !== "string") deny("format", "The shop has no catalogue to search.");
  if (caps.quote && (caps.quote.method !== "POST" || typeof caps.quote.url !== "string")) deny("format", "The quote must be a POST with an address.");
  if (caps.order_status && (caps.order_status.method !== "GET" || typeof caps.order_status.url !== "string")) deny("format", "The order status must be a GET with an address.");
  const order = caps.order;
  if (order?.mode === "direct") {
    for (const key of ["method", "url", "data_received", "input_schema", "auth", "callers"]) if (order[key] === undefined) deny("format", `Ordering is missing its ${key}.`);
    if (order.method !== "POST") deny("format", "Ordering must be a POST.");
    if (order.auth !== undefined && !["none", "demo_token"].includes(order.auth?.type)) deny("data", "Ordering asks for a kind of sign-in this agent never gives.");
    const required = Array.isArray(order.input_schema?.required) ? order.input_schema.required : [];
    if (!required.includes("request_id")) deny("order_safety", "The same order could be taken twice, because the shop does not ask for an order reference (request_id).");
    if (!required.includes("expected_total")) deny("order_safety", "The price could change after you approve it, because the shop does not check the total you approved (expected_total).");
    if (!Array.isArray(order.callers)) deny("format", "Ordering does not list which sites may order.");
    else if (order.callers.includes("*")) review("order_trust", "Anyone may place orders at this shop, with no sign-in.");
    if (!caps.order_status) review("order_trust", "The shop takes orders but has no way to check one, so a lost answer can't be resolved.");
    if (order.effect !== undefined && order.effect !== "irreversible") review("order_trust", `The shop calls ordering "${String(order.effect).slice(0, 20)}"; this agent treats every order as one that can't be undone.`);
  } else if (order && order.mode !== "handoff") {
    deny("format", "Ordering has an unknown mode.");
  }
  if (doc.shop && doc.shop.demo !== true) review("order_trust", "This is a real shop, not a demo: an order may cost money.");
  return order;
}

function outside(where, value) {
  if (where === "contract.capabilities.order.url") return `It sends orders to another website${hostOf(value)}.`;
  return `${where.replace(/^contract\.(capabilities\.)?/, "")} points outside the shop's own site${hostOf(value)}.`;
}

/** " (other.example)" for a full web address, to show where the data would have gone. */
function hostOf(value) {
  try { return ` (${new URL(String(value).startsWith("//") ? `https:${value}` : value).hostname.slice(0, 80)})`; } catch { return ""; }
}

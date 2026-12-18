// Checks a shop before the agent may use it: its address (contract v0.1 §9 "Address
// check") and its contract (§9 "Validation" and "Trust gate"). Pure functions, so the
// same checks run in the page and in node --test. Any DENY reason means the shop is not
// bound; REVIEW reasons are shown to the visitor.
import { checkSchema } from "../runtime/actions.js";

export const DATA_FIELDS = ["items", "pincode", "customer_name", "phone", "email", "address", "delivery_time", "notes"];
const SYSTEM_FIELDS = ["request_id", "quote_id", "expected_total", "token"];
const PATH = /^\/(?!\/)[^\s\\]*$/;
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
  // A browser can't look up the address a name points to, so names that point to a private
  // address are not caught here; the browser's own private-network rules are the backstop.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split(".").map(Number);
    if (a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) return "The shop's address is a private network address.";
  }
  if (host.startsWith("[")) return "The shop's address is an IPv6 literal, which this agent does not contact.";
  return "";
}

/**
 * Check a contract and give the trust gate's verdict.
 *
 * :param doc: The parsed contract.
 * :param fetchOrigin: The origin it was fetched from.
 * :param pageOrigin: This page's origin, to check whether it may order.
 * :return: {verdict: "ALLOW"|"REVIEW"|"DENY", deny: [reasons], review: [reasons]}.
 */
export function checkContract(doc, fetchOrigin, pageOrigin) {
  const deny = [];
  const review = [];
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return { verdict: "DENY", deny: ["The contract is not a JSON object."], review };
  if (JSON.stringify(doc).length > 64 * 1024) deny.push("The contract is larger than 64 KB.");
  if (!/^0\.[0-9]+$/.test(doc.openskill_shop || "")) deny.push("The contract version is one this agent doesn't know.");
  if (doc.shop?.origin !== fetchOrigin) deny.push("The contract claims a different origin from the one it came from.");
  if (!(typeof doc.shop?.name === "string" && doc.shop.name.length >= 1 && doc.shop.name.length <= 80)) deny.push("The shop's name is missing or longer than 80 characters.");
  if (doc.shop?.description !== undefined && !(typeof doc.shop.description === "string" && doc.shop.description.length <= 300)) deny.push("The shop's description is longer than 300 characters.");
  if (!/^[A-Z]{3}$/.test(doc.shop?.currency || "")) deny.push("The currency is not a 3-letter code.");
  else if (doc.shop.currency !== "INR") deny.push("This agent shows prices in rupees only, and the shop uses another currency.");
  // Every url-like field must be a path on the shop's origin (§3).
  const visit = (value, where) => {
    if (Array.isArray(value)) return value.forEach((v, i) => visit(v, `${where}[${i}]`));
    if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) {
        if (key === "input_schema") continue;
        if ((key === "url" || key.endsWith("_url")) && !(typeof v === "string" && PATH.test(v))) deny.push(`${where}.${key} sends calls outside the shop's own site.`);
        visit(v, `${where}.${key}`);
      }
    } else if (typeof value === "string" && value.length > 2000) deny.push(`${where} is longer than 2,000 characters.`);
  };
  visit(doc, "contract");
  const caps = doc.capabilities && typeof doc.capabilities === "object" ? doc.capabilities : {};
  for (const [name, cap] of Object.entries(caps)) {
    if (!cap || typeof cap !== "object") { deny.push(`${name} is not described properly.`); continue; }
    for (const field of cap.data_received || []) if (!DATA_FIELDS.includes(field)) deny.push(`${name} asks for "${String(field).slice(0, 40)}", which a shop may never ask for.`);
    if (cap.input_schema) {
      try { checkSchema(cap.input_schema); } catch (err) { deny.push(`${name}: ${err.message}`); }
      for (const prop of Object.keys(cap.input_schema.properties || {})) {
        if (SYSTEM_FIELDS.includes(prop)) continue;
        if (!DATA_FIELDS.includes(prop)) deny.push(`${name} asks for "${prop.slice(0, 40)}", which a shop may never ask for.`);
        else if (!(cap.data_received || []).includes(prop)) deny.push(`${name} takes "${prop}" without listing it as data it receives.`);
      }
    }
  }
  if (!caps.search || caps.search.method !== "GET") deny.push("The shop has no catalogue to search.");
  if (caps.quote && caps.quote.method !== "POST") deny.push("The quote must be a POST.");
  if (caps.order_status && caps.order_status.method !== "GET") deny.push("The order status must be a GET.");
  const order = caps.order;
  if (order?.mode === "direct") {
    for (const key of ["method", "data_received", "input_schema", "auth", "callers"]) if (order[key] === undefined) deny.push(`Ordering is missing its ${key}.`);
    if (order.method !== "POST") deny.push("Ordering must be a POST.");
    if (order.auth && !["none", "demo_token"].includes(order.auth.type)) deny.push("Ordering asks for a kind of sign-in this agent never gives.");
    const required = order.input_schema?.required || [];
    for (const key of ["request_id", "expected_total"]) if (!required.includes(key)) deny.push(`Ordering does not require ${key}, so a repeat or a price change could not be caught.`);
    if (!Array.isArray(order.callers)) deny.push("Ordering does not list which sites may order.");
    else if (order.callers.includes("*")) review.push("Anyone may place orders at this shop, with no sign-in.");
    if (!caps.order_status) review.push("The shop takes orders but has no way to check one, so a lost answer can't be resolved.");
    if (order.effect && order.effect !== "irreversible") review.push(`The shop calls ordering "${String(order.effect).slice(0, 20)}"; this agent treats every order as one that can't be undone.`);
  } else if (order && order.mode !== "handoff") {
    deny.push("Ordering has an unknown mode.");
  }
  if (doc.shop && doc.shop.demo !== true) review.push("This is a real shop, not a demo: an order may cost money.");
  return { verdict: deny.length ? "DENY" : review.length ? "REVIEW" : "ALLOW", deny: [...new Set(deny)], review, pageMayOrder: Array.isArray(order?.callers) && (order.callers.includes(pageOrigin) || order.callers.includes("*")) };
}

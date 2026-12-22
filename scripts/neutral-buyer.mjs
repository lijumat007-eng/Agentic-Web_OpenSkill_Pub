// A buyer's agent that has never heard of this project. It uses only two public standards:
// Poppy 1.0 (poppy.json) to find out who a shop is, and OpenAPI to find out what it can call.
// It imports nothing from this repository and uses no AI: it recognises a catalogue and a
// quote by the shape of what they send and return. It never orders. It stops where a person
// has to say yes.
//   node scripts/neutral-buyer.mjs https://shop.example "2 kg Shimla apples, 1 dozen Nendran bananas" pincode=682001
//   Add --local to allow a shop on this computer.
import { pathToFileURL } from "node:url";

const LIMIT = 512 * 1024;
const isLoopback = (host) => ["localhost", "127.0.0.1", "[::1]"].includes(host) || host.endsWith(".localhost");
const isPrivate = (host) => isLoopback(host) || host.startsWith("[") || /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(host);

/** An address a company gave us: HTTPS and public, unless this is a local test. */
function safe(address, base, local) {
  const url = new URL(address, base);
  if (local && isLoopback(url.hostname)) return url;
  if (url.protocol !== "https:") throw new Error(`Refused: ${url.origin} does not use HTTPS.`);
  if (isPrivate(url.hostname)) throw new Error(`Refused: ${url.hostname} is a private address.`);
  return url;
}

async function getJson(call, url, init = {}) {
  const response = await call(url, { redirect: "error", signal: AbortSignal.timeout(10000), ...init });
  const text = await response.text();
  if (!response.ok) throw new Error(`${url.pathname} answered ${response.status}.`);
  if (text.length > LIMIT) throw new Error(`${url.pathname} is too large.`);
  return { url, data: JSON.parse(text) };
}

/** Poppy §3: follow redirects over HTTPS, and accept only a file at the well-known path. */
async function discover(call, shop, local) {
  let url = safe("/.well-known/poppy.json", shop, local);
  for (let hops = 0; hops < 5; hops++) {
    const response = await call(url, { redirect: "manual", signal: AbortSignal.timeout(10000) });
    if ([301, 302, 303, 307, 308].includes(response.status)) { url = safe(response.headers.get("location"), url, local); continue; }
    if (!response.ok) throw new Error(`No poppy.json there (${response.status}).`);
    if (url.pathname !== "/.well-known/poppy.json" || url.search) throw new Error("Refused: poppy.json came from another path.");
    const doc = JSON.parse(await response.text());
    if (!/^1\.\d+$/.test(doc.protocol_version)) throw new Error("A Poppy version this buyer doesn't know.");
    if (doc.organization?.domain?.toLowerCase() !== url.host) throw new Error(`Refused: this poppy.json speaks for ${doc.organization?.domain}, not ${url.host}.`);
    return { url, doc };
  }
  throw new Error("Too many redirects.");
}

/** Follow "#/components/..." references. */
const deref = (doc, node) => (node?.$ref?.startsWith("#/") ? deref(doc, node.$ref.slice(2).split("/").reduce((n, k) => n?.[k.replace(/~1/g, "/").replace(/~0/g, "~")], doc)) : node);

/** Every call the description offers, with the schemas of what it takes and returns. */
function operations(doc, from, local) {
  const base = safe(doc.servers?.[0]?.url || "/", from, local);
  return Object.entries(doc.paths || {}).flatMap(([path, item]) => ["get", "post"].filter((m) => item[m]).map((method) => {
    const op = item[method];
    const schema = (part) => deref(doc, part?.content?.["application/json"]?.schema);
    return { method: method.toUpperCase(), url: safe(base.href.replace(/\/$/, "") + path, from, local), summary: op.summary || path, input: schema(deref(doc, op.requestBody)), output: schema(deref(doc, op.responses?.[200])) };
  }));
}

/** The name of the property that is a list of things with all these properties. */
const listOf = (doc, schema, wanted) => Object.entries(schema?.properties || {}).find(([, p]) => {
  const item = deref(doc, deref(doc, p)?.items);
  return wanted.every((name) => item?.properties?.[name]);
})?.[0];

const words = (text) => String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => w.replace(/(.{3,}?)(es|s|e)$/, "$1"));

/**
 * Get a price from a shop, starting from its address alone.
 *
 * :param shop: Its address.
 * :param wants: Such as "2 kg Shimla apples, 1 dozen Nendran bananas".
 * :param options.details: What else the person agreed to share, such as {pincode: "682001"}.
 * :param options.local: Allow a shop on this computer.
 * :param options.call: fetch, or a stand-in for tests.
 * :return: {shop, quote, order}: who answered, its price, and the order it did not place.
 * :raises Error: With the reason it stopped.
 */
export async function price(shop, wants, { details = {}, local = false, call = fetch, say = () => {} } = {}) {
  const { url: home, doc: who } = await discover(call, shop, local);
  say(`Found ${who.organization.name} at ${who.organization.domain} (poppy.json, version ${who.protocol_version})`);
  const api = (who.apis || []).find((a) => a.type === "openapi");
  if (!api) throw new Error(`${who.organization.name} offers no OpenAPI service.`);
  const { url: from, data: doc } = await getJson(call, safe(api.url, home, local));
  const ops = operations(doc, from, local);
  say(`It can do: ${ops.map((o) => o.summary).join("; ")}`);

  const catalogue = ops.find((o) => o.method === "GET" && listOf(doc, o.output, ["id", "name", "price"]));
  // Two calls take a basket and return a total. The one that also wants personal details,
  // or an agreed total, is the order.
  const baskets = ops.filter((o) => o.method === "POST" && listOf(doc, o.input, ["id", "quantity"]) && o.output?.properties?.total)
    .sort((a, b) => (a.input.required || []).length - (b.input.required || []).length);
  const [quote, order] = baskets;
  if (!catalogue || !quote) throw new Error("No catalogue and price service that this buyer understands.");
  const itemsField = listOf(doc, quote.input, ["id", "quantity"]);
  const missing = (quote.input.required || []).filter((f) => f !== itemsField && !(f in details));
  if (missing.length) throw new Error(`Asking for a price needs ${missing.join(", ")}. A person has to agree to share that.`);

  const goods = (await getJson(call, catalogue.url)).data[listOf(doc, catalogue.output, ["id", "name", "price"])];
  const basket = wants.split(",").map((want) => {
    const [, amount, unit, name] = want.trim().match(/^(\d+(?:\.\d+)?)\s+(\S+)\s+(.+)$/) || [];
    if (!name) throw new Error(`Write "${want.trim()}" as an amount, a unit and a name.`);
    const found = goods.filter((g) => g.available !== false && words(name).every((w) => words(g.name).includes(w)));
    if (found.length !== 1) throw new Error(found.length ? `"${name}" could be ${found.map((g) => g.name).join(" or ")}. Ask the person.` : `It doesn't sell "${name}".`);
    if (words(found[0].unit)[0] !== words(unit)[0]) throw new Error(`${found[0].name} is sold by the ${found[0].unit}, not the ${unit}. Ask the person.`);
    return { id: found[0].id, quantity: Number(amount) };
  });
  const known = Object.fromEntries(Object.entries(details).filter(([k]) => quote.input.properties[k]));
  const { data } = await getJson(call, quote.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ [itemsField]: basket, ...known }) });
  if (data.ok === false || typeof data.total !== "number") throw new Error(`No price: ${data.reason || "the shop gave no total"}`);
  for (const l of data.lines || []) say(`  ${l.name}: ${l.quantity} ${l.unit} at ${l.unit_price} = ${l.line_total}`);
  say(`Total ${data.total} ${data.currency || ""}${data.delivery_fee === undefined ? "" : `, of which delivery ${data.delivery_fee}`}`);
  if (order) say(`Stopped. "${order.summary}" needs a person's yes, and these details: ${(order.input.required || []).join(", ")}`);
  return { shop: who.organization, quote: data, order: order && { url: order.url.href, needs: order.input.required || [] } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2).filter((a) => a !== "--local");
  const [shop, wants, ...more] = args;
  if (!shop || !wants) { console.error('Usage: node scripts/neutral-buyer.mjs https://shop.example "2 kg Shimla apples" pincode=682001 [--local]'); process.exit(2); }
  const details = Object.fromEntries(more.map((m) => m.split("=")));
  price(shop, wants, { details, local: process.argv.includes("--local"), say: console.log }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}

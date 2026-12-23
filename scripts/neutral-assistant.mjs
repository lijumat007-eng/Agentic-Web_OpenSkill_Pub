// Stands in for the buyer's own assistant: it uses the connector the way any assistant would,
// by the public protocol only. No AI, and nothing imported from this project. It compares the
// shops, prepares an order with the cheapest (or --shop), prints the approval link, and with
// --wait reports what the buyer decided. It never opens the link.
//   node scripts/neutral-assistant.mjs http://localhost:8087/mcp "2 kg Shimla apples, 1 dozen Nendran bananas" 682001 [--shop "Harbour"] [--wait]
const [url, basket, pincode] = process.argv.slice(2);
if (!pincode) throw new Error('Usage: node scripts/neutral-assistant.mjs <connector address> "2 kg apples, 1 dozen bananas" <pincode>');
const wantedShop = process.argv.includes("--shop") ? process.argv[process.argv.indexOf("--shop") + 1].toLowerCase() : "";
const VERSION = "2026-07-28";
let id = 0;

async function ask(method, params = {}) {
  const response = await fetch(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": VERSION, "Mcp-Method": method, ...(params.name ? { "Mcp-Name": params.name } : {}) },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": VERSION, "io.modelcontextprotocol/clientInfo": { name: "neutral-assistant", version: "1.0.0" }, "io.modelcontextprotocol/clientCapabilities": {} } } }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(`${error.code} ${error.message}`);
  return result;
}
const use = async (name, args = {}) => (await ask("tools/call", { name, arguments: args })).structuredContent;

const items = basket.split(",").map((part) => {
  const [, quantity, unit, name] = /^\s*([\d.]+)\s*(kg|g|dozen|piece)s?\s+(.+?)\s*$/i.exec(part) || [];
  if (!name) throw new Error(`Say the amount, the unit and the item, such as "2 kg apples": ${part.trim()}`);
  return { name, quantity: Number(quantity), unit: unit.toLowerCase() };
});

console.log(`Tools: ${(await ask("tools/list")).tools.map((t) => t.name).join(", ")}`);
const { offers, others } = await use("compare_prices", { items, pincode });
for (const o of offers) console.log(`  ₹${o.total}  ${o.shop} (delivery ₹${o.delivery_fee})${o.more_for_less ? `. ${o.more_for_less.quantity} ${o.more_for_less.unit} of ${o.more_for_less.name} would cost ₹${o.more_for_less.saves} less` : ""}`);
for (const o of others) console.log(`  --    ${o.shop}: ${o.not_used || o.cannot_supply}`);
const pick = offers.find((o) => !o.cannot_be_ordered && o.shop.toLowerCase().includes(wantedShop));
if (!pick) throw new Error("No shop can take this order.");
const order = await use("prepare_order", { shop: pick.origin, items: pick.lines.map(({ id: item, quantity, unit }) => ({ id: item, quantity, unit })), pincode });
if (!order.ok) throw new Error(order.reason);
console.log(`Prepared: ${order.shop}, ₹${order.total}. Nothing is ordered yet.\nFor the buyer to open: ${order.approval_link}`);
const status = async () => use("order_status", { reference: order.reference });
let now = await status();
while (process.argv.includes("--wait") && (now.state === "waiting" || (now.state === "approved" && !now.ordered))) {
  await new Promise((r) => setTimeout(r, 3000));
  now = await status();
}
console.log(`Status: ${now.state}${now.ordered === true ? `, order ${now.order_id} is ${now.status}` : ""}`);

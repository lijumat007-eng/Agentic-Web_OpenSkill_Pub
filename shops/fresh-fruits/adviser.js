// The shop's own agent, for shops whose shop.json has an "adviser": one agent, only words. The
// shop runs no AI and has no key. A buyer's agent reads these two files and runs the agent
// itself, on the buyer's own AI, after the buyer agrees. The files are written from the shop's
// own catalogue and delivery rules, so the advice can't disagree with the prices.

/** One line per fruit the adviser may suggest. */
const line = (i) => [i.id, `Rs ${i.price} per ${i.unit}`, `step ${i.step}`, i.max !== undefined ? `at most ${i.max}` : ""].filter(Boolean).join(" | ");

/** What the adviser is told. */
export function instructions({ name, delivery, adviser }, items) {
  const free = delivery.free_over ? `, or free from Rs ${delivery.free_over} of fruit` : "";
  return `You are the fruit adviser of ${name}. You suggest one basket for the occasion, number of guests and budget you are given.
- Use only the fruit below. ${adviser.advice} Every amount is a multiple of its step.
- Add up price x amount for each fruit, plus delivery: Rs ${delivery.fee}${free}. Stay under the budget; if you are over, take less. The smallest order is Rs ${delivery.min_order} of fruit.
- If you aren't told the number of guests, plan for 10.
- Answer with the basket and nothing else, one line per fruit, as id: amount. The buyer's own agent reads only those lines, and asks the shop for the price.
- Never ask for a name, phone, address or payment. You can't take orders.
Fruit:
${items.filter((i) => i.available).map(line).join("\n")}`;
}

/**
 * The adviser's files.
 *
 * :param path: The path asked for.
 * :param shop: shop.json.
 * :param items: The catalogue's items.
 * :return: The file's contents, or null when the path is not one of them.
 */
export function adviserReply(path, shop, items) {
  if (!shop.adviser) return null;
  const { url } = shop.adviser;
  const folder = url.slice(0, url.lastIndexOf("/"));
  const name = url.slice(folder.length + 1);
  if (path === `${folder}/agent-manifest.json`) {
    return { brand: shop.name, networks: [{ name, front_man: name, hocon: `./${name}.network.json`, description: shop.adviser.about }], allowed_peers: [] };
  }
  if (path !== `${folder}/${name}.network.json`) return null;
  return {
    llm_config: { model_name: "openai/gpt-oss-120b" },
    max_steps: 2,
    tools: [{
      name,
      function: { description: shop.adviser.about, parameters: { type: "object", properties: { request: { type: "string", description: "The occasion, the number of guests and the budget. Nothing personal." } }, required: ["request"] } },
      instructions: instructions(shop, items),
      tools: [],
    }],
  };
}

// Lets the visitor's agent ask a shop's own agent, its "adviser", for a basket. The contest
// runtime does the calling; this file decides whom, with what, and what comes back:
//   1. The words to send are checked for anything personal, before anyone is contacted.
//   2. The visitor is asked once, and sees those exact words.
//   3. The shop's contract is read again, then the adviser's files are read and checked.
//   4. The checked files are the ones that run: the runtime is given them instead of
//      fetching them a second time.
//   5. Only item ids and amounts are taken from the answer. The shop's own quote prices them.
// It changes no runtime file: it replaces three of the engine's methods on this page.
import { adviserFiles, basketFrom, budgetIn, checkAdviser, personalDetail, personalWords, shopPhrases } from "./lifecycle/adviser.js";
import { Shops, emit } from "./lifecycle/bind.js";
import { shopJson } from "./lifecycle/net.js";
import { arrival } from "./lifecycle/rules.js";
import { ShopActions } from "./site-actions.js";
import { spendingLimit } from "./spending-limit.js";

const LINK = "shop_adviser"; // the name in the agent's tools and link_slots

export class Advice {
  static checked = new Map(); // adviser's address -> {bound, files, requests: words that may be sent}
  static agreed = new Set(); // "address words" the visitor allowed on the question about contacting shops
  static pinned = new Map(); // address -> text the runtime gets instead of fetching it
  static chat = () => ""; // the visitor's own messages; set by site.js

  /**
   * Take over how the engine finds, asks about and loads an adviser.
   *
   * :param engine: The runtime's engine, booted.
   * :param chat: Returns the visitor's own messages, to recognise their name in a request.
   */
  static install(engine, { chat }) {
    Advice.chat = chat;
    const load = engine.resolveRemote.bind(engine);
    const ask = engine.onConsent;
    // The runtime would keep the first address for ever. This finds and checks it every time.
    engine.resolveLink = (reference, network, base, parentSpan, composition) => {
      if (reference !== LINK) throw new Error("This page links to no such agent.");
      return Advice.link(engine, engine.trace.spans.get(parentSpan)?.args?.request, composition);
    };
    engine.onConsent = (info) => Advice.consent(info, ask);
    engine.resolveRemote = (address, ...rest) => Advice.session(engine, load, address, rest);
  }

  /** A fetch that gives the runtime the checked copy of an adviser's file. */
  static fetch(realFetch) {
    return (input, init) => {
      if (!Advice.pinned.size) return realFetch(input, init);
      const text = Advice.pinned.get(new URL(String(input?.url || input), location.href).href);
      return text === undefined ? realFetch(input, init) : Promise.resolve(new Response(text, { headers: { "Content-Type": "application/json" } }));
    };
  }

  /** Find an adviser that may be asked, and return its address. */
  static async link(engine, request, composition) {
    const problem = personalDetail(request, personalWords(ShopActions.given, Advice.chat()), (await Shops.list()).map((s) => s.name));
    if (problem) throw new Error(`Nothing was sent to an adviser. ${problem} Ask again with only the occasion, the number of guests and the budget${Shops.directory.some((s) => s.name === new URL(s.origin).host) ? ". If that is the name of a shop the visitor added, call website_shop_search without shop first, so this page learns it" : ""}.`);
    // While the visitor reads a question, the message's time limit stands still.
    const { address, origin } = await engine.askVisitor(() => Advice.choose(request), composition);
    engine.runtimeAllowedPeers.add(origin); // for this call only; taken back in session()
    return address;
  }

  static async choose(request) {
    const { shops, asked } = await Shops.bindAll(undefined, { advice: request });
    const named = ({ entry }) => shopPhrases(entry.name).some((p) => request.toLowerCase().includes(p));
    const advisers = shops.filter((s) => s.bound?.contract.adviser);
    // Asked for by name: no other shop answers in its place unless the visitor agrees.
    // A named shop without an adviser stops nobody: "fresh fruits" is also just a phrase.
    const wanted = advisers.filter(named);
    const offering = wanted.length ? wanted : advisers;
    if (!offering.length) throw new Error("No shop this page may use has an adviser. You can still search and compare prices.");
    const reasons = [];
    for (const { bound } of offering) {
      const { origin, name } = bound.entry;
      try {
        const now = await Shops.recheck(bound);
        if (!now.contract.adviser) throw new Error("It no longer has one.");
        const { url } = now.contract.adviser;
        const files = await Advice.read(origin, url);
        const address = origin + url;
        const requests = Advice.checked.get(address)?.requests || new Set();
        Advice.checked.set(address, { bound: now, files, skipped: reasons.join(" ").slice(0, 400), requests: requests.add(request) });
        if (asked) Advice.agreed.add(`${address} ${request}`);
        emit(origin, "adviser", "done", "One agent, words only. It gets no personal details");
        return { address, origin };
      } catch (error) {
        // The shop itself is still fine to buy from, so this is no failed step.
        emit(origin, "adviser", "skipped", `Not used. ${error.message}`);
        reasons.push(`${name}'s own adviser was refused: ${error.message}`);
      }
    }
    const next = wanted.length && advisers.length > wanted.length ? " Another shop has an adviser too: offer that, and ask it only if the visitor agrees." : "";
    throw new Error(`No adviser was used, and nothing was sent to one. Tell the visitor why. ${reasons.join(" ").slice(0, 600)}${next} You can still search, compare and order.`);
  }

  /** Read and check an adviser's two files. */
  static async read(origin, url) {
    const at = adviserFiles(url);
    const [manifest, network] = await Promise.all([shopJson(origin, at.manifest, { maxChars: 8 * 1024 }), shopJson(origin, at.network, { maxChars: 24 * 1024 })]);
    const { problems, files } = checkAdviser(manifest, network, url);
    if (problems.length) throw new Error(problems.slice(0, 5).join(" "));
    return files;
  }

  /** The runtime's question before each call. Not asked twice for the same words. */
  static async consent(info, ask) {
    if (info.kind !== "network") return ask(info);
    const [address, { bound }] = [...Advice.checked].find(([a, c]) => new URL(a).host === info.peerOrigin && c.requests.has(info.requestText)) || [null, {}];
    if (!address) throw new Error("Nothing was sent: these are not the words this page checked.");
    if (Advice.agreed.delete(`${address} ${info.requestText}`)) return "allow";
    return ask({ ...info, peerLabel: `${bound.entry.name}'s adviser`, peerOrigin: bound.entry.origin, requestText: `Run the shop's own adviser in this page, on your AI. It gets only these words: ‘${info.requestText}’` });
  }

  /** The adviser, made from the checked files, with its answer cut down to a priced basket. */
  static async session(engine, load, address, rest) {
    const known = Advice.checked.get(String(address));
    if (!known) throw new Error("This page has not checked that agent. Nothing was sent to it.");
    const { bound, files, requests, skipped } = known;
    const { origin } = bound.entry;
    const { folder, name, manifest, network } = adviserFiles(address.slice(origin.length));
    const pins = { [origin + manifest]: files.manifest, [origin + network]: files.network, [`${origin}${folder}/links.json`]: "{}" };
    engine.registry.cache.delete(engine.registry.cacheKey(origin + folder, name)); // never an earlier copy
    for (const [at, text] of Object.entries(pins)) Advice.pinned.set(at, text);
    let session;
    try {
      session = await load(address, ...rest);
    } finally {
      for (const at of Object.keys(pins)) Advice.pinned.delete(at);
      engine.runtimeAllowedPeers.delete(origin);
    }
    return {
      invoke: async (request, options) => {
        const words = request.user_message.text;
        if (!requests.delete(words) || Object.keys(request.sly_data || {}).length) throw new Error("Nothing was sent: these are not the words this page checked.");
        const { result } = await session.invoke(request, options);
        return { result: { ...await Advice.basket(bound, words, result.text), ...(skipped ? { not_used: `${skipped} This basket is from ${bound.entry.name} instead. Tell the visitor both.` } : {}) }, slyData: {} };
      },
    };
  }

  /** What the visitor's agent gets: the basket, priced by the shop. None of the adviser's words. */
  static async basket(bound, words, answer) {
    const { name, origin } = bound.entry;
    const { items, left_out } = basketFrom(answer, await Shops.freshCatalog(bound));
    if (!items.length) return { ok: false, reason: `${name}'s adviser gave no basket this page can use. The visitor can ask again, with the occasion, the number of guests and a budget.` };
    const priced = await ShopActions.price({ shop: origin, items });
    if (!priced.ok) return { ok: false, reason: `${name}'s adviser suggested a basket the shop can't sell. ${priced.reason}` };
    const { lines, subtotal, delivery_fee, total, priced_by } = priced;
    const budget = budgetIn(words);
    const limit = spendingLimit.problem(total);
    const when = arrival(bound.contract.delivery);
    const offer = { shop: name, origin, lines, delivery_fee, total, ...when, ...(priced.quote_id ? {} : { estimate: true }), ...(limit ? { cannot_be_ordered: limit } : {}) };
    ShopActions.onAdvice(offer);
    return {
      ok: true, shop: name, origin, lines, subtotal, delivery_fee, total, ...when, priced_by,
      ...(budget && total > budget ? { over_budget: `₹${Math.round((total - budget) * 100) / 100} more than the ₹${budget} asked for. Say so.` } : {}),
      ...(left_out.length ? { left_out: `${left_out.join(", ")}: not in an amount the shop sells.` } : {}),
      ...(limit ? { cannot_be_ordered: limit } : {}),
      note: "The shop's adviser chose the fruit and amounts; the shop's quote gave the prices. Only a suggestion: the visitor decides.",
    };
  }
}

// Turns a shop from the directory into one the agent's fixed shop_* tools can call
// (PLAN §3): found → your OK → poppy.json read → contract read → checked → catalogue read →
// endpoints probed → trust verdict → ready. Each step is reported to the page's
// lifecycle panel. A shop is bound for this visit only.
import { CONTRACT_PATH, addressProblem, checkContract, checkFreshness, checkPoppy } from "./validate.js";
import { addedShopName, cleanCatalog } from "./rules.js";
import { readAdded } from "../added-shops.js";
import { canCall, shopJson } from "./net.js";

export const events = new EventTarget();
export const emit = (origin, step, state, detail = "", rules = null) => events.dispatchEvent(new CustomEvent("step", { detail: { origin, step, state, detail, rules, at: Date.now() } }));

const PAGE = location.origin;
const MAX_SHOPS = 5; // compared at once
export const DEV = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) || location.hostname.endsWith(".localhost");

const ADDED = "added by the visitor";
// Adding a shop reloads the page, which would forget what the others are called. The names are
// the cleaned ones from addedShopName(), and are replaced when the contract is read again.
const NAMES_KEY = "openskill-added-names";
const names = {
  read() { try { return JSON.parse(sessionStorage.getItem(NAMES_KEY)) || {}; } catch { return {}; } },
  keep(origin, name) { try { sessionStorage.setItem(NAMES_KEY, JSON.stringify({ ...names.read(), [origin]: name })); } catch { /* only a convenience */ } },
};

export class Shops {
  static directory = null;
  static example = ""; // a demo shop that is not listed, for trying the test box
  static connector = ""; // where a buyer's own assistant can use the same shops
  static bound = new Map(); // origin -> {entry, contract, verdict, endpoints}
  static pending = new Map(); // origin -> Promise, so two tool calls bind once
  static refused = new Map(); // origin -> reason, remembered for this visit
  static caught = new Map(); // those of them that passed every check first -> forBuyer, see drop()
  static allowed = new Set(); // origins the visitor allowed together, before binding them
  static asking = null; // the question about several shops that is open now
  static reviewing = Promise.resolve(); // review cards are shown one at a time
  // Asks the visitor before first contact with a list of shops; set by site.js. Resolves
  // true to go ahead.
  static askToContact = async () => false;
  static askToReview = async () => false;

  /** This site's curated list of shops, after any the visitor added (PLAN §3.1 step 1). */
  static async list() {
    if (!Shops.directory) {
      const response = await fetch(new URL("directory.json", document.baseURI), { cache: "no-store", credentials: "omit" });
      const data = await response.json();
      if (!addressProblem(data.try_shop, { allowLoopback: DEV })) Shops.example = data.try_shop;
      if (!addressProblem(data.connector, { allowLoopback: DEV })) Shops.connector = data.connector;
      Shops.directory = (Array.isArray(data.shops) ? data.shops : []).filter((s) => {
        const problem = addressProblem(s.origin, { allowLoopback: DEV });
        if (problem) console.warn("Directory entry skipped", s.origin, problem);
        return !problem && typeof s.name === "string" && s.name.length <= 80;
      }).map(({ name, origin, area, about, serves }) => ({
        name, origin, area: String(area || "").slice(0, 80), about: String(about || "").slice(0, 200),
        // Optional pincode beginnings, to leave a shop alone when it can't deliver anyway.
        ...(Array.isArray(serves) ? { serves: serves.filter((p) => /^\d{1,6}$/.test(p)) } : {}),
      }));
      // First, so the limit on how many shops are compared never drops one the visitor chose.
      // Until its contract is read, an added shop is only an address.
      Shops.directory.unshift(...readAdded(document.cookie, { allowLoopback: DEV })
        .filter((origin) => !Shops.directory.some((s) => s.origin === origin))
        .map((origin) => ({ name: names.read()[origin] || new URL(origin).host, origin, area: names.read()[origin] ? ADDED : `${ADDED}; its name is not known until every shop is searched`, about: "", added: true })));
    }
    return Shops.directory;
  }

  /**
   * Find the directory entry the model meant: an exact origin, an exact name, or part of
   * a name that only one shop has ("Fresh Fruits"). Only listed shops can ever match, and
   * the visitor sees the shop's full name and origin before anything is sent.
   *
   * :raises Error: With the list of shops, when it matches none.
   */
  static async find(shop) {
    const all = await Shops.list();
    const wanted = String(shop || "").trim().toLowerCase().replace(/\/$/, "");
    const partly = wanted.length >= 4 ? all.filter((s) => s.name.toLowerCase().includes(wanted)) : [];
    const entry = all.find((s) => s.origin === wanted || s.name.toLowerCase() === wanted) || (partly.length === 1 ? partly[0] : undefined);
    if (!entry) throw new Error(`No shop "${String(shop).slice(0, 60)}" in this site's directory. Pass a listed shop's origin exactly.`);
    return entry;
  }

  /**
   * Make a shop callable, running each lifecycle step once per visit.
   *
   * :param shop: Its origin or exact name.
   * :return: {entry, contract, catalog, verdict, endpoints}.
   * :raises Error: The visible reason when any step fails or the visitor says no.
   */
  static async bind(shop) {
    const entry = await Shops.find(shop);
    if (Shops.bound.has(entry.origin)) return Shops.bound.get(entry.origin);
    if (Shops.refused.has(entry.origin)) throw new Error(Shops.refused.get(entry.origin));
    if (!Shops.pending.has(entry.origin)) {
      const running = Shops.run(entry).finally(() => Shops.pending.delete(entry.origin));
      const settled = (result) => events.dispatchEvent(new CustomEvent("settled", { detail: { origin: entry.origin, ...result } }));
      running.then((bound) => settled({ bound }), (error) => settled({ error }));
      Shops.pending.set(entry.origin, running);
    }
    return Shops.pending.get(entry.origin);
  }

  /** Check a shop the visitor has just added, or again. Their click was the OK to contact it. */
  static async check(origin) {
    Shops.refused.delete(origin);
    Shops.caught.delete(origin);
    Shops.bound.delete(origin);
    Shops.allowed.add(origin);
    return Shops.bind(origin);
  }

  /**
   * Make every suitable shop callable at once, with one question to the visitor. A shop
   * that fails its checks doesn't stop the others.
   *
   * :param pincode: Optional; leaves out shops listed as serving other areas only.
   * :param options.advice: The words meant for a shop's adviser, to show in the question.
   * :return: {shops: [{entry, bound} or {entry, problem}], left_out: number of shops over the
   *   limit, asked: whether the visitor has just answered yes to the question}.
   * :raises Error: When the visitor allows none of them.
   */
  static async bindAll(pincode, { advice = "" } = {}) {
    const suitable = (await Shops.list()).filter((s) => !pincode || !s.serves?.length || s.serves.some((p) => pincode.startsWith(p)));
    const entries = suitable.slice(0, MAX_SHOPS);
    let declined = [];
    let asked = false;
    while (Shops.asking) await Shops.asking;
    const fresh = entries.filter(({ origin }) => ![Shops.bound, Shops.refused, Shops.pending, Shops.allowed].some((known) => known.has(origin)));
    // Named in the question too, so the visitor can see every shop this search will use.
    const already = entries.filter((entry) => !fresh.includes(entry) && !Shops.refused.has(entry.origin));
    if (fresh.length > 1 || (fresh.length === 1 && (already.length || advice))) {
      const answer = Shops.askToContact(fresh, already, advice).catch(() => false);
      Shops.asking = answer.then(() => { Shops.asking = null; });
      const yes = await answer;
      asked = yes;
      for (const entry of fresh) {
        const { origin } = entry;
        if (yes) { Shops.allowed.add(origin); continue; }
        emit(origin, "found", "done", Shops.source(entry));
        emit(origin, "consent", "failed", "You did not allow it. Nothing was sent to it.");
      }
      if (!yes && fresh.length === entries.length) throw new Error("The visitor did not allow contacting the shops. Nothing was sent to them.");
      if (!yes) declined = fresh;
    }
    const shops = await Promise.all(entries.map((entry) => (declined.includes(entry)
      ? { entry, problem: "The visitor did not allow contacting it." }
      : Shops.bind(entry.origin).then((bound) => ({ entry, bound }), (error) => ({ entry, problem: error.message })))));
    return { shops, left_out: suitable.length - entries.length, asked };
  }

  /**
   * Read a shop's contract again before trusting it with something new. A changed contract
   * goes through every check again, with its questions to the visitor.
   *
   * :return: The shop as bind() returns it.
   */
  static async recheck(bound) {
    const { origin } = bound.entry;
    const now = await shopJson(origin, bound.contractPath, { maxChars: 64 * 1024 });
    if (JSON.stringify(now) === JSON.stringify(bound.contract)) return bound;
    return Shops.check(origin);
  }

  /**
   * Stop using a shop for the rest of the visit: its contract was fine, what it did was not.
   *
   * :param why: What it did, in words for the visitor and the agent alike.
   * :param forBuyer: One more sentence that only the page shows. Not for the agent.
   * :return: The reason, with the shop's name.
   */
  static drop({ entry: { name, origin } }, why, forBuyer = "") {
    const reason = `${name} was refused by the safety check: ${why}`;
    Shops.bound.delete(origin);
    Shops.refused.set(origin, reason);
    Shops.caught.set(origin, forBuyer);
    const shown = why[0].toUpperCase() + why.slice(1) + forBuyer;
    emit(origin, "bill", "failed", shown);
    events.dispatchEvent(new CustomEvent("settled", { detail: { origin, error: Object.assign(new Error(reason), { step: "bill", reasons: [shown] }) } }));
    return reason;
  }

  static source({ name, added }) {
    return `${name}, ${added ? "added by you" : "in this site's directory"}`;
  }

  static async run(entry) {
    const { origin } = entry;
    // `step` and `reasons` on the error are for the page; the model gets only the message.
    const fail = (step, reason, remember = true, shown = reason, reasons = [shown], state = "failed") => {
      emit(origin, step, state, shown);
      if (remember) Shops.refused.set(origin, reason);
      throw Object.assign(new Error(reason), { step, reasons });
    };
    // A shop that is only busy or slow is not a bad one: the next search tries it again.
    const unreadable = (step, what, error) => {
      if (!error.passing) fail(step, `${what}: ${error.message}`);
      const reason = `${entry.name} can't be used right now. ${error.message} It can be tried again later.`;
      fail(step, reason, false, reason, [reason], "missed");
    };
    emit(origin, "found", "done", Shops.source(entry));
    emit(origin, "consent", "running", "Waiting for your OK");
    if (!Shops.allowed.has(origin) && !await Shops.askToContact([entry])) {
      // Not remembered: the visitor may say yes next time.
      fail("consent", `The visitor did not allow contacting ${entry.name}. Nothing was sent to it.`, false);
    }
    Shops.allowed.add(origin);
    emit(origin, "consent", "done", "You allowed it for this visit");
    const refuse = (deny, rules) => {
      const broken = rules.filter((r) => r.verdict === "DENY").length;
      emit(origin, "check", "failed", `${broken} ${broken === 1 ? "rule" : "rules"} broken`, rules);
      // The wording guidance is here, not in the instructions, so ordinary messages stay small.
      fail("gate", `${entry.name} was refused by this shopping agent's own safety check. Whatever this result's status, list each reason for the visitor, naming what the shop asks for: ${deny.slice(0, 5).join(" ")} Only its description was read; nothing about the visitor was sent.`, true, "DENY: refused. Only its description was read; nothing about you was sent.", deny);
    };
    // The front door other agents use too. Optional: a missing or unreadable one is no
    // reason to refuse, because the contract still has to pass every rule by itself.
    let contractPath = CONTRACT_PATH;
    const front = checkPoppy(await shopJson(origin, "/.well-known/poppy.json", { maxChars: 64 * 1024, timeoutMs: 4000 }).catch(() => null), origin, { allowLoopback: DEV });
    if (front.usable) {
      if (front.deny.length) {
        emit(origin, "poppy", "failed", "/.well-known/poppy.json");
        refuse(front.deny, front.rules);
      }
      contractPath = front.contractPath;
      emit(origin, "poppy", "done", "/.well-known/poppy.json");
    } else emit(origin, "poppy", "skipped", "None that this agent can use, so it reads the contract directly");
    let contract;
    try {
      contract = await shopJson(origin, contractPath, { maxChars: 64 * 1024 });
    } catch (error) {
      unreadable("contract", `${entry.name} has no readable contract`, error);
    }
    emit(origin, "contract", "done", contractPath);
    let gate = checkContract(contract, origin, PAGE, { allowLoopback: DEV });
    if (gate.verdict === "DENY") refuse(gate.deny, gate.rules);
    emit(origin, "check", "done", "No rule broken", gate.rules);
    if (entry.added) {
      entry.area = ADDED;
      entry.name = addedShopName(contract.shop.name, new URL(origin).host, (await Shops.list()).filter((s) => s !== entry).map((s) => s.name));
      names.keep(origin, entry.name);
      emit(origin, "found", "done", Shops.source(entry));
    }
    let catalog;
    try {
      catalog = cleanCatalog(await shopJson(origin, contract.capabilities.search.url, { maxChars: 1024 * 1024 }));
    } catch (error) {
      unreadable("catalog", `${entry.name}'s catalogue can't be used`, error);
    }
    emit(origin, "catalog", "done", `${catalog.items.length} items`);
    gate = checkFreshness(gate, catalog.as_of);
    emit(origin, "check", "done", "No rule broken", gate.rules);
    const caps = contract.capabilities;
    const endpoints = { search: "direct" };
    if (caps.quote) endpoints.quote = await canCall(origin, caps.quote.url) ? "direct" : "unreachable";
    if (caps.order?.mode === "handoff") endpoints.order = "handoff";
    else if (caps.order) endpoints.order = gate.pageMayOrder && await canCall(origin, caps.order.url) ? "direct" : "unreachable";
    if (caps.order_status) endpoints.order_status = "direct";
    if (contract.agent) emit(origin, "agent", "done", "It has one, asked only for more than its usual largest order");
    emit(origin, "probe", "done", Object.entries(endpoints).map(([k, v]) => `${k}: ${v}`).join(", "));
    if (gate.verdict === "REVIEW") {
      emit(origin, "gate", "running", `Needs your review: ${gate.review.join(" ")}`);
      const answer = Shops.reviewing.then(() => Shops.askToReview(entry, gate.review));
      Shops.reviewing = answer.catch(() => {});
      if (!await answer) fail("gate", `The visitor did not accept ${entry.name}: ${gate.review.join(" ")}`, false);
    }
    emit(origin, "gate", "done", gate.verdict === "ALLOW" ? "ALLOW: no concerns" : "REVIEW: you accepted it");
    const bound = { entry, contract, contractPath, catalog, catalogAt: Date.now(), verdict: gate.verdict, endpoints };
    Shops.bound.set(origin, bound);
    emit(origin, "bound", "done", "Ready for search, quote and order");
    return bound;
  }

  /** The catalogue, read again when the shop says it may have changed. */
  static async freshCatalog(bound, { signal, force = false } = {}) {
    const age = (Date.now() - bound.catalogAt) / 1000;
    if (force || age > Math.min(bound.catalog.valid_for_seconds || 0, 300)) {
      bound.catalog = cleanCatalog(await shopJson(bound.entry.origin, bound.contract.capabilities.search.url, { maxChars: 1024 * 1024, signal }));
      bound.catalogAt = Date.now();
    }
    return bound.catalog;
  }
}

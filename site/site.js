// Mounts the assistant in the page and owns everything the model must not decide: asking
// before a shop is first contacted, the order dialog (which names the SHOP's origin), the
// list of real orders, and the lifecycle panel. Based on the agentify-website template.
import { Advice } from "./advice.js";
import { patientFetch } from "./ai-limit.js";
import { forPeople, offerText, showAmounts, tipText, writeBasket } from "./basket.js";
import { MAX_ADDED, addedCookie, readAdded, typedAddress } from "./added-shops.js";
import { DEV, Shops, events } from "./lifecycle/bind.js";
import { comes, detailFields, privacy, typed } from "./order-form.js";
import { ShopActions } from "./site-actions.js";
import { unitNotAgreed, unverifiedOrderIds } from "./lifecycle/rules.js";
import { spendingLimit } from "./spending-limit.js";

const STEPS = {
  found: "Found",
  consent: "Your OK to contact it",
  poppy: "Shop described itself",
  contract: "Contract read",
  check: "Contract checked",
  catalog: "Catalogue read",
  probe: "Endpoints probed",
  gate: "Trust verdict",
  bound: "Ready to use",
  agent: "Its own agent",
  bill: "Bill compared with its price list",
  adviser: "Its own adviser",
};

const CHECK_KEY = "openskill-check-shop"; // the address to check after the page has reloaded

export class AssistantMount {
  static GREETING = "I am your personal shopping agent. I can find fruit shops in this site's directory, compare their prices, ask a shop's own adviser for ideas, and place a demo order after you confirm. Nothing is paid or delivered.";

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    AssistantMount.watchLifecycle();
    AssistantMount.setUpFolds();
    AssistantMount.setUpLimit();
    AssistantMount.setUpShops();
    AssistantMount.setUpOrders();
    window.fetch = patientFetch(Advice.fetch(window.fetch.bind(window)), AssistantMount.showWait, AssistantMount.showUsedUp);
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      Advice.install(booted.engine, { chat: () => [...document.querySelectorAll("#ns-msgs .ns-msg.user")].map((e) => e.textContent).join("\n") });
      Shops.askToContact = AssistantMount.askToContact;
      Shops.askToReview = AssistantMount.askToReview;
      ShopActions.onCompare = AssistantMount.showComparison;
      ShopActions.onAdvice = (offer) => AssistantMount.showComparison({ offers: [offer], others: [], advice: true });
      ShopActions.onQuote = AssistantMount.gatherQuotes;
      ShopActions.refreshShopList(booted.engine.actions);
      events.addEventListener("settled", () => ShopActions.refreshShopList(booted.engine.actions));
      AssistantMount.watchReplies();
      AssistantMount.checkJustAdded();
      const needsKey = !booted.engine.mockLLM && !booted.engine.publisherFundedLLM && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      status.textContent = needsKey ? "To chat, add your own AI key in “AI model settings” under the chat. No key? " : "Assistant connected to this page.";
      if (needsKey) {
        const link = document.createElement("a");
        link.href = "buy.html";
        link.textContent = "Shop without AI";
        status.append(link, ".");
      }
      document.querySelector("#assistant").classList.toggle("needs-key", needsKey);
      if (!needsKey) {
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first) first.textContent = AssistantMount.GREETING;
      }
      return booted.engine;
    } catch (error) {
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Before the first contact with shops: the runtime's consent card, naming every origin.
   *
   * :param already: Shops this search also uses that the visitor allowed before; named, not asked about.
   * :param advice: Words for a shop's own adviser. The visitor sees all of them.
   */
  static async askToContact(entries, already = [], advice = "") {
    const names = (list) => list.map((e) => e.name).join(", ");
    const also = already.length ? ` Also used: ${names(already)}, which you already allowed.` : "";
    const answer = await AssistantMount.consent({
      peerLabel: entries.length === 1 ? entries[0].name : `${entries.length} shops (${names(entries)})`,
      peerOrigin: entries.map((e) => e.origin).join(", "),
      shops: entries.map(({ name, origin }) => ({ name, origin })),
      requestText: `Read ${entries.length === 1 ? "its contract and catalogue, and ask it" : "their contracts and catalogues, and ask them"} for prices. Only items and a pincode are sent before you approve an order.${also}${advice ? ` If a shop has its own adviser, it runs in this page, on your AI, and gets only these words: ‘${advice}’` : ""}`,
    });
    return answer === "allow" || answer === "always";
  }

  /** A shop the trust gate marked REVIEW: the visitor sees the reasons and decides. */
  static async askToReview(entry, reasons) {
    const answer = await AssistantMount.consent({
      peerLabel: `${entry.name} (needs your review)`,
      peerOrigin: entry.origin,
      requestText: reasons.join(" "),
    });
    return answer === "allow" || answer === "always";
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    if (card) AssistantMount.writeSlip(card, info);
    const decision = await answer;
    if (card) {
      card.dataset.answer = decision === "decline" ? "no" : "yes";
      const done = card.querySelector(".ns-consent-done");
      if (done) done.textContent = decision === "decline" ? "✕ You said no" : "✓ You allowed it";
    }
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Put our own words on the runtime's consent card: who would be contacted, line by line, and
   * what for. The runtime cuts the reason at 140 characters, which would hide reasons to say no.
   */
  static writeSlip(card, { peerLabel, peerOrigin, requestText = "", shops, est }) {
    const make = (tag, ...content) => { const el = document.createElement(tag); el.append(...content); return el; };
    const title = card.querySelector(".ns-consent-title");
    title.textContent = `Contact ${shops?.length > 1 ? `${shops.length} shops` : peerLabel}?`;
    const list = make("ul", ...(shops?.length > 1 ? shops.map((s) => make("li", make("strong", s.name), " ", make("span", s.origin))) : [make("li", peerOrigin)]));
    card.querySelector(".ns-consent-sub").replaceChildren(list);
    // Words that would be sent to a shop's own adviser stand apart from ours.
    const [, ours, sent] = requestText.match(/^(.*only these words: )(‘.*’)$/s) || [null, requestText, ""];
    card.querySelector(".ns-consent-req")?.replaceChildren(ours, ...(sent ? [make("q", sent)] : []), ...(est?.totalTokens ? [make("small", ` About ${Number(est.totalTokens).toLocaleString("en-IN")} tokens of your AI plan.`)] : []));
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", `Your agent asks first. ${title.textContent}`);
    title.tabIndex = -1;
    title.focus({ preventScroll: true });
    // The runtime scrolled to the end before the card had these words. Its buttons must be in view.
    card.parentElement.scrollTop = card.parentElement.scrollHeight;
  }

  /**
   * Ask the visitor to confirm an order. Everything shown is worked out by this page and
   * the shop, never taken from the model's words. The visitor types where it should go here,
   * so the model never learns it.
   *
   * :raises Error: The reason, when the order can't go ahead; the model receives it.
   */
  static async review(items) {
    const own = items.length === 1 && items[0].origin === location.origin && items[0].action === "shop_order";
    if (!own) {
      if (items.some((i) => i.action === "shop_order")) throw new Error("Nothing ran. An order needs its own confirmation, so ask for it on its own.");
      return AssistantMount.defaultReview(items);
    }
    // One order dialog per visitor message: a model that loops or asks again after
    // "Don't order" can't nag the visitor or order twice.
    const message = AssistantMount.currentMessage();
    if (AssistantMount.askedFor === message) {
      throw new Error("Nothing was sent. This page already showed or blocked an order for this message. Do not call this tool again now; tell the visitor what happened and wait for their next message.");
    }
    const proposal = await ShopActions.prepare(items[0].arguments);
    if (proposal.overLimit && AssistantMount.askedFor !== message) {
      // A blocked order counts as the one for this message, so a model can't try a smaller
      // or split order that the visitor never asked for.
      AssistantMount.askedFor = message;
      AssistantMount.warn(document.querySelector("#ns-msgs").lastElementChild, `Blocked by this page. ${proposal.overLimit.replace("the visitor's", "your")} Nothing was ordered. You can change the limit under "Your spending limit".`);
    }
    if (proposal.refusal) throw new Error(proposal.refusal);
    const unitProblem = unitNotAgreed(proposal.lines, AssistantMount.agreedText(message));
    if (unitProblem) throw new Error(`Nothing was ordered. ${unitProblem}`);
    if (AssistantMount.askedFor === message) throw new Error("Nothing was sent. The visitor is already being asked about an order for this message.");
    AssistantMount.askedFor = message;
    const confirmed = await new Promise((resolve) => AssistantMount.openDialog(AssistantMount.dialogContent(items[0].arguments, proposal), (details) => {
      // Approved at the click: a page in the background gets "close" events late.
      if (details) ShopActions.approve(items[0].arguments, proposal, details);
      resolve(Boolean(details));
    }));
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static askedFor = null;

  static currentMessage() {
    const sent = document.querySelectorAll("#ns-msgs .ns-msg.user");
    return sent[sent.length - 1] || document.body;
  }

  /**
   * The visitor's last two messages up to `message`, with the replies between them. Enough
   * for "How many dozen?" then "3", or the amount first and the name next; an amount from
   * an older, different request doesn't count.
   */
  static agreedText(message) {
    const shown = [...document.querySelectorAll("#ns-msgs > *")].filter((e) => e.dataset.welcome !== "true");
    const upTo = shown.slice(0, shown.indexOf(message) + 1);
    const visitor = upTo.filter((e) => e.classList.contains("user"));
    const from = visitor.length > 1 ? upTo.indexOf(visitor.at(-2)) : 0;
    return upTo.slice(from).map((e) => e.textContent).join("\n");
  }

  /** The dialog's words, details and fields. exact() is what would be sent, for what is typed so far. */
  static dialogContent(args, proposal) {
    const shop = proposal.bound.entry;
    const demo = proposal.bound.contract.shop.demo === true;
    const piece = (l) => (l.unit === "dozen" ? ` (${l.quantity * 12} pieces)` : "");
    const details = {
      "Shop": shop.name,
      "Sent to (origin)": shop.origin,
      "Items": proposal.lines.map((l) => `${l.name}: ${l.quantity} ${l.unit}${piece(l)} × ₹${l.unit_price} = ₹${l.line_total}`).join("; "),
      "Delivery": [proposal.delivery_fee ? `₹${proposal.delivery_fee}` : "Free", comes(proposal.bound)].filter(Boolean).join("; "),
      "Total": `₹${proposal.total} (${proposal.priced_by})`,
    };
    const limit = spendingLimit.read().amount;
    if (limit !== null) details["Your spending limit"] = `₹${limit} per order`;
    if (proposal.agent_offer) details["About this price"] = offerText(proposal);
    if (proposal.estimate_differs) details["Check the price"] = `The shop's own price list comes to ₹${proposal.estimate}, but it quoted ₹${proposal.total}. The quote is what it will charge.`;
    details["Can it be cancelled?"] = "No, not from here";
    return {
      title: `Send this order to ${shop.name}?`,
      sentence: `This page will send this ${demo ? "demo " : ""}order to ${shop.origin}. Only the items and the details below are sent: no AI key, no cookies.`,
      privacy: privacy(proposal.bound, "your agent or its AI"),
      fields: detailFields(proposal.bound, args.pincode, ShopActions.given.at(-1)),
      confirm: `Send the order to ${shop.name}`,
      decline: "Don't order",
      details,
      exact: (typedSoFar) => `POST ${shop.origin}${proposal.bound.contract.capabilities.order.url}\n${JSON.stringify(ShopActions.orderBody(args, proposal, typedSoFar), null, 2)}`,
    };
  }

  /**
   * The order dialog. It answers at the click itself, with what was typed, or null for no.
   * Not an HTML form on purpose, like the limit: the agent must not be able to fill it in.
   */
  static openDialog(content, answer) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    const list = document.createElement("dl");
    for (const [label, value] of Object.entries(content.details)) {
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = value;
      list.append(term, description);
    }
    const where = document.createElement("div");
    where.className = "order-fields";
    const whereTitle = document.createElement("h3");
    whereTitle.textContent = "Where should it go?";
    const who = document.createElement("p");
    who.textContent = content.privacy;
    where.append(whereTitle, who, ...content.fields);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    const showExact = () => { exactText.textContent = content.exact(typed(where)); };
    where.addEventListener("input", showExact);
    showExact();
    exact.append(exactLabel, exactText);
    let done = false;
    const finish = (details) => {
      if (done) return;
      done = true;
      dialog.close();
      dialog.remove();
      answer(details);
    };
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", () => {
      const wrong = [...where.querySelectorAll("input")].find((input) => !input.checkValidity());
      if (wrong) wrong.reportValidity(); // the browser says what is wrong, at the field
      else finish(typed(where));
    });
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", () => finish(null));
    // Escape closes the dialog without ordering.
    dialog.addEventListener("close", () => finish(null));
    dialog.append(heading, sentence, list, where, exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /** Sections that fold start closed, then stay as the visitor left them, in this tab. */
  static setUpFolds() {
    for (const section of document.querySelectorAll("details.fold")) {
      const key = `openskill-open-${section.id}`;
      try { section.open = sessionStorage.getItem(key) === "yes"; } catch { /* closed */ }
      section.addEventListener("toggle", () => {
        try { sessionStorage.setItem(key, section.open ? "yes" : ""); } catch { /* it starts closed next time */ }
      });
    }
  }

  /**
   * The visitor's controls for the limit. Not an HTML form on purpose: the runtime can turn
   * a page's forms into agent tools, and the agent must not be able to change this.
   */
  static setUpLimit() {
    const input = document.querySelector("#limit-amount");
    const note = document.querySelector("#limit-note");
    const show = () => {
      const { amount, broken } = spendingLimit.read();
      document.querySelector("#limit-now").textContent = broken ? "Your saved limit can't be read, so orders are blocked. Set it again."
        : amount === null ? "No limit set. You still approve every order."
          : `Orders over ₹${amount.toLocaleString("en-IN")} are blocked.`;
      // Seen with the section closed, so a limit is never in force unnoticed.
      document.querySelector("#limit-short").textContent = broken ? "(can't be read: orders are blocked)" : amount === null ? "(none)" : `(₹${amount.toLocaleString("en-IN")} per order)`;
      document.querySelector("#limit-remove").hidden = amount === null;
    };
    const save = () => {
      const ok = spendingLimit.save(input.value.trim() === "" ? NaN : Number(input.value));
      note.textContent = ok ? "" : "Enter a whole number of rupees, from 1 to 10,00,000. Your limit has not changed.";
      input.setAttribute("aria-invalid", String(!ok));
      if (ok) input.value = "";
      show();
    };
    document.querySelector("#limit-save").addEventListener("click", save);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") save(); });
    document.querySelector("#limit-remove").addEventListener("click", () => {
      spendingLimit.save(null);
      note.textContent = "";
      show();
      input.focus();
    });
    window.addEventListener("storage", show); // changed in another tab
    show();
  }

  /**
   * The visitor's controls for adding a shop by address. Like the limit, not an HTML form.
   * The browser blocks every address that wasn't in the page when it loaded, so a new one
   * needs a reload: the server then sends the page with that address unblocked.
   */
  static setUpShops() {
    const input = document.querySelector("#add-address");
    const note = document.querySelector("#add-note");
    const read = () => readAdded(document.cookie, { allowLoopback: DEV });
    const refuse = (text) => {
      note.textContent = text;
      input.setAttribute("aria-invalid", String(Boolean(text)));
    };
    const busy = () => document.querySelector(".ns-inputbar")?.dataset.turnActive === "true";
    const save = (origins) => {
      document.cookie = addedCookie(origins, { secure: location.protocol === "https:" });
      return read().join() === origins.join();
    };
    const add = async () => {
      const { origin, problem } = typedAddress(input.value, { allowLoopback: DEV });
      if (problem) return refuse(problem);
      if (busy()) return refuse("Wait until the assistant has answered, then add the shop. The page has to reload.");
      const now = read();
      if (origin === location.origin) return refuse("That is this site's own address.");
      if (now.includes(origin)) return refuse("You have already added that shop. Use its Check now button.");
      if ((await Shops.list()).some((s) => s.origin === origin && !s.added)) return refuse("That shop is already in this site's directory.");
      if (now.length >= MAX_ADDED) return refuse(`You can add ${MAX_ADDED} shops. Remove one first.`);
      if (!save([...now, origin])) return refuse("Your browser doesn't let this page remember the shop, so it can't be added.");
      try { sessionStorage.setItem(CHECK_KEY, origin); } catch { /* then it is checked when first used */ }
      location.reload();
    };
    document.querySelector("#add-save").addEventListener("click", add);
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") add(); });
    events.addEventListener("settled", ({ detail }) => AssistantMount.showChecked(detail));
    const button = (text, label, click) => {
      const element = document.createElement("button");
      element.type = "button";
      element.textContent = text;
      element.setAttribute("aria-label", label);
      element.addEventListener("click", click);
      return element;
    };
    const row = ({ name, origin, area, added }) => {
      const item = document.createElement("li");
      item.dataset.origin = origin;
      const title = document.createElement("strong");
      title.textContent = name;
      const address = document.createElement("a");
      address.href = origin;
      address.target = "_blank";
      address.rel = "noopener noreferrer";
      address.textContent = origin;
      const where = document.createElement("span");
      where.textContent = added ? "Added by you" : area;
      const result = document.createElement("p");
      result.setAttribute("role", "status");
      result.textContent = "Not checked yet on this visit.";
      item.append(title, address, where, result);
      if (added) {
        item.append(button("Check now", `Check ${name} now`, () => AssistantMount.checkAdded(origin)), button("Remove", `Remove ${name}`, () => {
          if (busy()) return refuse("Wait until the assistant has answered, then remove the shop. The page has to reload.");
          save(read().filter((o) => o !== origin));
          location.reload();
        }));
      }
      return item;
    };
    AssistantMount.shopsListed = Shops.list().catch(() => []).then((shops) => {
      document.querySelector("#known-count").textContent = `(${shops.length})`;
      const own = document.querySelector("#own-assistant");
      own.hidden = !Shops.connector;
      own.querySelector("code").textContent = `${Shops.connector}/mcp`;
      document.querySelector("#known-shops").append(...shops.map(row));
      const example = document.querySelector("#add-example");
      example.hidden = !Shops.example;
      if (Shops.example) example.textContent = `No shop of your own? Try this demo shop, which your agent doesn't know yet: ${Shops.example}`;
    });
  }

  /** After the reload that "Add and check" caused: read and check that shop straight away. */
  static async checkJustAdded() {
    await AssistantMount.shopsListed;
    let origin = null;
    try {
      origin = sessionStorage.getItem(CHECK_KEY);
      sessionStorage.removeItem(CHECK_KEY);
    } catch { /* nothing to check */ }
    if (origin && readAdded(document.cookie, { allowLoopback: DEV }).includes(origin)) AssistantMount.checkAdded(origin);
  }

  static checkAdded(origin) {
    const row = document.querySelector(`#known-shops [data-origin="${CSS.escape(origin)}"]`);
    row.dataset.state = "checking";
    row.querySelector("p").textContent = "Reading its contract and checking it. If there is a question in the chat, answer it there.";
    row.querySelector("button").disabled = true;
    Shops.check(origin).catch(() => {}); // showChecked() says how it went
  }

  /** Say in plain words whether the agent will use a shop, or what the shop must fix. */
  static showChecked({ origin, bound, error }) {
    const row = document.querySelector(`#known-shops [data-origin="${CSS.escape(origin)}"]`);
    if (!row) return;
    const check = row.querySelector("button");
    if (check) check.disabled = false;
    const say = (state, text) => {
      row.dataset.state = state;
      row.querySelector("p").textContent = text;
    };
    if (bound) {
      row.querySelector("strong").textContent = bound.entry.name;
      return say("ready", `✓ Passed the checks. Your agent includes it when it compares shops.${
        bound.endpoints.order === "direct" ? ""
          : bound.endpoints.order === "unreachable" ? ` It can't take orders from here yet: the shop must list ${location.origin} in its contract, under capabilities.order.callers, and allow it on its order address.`
            : " It doesn't take orders from agents."}`);
    }
    if (error.step === "consent") return say("", "Not checked yet on this visit.");
    row.querySelector("a").removeAttribute("href"); // no easy way into a shop that was refused
    say("refused", `✗ Not used. ${error.step === "contract"
      ? `Nothing readable at ${origin}/.well-known/openskill-shop.json. The shop must be online, publish its contract there, and send it with the header Access-Control-Allow-Origin: *`
      : (error.reasons || [error.message]).join(" ")}`);
  }

  static gathered = { message: null, offers: new Map() };

  /**
   * Models may ask each shop for a quote instead of comparing in one call. Two or more
   * quotes for the same amounts, for one message, are a comparison too, so show it.
   */
  static gatherQuotes(offer, pincode) {
    const message = AssistantMount.currentMessage();
    const amounts = (o) => o.lines.map((l) => `${l.quantity} ${l.unit}`).sort().join();
    const { gathered } = AssistantMount;
    if (gathered.message !== message || [...gathered.offers.values()].some((o) => amounts(o) !== amounts(offer))) {
      AssistantMount.gathered = { message, offers: new Map() };
    }
    const { offers } = AssistantMount.gathered;
    offers.set(offer.origin, offer);
    if (offers.size < 2) return;
    AssistantMount.showComparison({
      asked: offer.lines.map((l) => ({ quantity: l.quantity, unit: l.unit, id: l.name })),
      pincode,
      offers: [...offers.values()].sort((a, b) => a.total - b.total),
      others: Shops.directory.filter((s) => Shops.refused.has(s.origin)).map((s) => ({ shop: s.name, origin: s.origin })),
    });
  }

  /** On a phone the price table is below the chat, out of sight, so the chat gets a way to it. */
  static pointToPrices(text) {
    const bar = document.querySelector(".ns-inputbar");
    if (!bar || document.querySelector("#see-prices")) return;
    const link = document.createElement("a");
    link.id = "see-prices";
    link.href = "#compare";
    link.textContent = text;
    bar.before(link);
  }

  /** The last price comparison, from the shops' own quotes. The model can't write here. */
  static showComparison({ asked = [], pincode, offers, others, advice = false, left_out = 0 }) {
    const add = (parent, tag, text) => {
      const element = document.createElement(tag);
      element.textContent = text;
      parent.append(element);
      return element;
    };
    document.querySelector("#compare").hidden = false;
    AssistantMount.pointToPrices("See the shops' own prices ↓");
    document.querySelector("#compare-heading").textContent = advice ? "Suggested basket" : "Price comparison";
    // The assistant may ask with one shop's item code, such as apple-shimla. People read a name.
    const named = ({ id }, k) => (id.includes("-") && offers[0]?.lines.length === asked.length && offers[0].lines[k].name) || id;
    document.querySelector("#compare-for").textContent = advice ? `Fruit and amounts from ${offers[0].shop}'s own adviser. Prices from the shop's quote.` : `${asked.map((i, k) => `${i.quantity} ${i.unit} ${named(i, k)}`).join(", ")}${pincode ? `, delivered to ${pincode}` : ""}`;
    const body = document.querySelector("#compare-offers");
    body.replaceChildren();
    for (const offer of offers) {
      const row = document.createElement("tr");
      const shop = add(row, "th", offer.shop);
      shop.scope = "row";
      for (const l of offer.lines) add(shop, "small", `${l.name}: ${l.quantity} ${l.unit} × ₹${l.unit_price} = ₹${l.line_total}`);
      if (offer.cannot_be_ordered) add(shop, "small", offer.cannot_be_ordered.replace("the visitor's", "your")).className = "compare-blocked";
      if (offer.agent_offer) add(shop, "small", offerText(offer)).className = "compare-tip";
      if (offer.more_for_less) add(shop, "small", tipText(offer)).className = "compare-tip";
      const delivery = add(row, "td", offer.delivery_fee ? `₹${offer.delivery_fee}` : "Free");
      if (offer.earliest_delivery) add(delivery, "small", offer.earliest_delivery.replace(/(.+) after ordering/, "after $1"));
      const total = add(row, "td", `₹${offer.total}`);
      if (offer.estimate) add(total, "small", "estimate");
      if (offers.length > 1 && offer.total === offers[0].total) {
        row.className = "compare-best";
        add(total, "small", "lowest");
      }
      body.append(row);
    }
    document.querySelector("#compare table").hidden = !offers.length;
    // The same basket on the page without AI, for when the AI is out of reach or not wanted. That
    // page knows this site's own shops only, so the names come from one of them.
    const listed = offers.find((o) => !Shops.directory.find((s) => s.origin === o.origin)?.added);
    document.querySelector("#compare-finish").hidden = !listed;
    if (listed) document.querySelector("#compare-finish a").href = `buy.html#${writeBasket(listed.lines, pincode)}`;
    const rest = document.querySelector("#compare-others");
    rest.replaceChildren();
    for (const o of others) {
      // One that passed the checks and then showed a higher bill is news, so its reason is here.
      if (Shops.caught.has(o.origin)) showAmounts(add(rest, "li", ""), `✗ ${Shops.refused.get(o.origin)}${Shops.caught.get(o.origin)}`).className = "compare-refused";
      else add(rest, "li", `${o.shop}: ${o.cannot_supply ? forPeople(o.cannot_supply) : "not used. The reasons are under “What your agent checked”."}`);
    }
    if (left_out) add(rest, "li", `${left_out} more ${left_out === 1 ? "shop was" : "shops were"} not asked. Your agent asks only a few shops at once, starting with those you added.`);
  }

  /** The visitor's orders are there before the assistant is, also those from another tab. */
  static setUpOrders() {
    ShopActions.onReceipt = AssistantMount.showReceipts;
    window.addEventListener("storage", AssistantMount.showReceipts);
    document.querySelector("#orders-clear").addEventListener("click", () => {
      ShopActions.orders.clear();
      AssistantMount.showReceipts();
    });
    AssistantMount.showReceipts();
  }

  /** List the orders shops really confirmed. The model can't write here. */
  static showReceipts() {
    const list = document.querySelector("#orders-list");
    const items = (o) => `${o.lines.map((l) => `${l.name} × ${l.quantity} ${l.unit}`).join(", ")}. Total ₹${o.total}.`;
    const row = (text, className = "") => {
      const li = document.createElement("li");
      li.textContent = text;
      li.className = className;
      return li;
    };
    list.replaceChildren(...ShopActions.orders.read().map((o) => (o.order_id
      ? row(`${o.order_id} at ${o.shop}: ${items(o)}`)
      : row(`May or may not have been placed at ${o.shop}: ${items(o)} The shop stopped answering. Check with the shop before ordering again, and give it this reference: ${o.request_id}`, "order-warning"))));
    document.querySelector("#orders-none").hidden = list.children.length > 0;
    document.querySelector("#orders-clear").hidden = !list.children.length;
  }

  /** Show each shop's lifecycle steps as they happen. */
  static watchLifecycle() {
    const panel = document.querySelector("#lifecycle-shops");
    events.addEventListener("step", ({ detail }) => {
      document.querySelector("#lifecycle-none").hidden = true;
      let shop = panel.querySelector(`[data-origin="${CSS.escape(detail.origin)}"]`);
      if (!shop) {
        shop = document.createElement("li");
        shop.dataset.origin = detail.origin;
        const name = document.createElement("strong");
        name.textContent = detail.origin;
        const steps = document.createElement("ol");
        shop.append(name, steps);
        panel.append(shop);
      }
      if (detail.step === "found") {
        shop.querySelector("strong").textContent = `${detail.detail.split(",")[0]} (${detail.origin})`;
        for (const old of shop.querySelectorAll('[data-step="bill"], [data-step="agent"]')) old.remove(); // from before the shop was checked again
      }
      let step = shop.querySelector(`[data-step="${detail.step}"]`);
      if (!step) {
        step = document.createElement("li");
        step.dataset.step = detail.step;
        shop.querySelector("ol").append(step);
      }
      step.dataset.state = detail.state;
      const mark = { done: "✓", failed: "✗", missed: "✗", running: "…", skipped: "–" }[detail.state] || "";
      step.textContent = `${mark} ${STEPS[detail.step] || detail.step}${detail.detail ? `: ${detail.detail}` : ""}`;
      if (detail.rules) step.append(AssistantMount.ruleList(detail.rules));
      document.querySelector("#lifecycle-short").textContent = AssistantMount.checkedSoFar(panel);
    });
  }

  /** The results in a few words, seen with the section closed: "(2 ready, 1 refused)". */
  static checkedSoFar(panel) {
    const count = { ready: 0, refused: 0, "did not answer": 0, "not allowed by you": 0, checking: 0 };
    for (const shop of panel.children) {
      const has = (step, state) => Boolean(shop.querySelector(`[data-step="${step}"][data-state="${state}"]`));
      if (has("consent", "failed")) count["not allowed by you"]++;
      else if (shop.querySelector('[data-state="failed"]')) count.refused++;
      else if (shop.querySelector('[data-state="missed"]')) count["did not answer"]++;
      else if (has("bound", "done")) count.ready++;
      else count.checking++;
    }
    return `(${Object.entries(count).filter(([, n]) => n).map(([what, n]) => `${n} ${what}`).join(", ")})`;
  }

  /** One line per trust rule, with the reasons for any the shop didn't pass. */
  static ruleList(rules) {
    const list = document.createElement("ul");
    for (const { id, title, verdict, reasons } of rules) {
      const line = document.createElement("li");
      line.dataset.rule = id;
      line.dataset.verdict = verdict;
      line.textContent = `${{ ALLOW: "✓", REVIEW: "!", DENY: "✗" }[verdict]} ${title}${reasons.length ? `: ${reasons.join(" ")}` : ""}`;
      list.append(line);
    }
    return list;
  }

  /** When a reply is complete, mark order numbers no shop gave this page. */
  static watchReplies() {
    const bar = document.querySelector(".ns-inputbar");
    const input = bar.querySelector("input");
    // The runtime writes its own words here at the start and end of each turn.
    const hint = () => { input.placeholder = bar.dataset.turnActive === "true" ? "Add to your request" : "Which fruit, and how much?"; };
    hint();
    document.querySelector(".ns-agents h3").textContent = "Working for you:";
    let active = false;
    new MutationObserver(() => {
      hint();
      const started = !active && bar.dataset.turnActive === "true";
      active = bar.dataset.turnActive === "true";
      if (started) document.querySelector("#ai-used-up")?.remove();
      if (active) return;
      const last = AssistantMount.currentMessage();
      if (last !== document.body && !last.nextElementSibling) {
        AssistantMount.warn(last, 'The assistant stopped without an answer. Anything it ordered is listed under "Your orders". You can ask again.');
      }
      const known = ShopActions.orders.read().map((o) => o.order_id);
      for (const reply of document.querySelectorAll("#ns-msgs .ns-msg.bot:not([data-checked])")) {
        reply.dataset.checked = "true";
        AssistantMount.breakLines(reply);
        if (document.querySelector("#ai-used-up")) AssistantMount.correctAdvice(reply);
        const unknown = unverifiedOrderIds(reply.textContent, known);
        if (unknown.length) AssistantMount.warn(reply, `Not confirmed by any shop: ${unknown.join(", ")}. This page has no such order. See "Your orders".`);
      }
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /** AI models write <br> in table cells, and the chat shows it as text. Make it the line break it was meant to be. */
  static breakLines(reply) {
    const texts = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
    const found = [];
    while (texts.nextNode()) if (/<br\s*\/?>/i.test(texts.currentNode.data)) found.push(texts.currentNode);
    for (const node of found) node.replaceWith(...node.data.split(/<br\s*\/?>/i).flatMap((part, i) => (i ? [document.createElement("br"), part] : [part])));
  }

  /** Say that the page is waiting for the AI provider, with a countdown; 0 takes it away. */
  static showWait(ms) {
    clearInterval(AssistantMount.waitTimer);
    document.querySelector("#ai-wait")?.remove();
    const bar = document.querySelector(".ns-inputbar");
    if (!ms || !bar) return;
    const note = document.createElement("div");
    note.id = "ai-wait";
    note.setAttribute("role", "status");
    const left = document.createElement("span");
    left.setAttribute("aria-hidden", "true"); // read once, not every second
    bar.before(note);
    note.append("Your AI provider asks for a short wait: its limit per minute is used up, or it is busy. The assistant will carry on by itself, so there is no need to send it again. ", left);
    const until = Date.now() + ms;
    const tick = () => { left.textContent = `${Math.max(1, Math.ceil((until - Date.now()) / 1000))} s left`; };
    tick();
    AssistantMount.waitTimer = setInterval(tick, 1000);
  }

  /** The AI provider's allowance is used up for longer than a minute: say so, with a way on that needs no AI. */
  static showUsedUp() {
    const bar = document.querySelector(".ns-inputbar");
    if (!bar || document.querySelector("#ai-used-up")) return;
    const note = document.createElement("div");
    note.id = "ai-used-up";
    note.setAttribute("role", "status");
    const link = document.createElement("a");
    link.href = "buy.html";
    link.textContent = "Shop without AI";
    bar.before(note);
    note.append("Your AI provider says that your allowance is used up, so waiting a minute won't help. ", link, " compares the same shops and needs no key.");
  }

  /** The runtime tells every visitor at a limit to wait a minute, which is wrong once the allowance is used up. */
  static correctAdvice(reply) {
    const texts = document.createTreeWalker(reply, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) texts.currentNode.data = texts.currentNode.data.replace("Wait a minute and try again, or choose another provider", "Choose another provider");
  }

  static warn(after, text) {
    const note = document.createElement("div");
    note.className = "order-warning";
    note.setAttribute("role", "alert");
    note.textContent = text;
    after.after(note);
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

AssistantMount.start();

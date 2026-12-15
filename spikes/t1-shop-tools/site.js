// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// Phase 1 T1 spike: based on the agentify-website template site.js. The confirmation
// dialog names the SHOP's origin, not this page's, because shop_order runs here but
// sends the order to another site.
import { SHOP } from "./shop-config.js";
import { ShopActions } from "./site-actions.js";
import { unitNotAgreed, unverifiedOrderIds } from "./order-rules.js";

/**
 * Boots the browser runtime in the page's assistant section.
 *
 * It points the runtime at this folder, so the manifest, network and actions load from
 * the same place as the page. Before each irreversible action, it shows its own
 * confirmation dialog, written for the visitor.
 */
export class AssistantMount {
  /**
   * The first chat message once the visitor has a key: what the assistant can do here.
   */
  static GREETING = `I am your personal shopping agent (spike). I can read ${SHOP.label}'s catalogue and place a demo order there after you confirm.`;

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {
    "shop_order": {
      title: "Send this order to another website?",
      sentence: `Your agent will send this demo order to ${SHOP.label} at ${SHOP.origin}. Only the items and name below are sent: no AI key, no cookies. Nothing is paid or delivered.`,
      confirm: "Send the order to the shop",
      decline: "Don't order",
    },
  };

  /**
   * Boot the runtime and report the result in the status line.
   *
   * :return: The runtime engine, or null when boot failed.
   */
  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      // Load the runtime here, so a missing or broken runtime is reported too.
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
      const needsKey = AssistantMount.needsKey(booted.engine);
      AssistantMount.watchReplies();
      ShopActions.onReceipt = AssistantMount.showReceipts;
      status.textContent = needsKey
        ? "Assistant needs your AI provider key. Add it in AI model settings below."
        : "Assistant connected to this page.";
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      // The page must keep working without the assistant.
      status.textContent = "The assistant could not load. You can still use the page directly.";
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  /**
   * Tell whether the chat needs the visitor's key before it can answer. This is the same
   * test as the runtime's "API key required" badge in runtime/ui.js.
   *
   * :param engine: The runtime's engine.
   * :return: True when the site uses a real model, does not pay for it, and has no key.
   */
  static needsKey(engine) {
    return !engine.mockLLM
      && !engine.publisherFundedLLM
      && (!engine.byokKey || engine.byokKey === "demo");
  }

  /**
   * Replace the runtime's general first chat message with GREETING. "New chat" keeps the
   * first message, so the greeting stays for the whole visit.
   */
  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  /**
   * Ask the visitor to confirm actions before they run. One of this page's actions listed
   * in DIALOGS gets this page's dialog. Anything else, such as a partner site's action,
   * gets the runtime's own dialog.
   *
   * :param items: The actions waiting for confirmation, each with action, origin, effect
   *   and arguments.
   * :return: True when the visitor confirms.
   * :raises Error: The site's reason, when its own check refuses the action, or when a
   *   chat form bundles one of this page's DIALOGS actions with other actions.
   */
  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    // This page's dialog shows one action with its details and runs the site's own check.
    // A chat form that bundles such an action with others would skip both, so nothing
    // runs.
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(`Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`);
        }
      }
    }
    // A partner's action can have the same name as one of this page's. It gets the
    // runtime's dialog, which names the partner's origin, and this page's check never runs.
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      // One order dialog per visitor message. A model that loops, repeats an order or
      // asks again after "Don't order" can't nag the visitor or order twice.
      const message = AssistantMount.currentMessage();
      if (AssistantMount.askedFor === message) {
        throw new Error("Nothing was sent. The visitor was already asked about an order for this message. Do not call this tool again now; tell the visitor what happened and wait for their next message.");
      }
      // Priced by this page from a fresh catalogue, never from the model's words.
      const proposal = await ShopActions.prepare(items[0].arguments);
      if (proposal.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(proposal.refusal);
      }
      const unitProblem = unitNotAgreed(proposal.lines, AssistantMount.agreedText(message));
      if (unitProblem) {
        throw new Error(`Nothing was ordered. ${unitProblem}`);
      }
      // Checked again: two orders in one reply are priced at the same time.
      if (AssistantMount.askedFor === message) {
        throw new Error("Nothing was sent. The visitor is already being asked about an order for this message.");
      }
      AssistantMount.askedFor = message;
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, AssistantMount.dialogContent(items[0], proposal)));
      if (confirmed) {
        ShopActions.approve(items[0].arguments, proposal);
      }
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /** The message in which the visitor was last asked about an order. */
  static askedFor = null;

  /** The visitor's newest chat message, as the page element that shows it. */
  static currentMessage() {
    const sent = document.querySelectorAll("#ns-msgs .ns-msg.user");
    return sent[sent.length - 1] || document.body;
  }

  /** What the visitor wrote in this chat, and the replies they had seen before `message`. */
  static agreedText(message) {
    const shown = [...document.querySelectorAll("#ns-msgs > *")].filter(e => e.dataset.welcome !== "true");
    return shown.slice(0, shown.indexOf(message) + 1).map(e => e.textContent).join("\n");
  }

  /** List the orders the shop really confirmed. The model can't write here. */
  static showReceipts() {
    const list = document.querySelector("#orders-list");
    const items = (o) => `${o.lines.map(l => `${l.name} × ${l.quantity} ${l.unit}`).join(", ")}. Total ₹${o.total}.`;
    const row = (text, className = "") => {
      const li = document.createElement("li");
      li.textContent = text;
      li.className = className;
      return li;
    };
    list.replaceChildren(
      ...ShopActions.receipts.map(r => row(`${r.order_id}: ${items(r)}`)),
      ...ShopActions.unresolved.map(u => row(`May or may not have been placed: ${items(u)} The shop stopped answering. Check with the shop before ordering again, and give it this reference: ${u.request_id}`, "order-warning")),
    );
    document.querySelector("#orders-none").hidden = list.children.length > 0;
  }

  /** When a reply is complete, mark any order number the shop never gave this page. */
  static watchReplies() {
    const bar = document.querySelector(".ns-inputbar");
    new MutationObserver(() => {
      if (bar.dataset.turnActive === "true") {
        return;
      }
      // An assistant that hits its step limit can end with no words at all.
      const last = AssistantMount.currentMessage();
      if (last !== document.body && !last.nextElementSibling) {
        const note = document.createElement("div");
        note.className = "order-warning";
        note.setAttribute("role", "alert");
        note.textContent = 'The assistant stopped without an answer. Anything it ordered is listed under "Orders placed from this page". You can ask again.';
        last.after(note);
      }
      const known = ShopActions.receipts.map(r => r.order_id);
      for (const reply of document.querySelectorAll("#ns-msgs .ns-msg.bot:not([data-checked])")) {
        reply.dataset.checked = "true";
        const unknown = unverifiedOrderIds(reply.textContent, known);
        if (unknown.length) {
          const note = document.createElement("div");
          note.className = "order-warning";
          note.setAttribute("role", "alert");
          note.textContent = `Not confirmed by the shop: ${unknown.join(", ")}. This page has no such order. See "Orders placed from this page".`;
          reply.after(note);
        }
      }
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   allows the call when this returns nothing.
   */
  static async consent(info) {
    // defaultConsent() adds the card at once. The card has no role, and the stylesheet
    // hides the status line while it waits, so name the card and focus its title.
    const answer = AssistantMount.defaultConsent(info);
    AssistantMount.focusConsentCard();
    const decision = await answer;
    // Answering the card removes its buttons, so focus may fall to the page body.
    AssistantMount.keepFocusInChat();
    return decision;
  }

  /**
   * Name the newest consent card after its title, for screen readers. Move focus to that
   * title when focus is in the chat or on the page body, not from the page's own form.
   */
  static focusConsentCard() {
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (!title) {
      return;
    }
    card.setAttribute("role", "group");
    card.setAttribute("aria-label", title.textContent);
    // A visitor typing in the page's own form keeps focus, and their keystrokes.
    const active = document.activeElement;
    if (active && active !== document.body && !active.closest("#agent-app")) {
      return;
    }
    // tabIndex -1 lets the title take focus. Enter cannot activate a title, so a stray
    // Enter answers nothing.
    title.tabIndex = -1;
    title.focus();
  }

  /**
   * Work out what the dialog says for one action: its words from DIALOGS, the readable
   * details and the exact call. This is plain data, so tests can check it.
   *
   * :param item: An action waiting for confirmation, with action, origin, effect and
   *   arguments.
   * :param proposal: The order as this page priced it, from ShopActions.prepare().
   * :return: The title, sentence, button labels, details and exact call text.
   */
  static dialogContent(item, proposal) {
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: AssistantMount.reviewDetails(item.arguments, proposal),
      exact: `Sent to ${SHOP.origin}\n${JSON.stringify({ request_id: proposal.request_id, ...item.arguments, expected_total: proposal.total }, null, 2)}`,
    };
  }

  /**
   * The readable details of one order, all worked out by this page from the shop's data.
   *
   * :param args: The order's arguments.
   * :param proposal: The priced order.
   * :return: Details by label.
   */
  static reviewDetails(args, proposal) {
    return {
      "Shop": SHOP.label,
      "Sent to (origin)": SHOP.origin,
      "Customer name": args.customer_name,
      "Items": proposal.lines.map(l => `${l.name}: ${l.quantity} ${l.unit}${l.unit === "dozen" ? ` (${l.quantity * 12} pieces)` : ""} × ₹${l.unit_price} = ₹${l.line_total}`).join("; "),
      "Delivery": proposal.delivery_fee ? `₹${proposal.delivery_fee}` : "Free",
      "Total": `₹${proposal.total}`,
      "Can it be cancelled?": "No, not from here",
      "Data shared": "items and customer name only",
    };
  }

  /**
   * Open the confirmation dialog: a question, a plain sentence, the readable details,
   * the exact call under "Technical details", and two buttons.
   *
   * :param content: What the dialog says, from dialogContent().
   * :param resolve: Receives true when the visitor confirms, and false otherwise.
   */
  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");
    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    // Start on the heading, which Enter cannot activate, so a stray Enter confirms nothing.
    heading.tabIndex = -1;
    heading.autofocus = true;
    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);
    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);
    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = String(value);
        list.append(term, description);
      }
      dialog.append(list);
    } else {
      // Without readable details, open the exact call, so the visitor still sees it.
      exact.open = true;
    }
    const confirmButton = document.createElement("button");
    confirmButton.textContent = content.confirm;
    // Answer at the click. A page in the background gets the "close" event minutes late,
    // and the order would go out then.
    const answer = (value) => {
      dialog.close(value);
      AssistantMount.finishDialog(dialog, resolve);
    };
    confirmButton.addEventListener("click", () => answer("confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", () => answer("decline"));
    // Escape also closes the dialog, without "confirm".
    dialog.addEventListener("close", AssistantMount.finishDialog.bind(null, dialog, resolve));
    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  /**
   * Remove the closed dialog and report the visitor's choice.
   *
   * :param dialog: The dialog that just closed.
   * :param resolve: Receives true when the visitor pressed the confirm button.
   */
  static finishDialog(dialog, resolve) {
    dialog.remove();
    resolve(dialog.returnValue === "confirm");
  }

  /**
   * Put focus back in the chat input when a dialog or the consent card left it on the
   * page body. A chat form disables its controls when it is sent, so focus can fall to
   * the body, and the next Tab would start at the top of the page.
   */
  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

// Boot only in a browser. Node tests import this file to check the dialog's words.
if (typeof window !== "undefined") {
  await AssistantMount.start();
}

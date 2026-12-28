// Mounts the assistant inside the existing page. Load it with:
//   <script type="module" src="site.js"></script>
// The page needs the mount markup from assistant-section.html.
// reviewDetails() below uses the page object, imported by the URL index.html loads it from.
import { App } from "./js/page.js";
import { SiteStore } from "./js/site-store.js";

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
  static GREETING = "I can answer questions about our rooms, prices, peak dates and vaccine policy, check availability, quote a stay, fill in your booking and hold it. With your OK, I can also ask Riverside Animal Clinic to check your dog's vaccines or book a booster, and Suds & Snips to book a bath at the lodge on your check-out morning.";

  /**
   * The confirmation dialog's words for each irreversible action. Name each button after
   * what it does, so that "Cancel" never has two meanings. With no irreversible action,
   * leave this empty.
   */
  static DIALOGS = {
    "hold_booking": {
      title: "Hold this stay?",
      sentence: "We will keep these rooms for 24 hours with the deposit due. The hold cannot be cancelled through the chat.",
      confirm: "Hold the stay",
      decline: "Don't hold",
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
      AssistantMount.hideInternalLines(booted.engine);
      AssistantMount.guardPartners(booted.engine);
      AssistantMount.guardClaims(booted.engine);
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      const needsKey = AssistantMount.needsKey(booted.engine);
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
   * The runtime's own label for a turn's choices or form in its chat history, such as
   * "CRUSE presentation turn: s8485". A model can copy it into an answer, from that
   * history or from a partner's answer. It is never for the visitor. Only the label and
   * a span id such as "s8485" (the runtime's trace ids) match, so a date, time or slotId
   * written after it stays.
   */
  static INTERNAL_LABEL = /CRUSE presentation turn:(?:[^\S\r\n]*s\d+\b)?[^\S\r\n]*/gi;

  /**
   * Remove the runtime's internal labels from an answer, with the lines they leave empty.
   *
   * :param text: An answer from the assistant.
   * :return: The answer the visitor sees.
   */
  static visibleAnswer(text) {
    if (!text.toLowerCase().includes("cruse presentation turn:")) {
      return text;
    }
    return text
      .split("\n")
      .map((line) => {
        const cleaned = line.replace(AssistantMount.INTERNAL_LABEL, "");
        // A line that held only the label goes, rather than leaving a blank line.
        return cleaned === line ? line : cleaned.trim() === "" ? null : cleaned.trimEnd();
      })
      .filter((line) => line !== null)
      .filter((line, index, lines) => line.trim() !== "" || index === 0 || lines[index - 1].trim() !== "")
      .join("\n")
      .trim();
  }

  /**
   * Make each finished turn's answer show without the runtime's internal labels. The chat
   * shows the answer runTurn() returns, so this wraps runTurn(); it also cleans the
   * answer's copy in the chat history, before the runtime's own label, so the model does
   * not see itself writing one.
   *
   * :param engine: The runtime's engine.
   */
  static hideInternalLines(engine) {
    const runTurn = engine.runTurn.bind(engine);
    engine.runTurn = async (...args) => {
      const result = await runTurn(...args);
      if (typeof result?.text !== "string") {
        return result;
      }
      AssistantMount.showAnswer(engine, result, AssistantMount.visibleAnswer(result.text));
      return result;
    };
  }

  /**
   * Show a changed answer: in the result the chat shows, and in the answer's copy in the
   * chat history, before the runtime's own label, so the model reads what was shown.
   *
   * :param engine: The runtime's engine.
   * :param result: The turn's result.
   * :param shown: The answer to show.
   */
  static showAnswer(engine, result, shown) {
    if (shown === result.text) {
      return;
    }
    const last = engine.history.at(-1);
    if (last?.role === "assistant" && last.content.startsWith(result.text)) {
      last.content = shown + last.content.slice(result.text.length);
    }
    result.text = shown;
  }

  // ---- What reaches partners, and what the visitor is told is done ------------------

  /**
   * A reference from a partner or the lodge: a clinic check (RAC-CHK-), a clinic booster
   * (RAC-), a hold (HPL-) or a groom (SNS-).
   */
  static REFERENCE = /\b(?:RAC-CHK|RAC|HPL|SNS)-[A-Z0-9]{6}\b/g;

  /**
   * A pet ID from a clinic card, such as MAX-4821.
   */
  static PET_ID = /\b[A-Za-z]{2,}-\d{4}\b/g;

  /**
   * The things an answer may say are done, each with the words that say so, the
   * reference that must back it, and what the visitor sees instead when none does.
   */
  static CLAIMS = [
    {
      subject: /\b(?:bath|groom|grooming|nail trim)\b/i,
      done: /\b(?:booked|scheduled|reserved|confirmed|all set)\b/i,
      reference: /^SNS-/,
      instead: "The bath is not booked yet: Suds & Snips has not given a reference (SNS-) for it.",
    },
    {
      subject: /\bbooster\b/i,
      done: /\b(?:booked|scheduled|reserved|confirmed|all set)\b/i,
      reference: /^RAC-(?!CHK-)/,
      instead: "The booster is not booked yet: Riverside Animal Clinic has not given a reference (RAC-) for it.",
    },
    {
      subject: /\b(?:stay|booking)\b/i,
      done: /\b(?:held|on hold|confirmed)\b/i,
      reference: /^HPL-/,
      instead: "The stay is not held yet: the lodge has not given a reference (HPL-) for it.",
    },
    {
      subject: /\b(?:vaccines?|vaccinations?|rabies|dhpp|bordetella)\b/i,
      done: /\b(?:valid|checked|confirmed|up to date|current)\b/i,
      reference: /^RAC-CHK-/,
      instead: "The vaccines are not confirmed yet: Riverside Animal Clinic has not given a check reference (RAC-CHK-).",
    },
  ];

  /**
   * Words that make a sentence an offer, a question, a condition or a denial rather than
   * a claim that something is done.
   */
  static NOT_A_CLAIM = /\b(?:not|no|never|yet|once|if|until|whether|can|could|will|would|shall|should|need|needs|must|may|might|let me|want|wish|ask)\b|n't\b|\?/i;

  /**
   * Guard each partner call made from this page's chat. A request leaves without the
   * names of the dogs and owner in the draft or a held stay, pet IDs and references,
   * whatever the model wrote: the partner's own window asks the owner. Each reference a
   * partner returns is kept, as the backing for an answer that says something is done.
   * The runtime resolves each partner with engine.resolveRemote(), so this wraps it.
   *
   * :param engine: The runtime's engine.
   */
  static guardPartners(engine) {
    engine.partnerReferences = engine.partnerReferences ?? new Set();
    const resolveRemote = engine.resolveRemote.bind(engine);
    engine.resolveRemote = async (...args) => {
      const session = await resolveRemote(...args);
      // A new object over the runtime's cached session, which stays as it is.
      const guarded = Object.create(session);
      guarded.invoke = async (request, ...rest) => {
        const text = request?.user_message?.text;
        const sent = typeof text === "string"
          ? { ...request, user_message: { ...request.user_message, text: AssistantMount.withoutPrivateWords(text, AssistantMount.privateNames()) } }
          : request;
        const answer = await session.invoke(sent, ...rest);
        for (const reference of JSON.stringify(answer?.result ?? "").match(AssistantMount.REFERENCE) ?? []) {
          engine.partnerReferences.add(reference);
        }
        return answer;
      };
      return guarded;
    };
  }

  /**
   * The dog and owner names this page knows: from the draft and the held stays.
   *
   * :return: {dogs: [names], owners: [names]}.
   */
  static privateNames() {
    const store = App.page?.store;
    if (!store) {
      return { dogs: [], owners: [] };
    }
    const stays = [store.currentDraft(), ...store.heldBookings()].filter(Boolean);
    return {
      dogs: stays.flatMap((stay) => (stay.dogs ?? []).map((dog) => dog.name)),
      owners: stays.map((stay) => stay.ownerName ?? ""),
    };
  }

  /**
   * Take names, pet IDs and references out of a partner request. A dog's name becomes
   * "the dog", an owner's "the owner"; names match whole words with their case, so
   * "Max" goes and "max" stays.
   *
   * :param text: The request.
   * :param names: {dogs, owners} from privateNames().
   * :return: The request to send.
   */
  static withoutPrivateWords(text, names) {
    const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const swap = (value, word, by) => value.replace(new RegExp(`\\b${escape(word)}(?:'s|’s)?(?![\\w-])`, "g"),
      (found) => (/'s$|’s$/.test(found) ? `${by}'s` : by));
    let sent = text.replace(AssistantMount.REFERENCE, "").replace(AssistantMount.PET_ID, "");
    const owners = names.owners.map((name) => name.trim()).filter(Boolean);
    for (const owner of [...owners, ...owners.flatMap((name) => name.split(/\s+/))].filter((word) => word.length >= 3)) {
      sent = swap(sent, owner, "the owner");
    }
    for (const dog of names.dogs.map((name) => name.trim()).filter(Boolean)) {
      sent = swap(sent, dog, "the dog");
    }
    return sent.replace(/[^\S\n]{2,}/g, " ").replace(/\s+([.,;:])/g, "$1").trim();
  }

  /**
   * Make each finished turn's answer say a check, booster, hold or bath is done only
   * when a reference backs it: one a partner returned in this chat, or a stay held in
   * this page. Vaccines also count as valid when the page's own policy passes for the
   * draft, as with dates from the certificate. A sentence that says one is done with no
   * backing is replaced by a line saying it is not done yet.
   *
   * :param engine: The runtime's engine, already passed to guardPartners().
   */
  static guardClaims(engine) {
    const runTurn = engine.runTurn.bind(engine);
    engine.runTurn = async (...args) => {
      const result = await runTurn(...args);
      if (typeof result?.text !== "string") {
        return result;
      }
      AssistantMount.showAnswer(engine, result, AssistantMount.withoutUnbackedClaims(result.text, AssistantMount.backing(engine)));
      return result;
    };
  }

  /**
   * What backs a claim now: the references partners returned and the page's holds, and
   * whether the page's vaccine policy passes for the draft.
   *
   * :param engine: The runtime's engine.
   * :return: {references: Set, vaccinesPass: boolean}.
   */
  static backing(engine) {
    const references = new Set(engine.partnerReferences ?? []);
    const store = App.page?.store;
    const held = store ? store.heldBookings() : [];
    for (const receipt of held) {
      references.add(receipt.reference);
    }
    const draft = store ? store.currentDraft() : null;
    const today = App.today().date;
    const draftPasses = Boolean(draft?.checkOut && draft.dogs.length > 0 && draft.dogs.every((dog) => SiteStore.checkVaccinePolicy({
      today: today, checkIn: draft.checkIn, checkOut: draft.checkOut, vaccines: dog.vaccines, pendingBoosters: dog.pendingBoosters,
    }).ok));
    // A held stay passed the page's vaccine policy when it was held.
    return { references: references, vaccinesPass: draftPasses || held.length > 0 };
  }

  /**
   * Replace each sentence that says something is done without a backing reference.
   *
   * :param text: The answer.
   * :param backing: {references, vaccinesPass} from backing().
   * :return: The answer to show.
   */
  static withoutUnbackedClaims(text, backing) {
    const said = new Set();
    const backed = (claim) => [...backing.references].some((reference) => claim.reference.test(reference)) ||
      (claim.reference.test("RAC-CHK-") && backing.vaccinesPass);
    const checked = (sentence) => {
      if (AssistantMount.NOT_A_CLAIM.test(sentence)) {
        return sentence;
      }
      const claim = AssistantMount.CLAIMS.find((entry) => entry.subject.test(sentence) && entry.done.test(sentence) && !backed(entry));
      if (!claim) {
        return sentence;
      }
      const first = !said.has(claim.instead);
      said.add(claim.instead);
      return first ? claim.instead : "";
    };
    return text
      .split("\n")
      .map((line) => line.split(/((?<=[.!?])\s+)/).map((part, index) => (index % 2 === 1 ? part : checked(part))).join(""))
      .join("\n")
      .replace(/[^\S\n]{2,}/g, " ")
      .trim();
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
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        // A dialog would offer a button that cannot work. The runtime runs nothing
        // and gives the agent this reason as an "Error from tool" message.
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  /**
   * Ask the visitor, with the runtime's consent card, whether to contact a partner site.
   * Focus the card while it waits, then put focus back in the chat.
   *
   * :param info: What the card shows, such as the partner's label and host and the request.
   * :return: The card's answer, unchanged: "allow", "always" or "decline". The runtime
   *   declines the call when this returns anything else.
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
   * :return: The title, sentence, button labels, details, exact call text and the
   *   site's refusal, if any.
   */
  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      // The dialog then opens the exact call, and the visitor decides.
      console.error("Could not add details to the confirmation dialog", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      details: details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  /**
   * Give the readable details of one irreversible action, such as items, total, name,
   * email and what undoing it would cost, from the page's own read-only operations, so
   * no rule is copied here. When the operation's own check refuses the call, return
   * {refusal: reason}, and review() opens no dialog.
   *
   * :param action: The action name.
   * :param args: The action's arguments.
   * :return: Details by label, {refusal: reason}, or {} when the action has none.
   */
  static reviewDetails(action, args) {
    if (action === "hold_booking") {
      // The same read-only check hold() runs first (SiteStore.checkHold).
      const check = App.page.checkHold(args);
      if (!check.ok) {
        return {refusal: check.reason};
      }
      const quote = check.quote;
      const draft = App.page.store.currentDraft();
      const dogs = quote.dogs.map((dog) => {
        const extras = [dog.suite ? "suite" : null, ...dog.addOns.map((addOn) => addOn.name.toLowerCase())].filter(Boolean);
        return `${dog.name}, ${dog.size} room${extras.length ? ` with ${extras.join(", ")}` : ""}: ${dog.total}`;
      });
      const details = {
        "Name": draft.ownerName,
        "Dates": `${quote.checkIn.label} to ${quote.checkOut.label} (${quote.nightCount} night${quote.nightCount === 1 ? "" : "s"})`,
        "Dogs": dogs.join("; "),
        "Total": quote.total,
        "Deposit due now": quote.deposit,
      };
      if (check.pendingBoosters.length > 0) {
        details["Pending boosters"] = check.pendingBoosters.map((booster) =>
          `${booster.dog}: ${booster.name} on ${booster.appointmentDate.label} (${booster.reference})`).join("; ");
      }
      details["Hold"] = `Rooms kept for ${SiteStore.HOLD_HOURS} hours; it cannot be cancelled through the chat.`;
      return details;
    }
    return {};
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
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));
    const declineButton = document.createElement("button");
    declineButton.className = "assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));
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

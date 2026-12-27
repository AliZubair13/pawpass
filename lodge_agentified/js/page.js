// Hudson Paws Lodge's page: prices, the availability strip, the booking form, the live
// quote, the review and the held-stay receipt. Every rule comes from SiteStore. The
// page's own form and buttons call the same methods on App.page that the assistant
// calls (site-actions.js), so both follow one set of rules. infoOnly, availabilityOnly,
// quoteOnly and checkHold only read: they never change the page.

import { SiteStore } from "./site-store.js";

/**
 * Runs the Hudson Paws Lodge page and keeps its state in page memory.
 *
 * One instance, App.page, exists per page. Its operations (setDates, setOwner, setDogs,
 * quote, review, hold) check their whole input first, refuse by returning
 * {ok: false, reason, field} and change nothing then. On success they re-render and
 * return {ok: true, ...state()}. Focus moves and form resets stay in the page's own
 * handlers, so the assistant never moves focus or erases what the visitor typed.
 */
export class App {
  /**
   * The page object that the page and, later, the assistant share. Set once below.
   */
  static page = null;

  /**
   * A fixed clock for tests, as a local date-time string such as "2026-12-20T14:30:00",
   * or null for the real clock.
   */
  static fixedNow = null;

  /**
   * Nights shown in the availability strip, starting tomorrow.
   */
  static CALENDAR_DAYS = 30;

  /**
   * Find the page's elements and start with no draft, quote, review or receipt.
   */
  constructor() {
    this.store = new SiteStore({ seed: Date.now() % 2147483647 });
    // The quote of the current draft version, or null when the draft changed since.
    this.latestQuote = null;
    // The passed check of the current draft version, or null.
    this.latestReview = null;
    this.latestReceipt = null;
    this.form = document.querySelector("#booking-form");
    this.checkIn = document.querySelector("#check-in");
    this.checkOut = document.querySelector("#check-out");
    this.ownerName = document.querySelector("#owner-name");
    this.dogsBox = document.querySelector("#dogs");
    this.addDogButton = document.querySelector("#add-dog");
    this.quoteHint = document.querySelector("#quote-hint");
    this.quoteBody = document.querySelector("#quote-body");
    this.reviewPanel = document.querySelector("#review");
    this.holdButton = document.querySelector("#hold-button");
    this.receiptPanel = document.querySelector("#receipt");
    this.formStatus = document.querySelector("#form-status");
  }

  // ---- Helpers ------------------------------------------------------------------

  /**
   * Return the current time, or the fixed test clock when one is set.
   *
   * :return: The current date and time.
   */
  static now() {
    return App.fixedNow === null ? new Date() : new Date(App.fixedNow);
  }

  /**
   * Describe today in the visitor's time zone, worked out on every call since the page
   * may stay open past midnight.
   *
   * :return: {date: "YYYY-MM-DD", label: "Sun, Dec 20, 2026", time: "HH:MM"}.
   */
  static today() {
    const now = App.now();
    const pad = (value) => String(value).padStart(2, "0");
    const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    return {
      date: date,
      label: SiteStore.dateLabel(date),
      time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    };
  }

  /**
   * Create an element with optional text and class. textContent keeps visitor input as data.
   *
   * :param tag: The tag name.
   * :param text: The text, or undefined for none.
   * :param className: The class, or undefined for none.
   * :return: The new element.
   */
  static element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) {
      node.textContent = text;
    }
    if (className) {
      node.className = className;
    }
    return node;
  }

  /**
   * Add a term and its value to a description list.
   *
   * :param list: The dl element.
   * :param term: The term.
   * :param value: The value, as text or an element.
   */
  static addDetail(list, term, value) {
    const row = App.element("div", undefined, "detail");
    const dd = App.element("dd");
    dd.append(value);
    row.append(App.element("dt", term), dd);
    list.append(row);
  }

  /**
   * Treat an empty form value as "not given".
   *
   * :param value: A value, possibly "" or undefined.
   * :return: The value, or null when it is empty.
   */
  static orNull(value) {
    return value === undefined || value === null || value === "" ? null : value;
  }

  /**
   * Find the id of the page element a refusal's field is about.
   *
   * :param field: A field name such as "checkIn" or "dogs[1].vaccines.rabies".
   * :return: The element id, or null when no form field matches.
   */
  static elementIdFor(field) {
    const simple = { checkIn: "check-in", checkOut: "check-out", ownerName: "owner-name", dogs: "dogs" };
    if (Object.hasOwn(simple, field ?? "")) {
      return simple[field];
    }
    const booster = /^dogs\[(\d+)\]\.pendingBoosters\.(\w+)\.(reference|appointmentDate)$/.exec(field ?? "");
    if (booster) {
      const [, index, vaccine, part] = booster;
      return `dog-${index}-booster-${vaccine}-${part === "reference" ? "reference" : "date"}`;
    }
    const match = /^dogs\[(\d+)\](?:\.(name|weightLb|suite|addOns|vaccines)(?:\.(\w+))?)?$/.exec(field ?? "");
    if (!match) {
      return null;
    }
    const [, index, part, vaccine] = match;
    if (part === undefined) {
      return `dog-${index}-name`;
    }
    if (part === "vaccines") {
      return vaccine ? `dog-${index}-vaccine-${vaccine}` : `dog-${index}-vaccine-${SiteStore.VACCINES[0].id}`;
    }
    return `dog-${index}-${part === "addOns" ? "addons" : part}`;
  }

  /**
   * Add a label next to each date in a draft, such as checkInLabel "Thu, Dec 24, 2026".
   *
   * :param draft: The draft, or null.
   * :return: A copy with labels, or null.
   */
  static labelDraft(draft) {
    if (draft === null) {
      return null;
    }
    const label = (date) => (date ? SiteStore.dateLabel(date) : null);
    return {
      ...draft,
      checkInLabel: label(draft.checkIn),
      checkOutLabel: label(draft.checkOut),
      dogs: draft.dogs.map((dog) => ({
        ...dog,
        vaccineLabels: Object.fromEntries(Object.entries(dog.vaccines).map(([id, date]) => [id, label(date)])),
      })),
    };
  }

  // ---- Start --------------------------------------------------------------------

  /**
   * Render everything from SiteStore, add the first dog's fields and connect the form.
   */
  start() {
    this.renderCatalog();
    this.renderPartners();
    this.renderCalendar();
    this.renderDateLimits();
    this.renderDogFields([{}]);
    this.renderQuote();
    this.quoteHint.textContent = "Choose your dates and tell us about your dog to see a price.";
    this.form.addEventListener("input", this.onFormInput.bind(this));
    this.form.addEventListener("submit", this.onReview.bind(this));
    this.addDogButton.addEventListener("click", this.onAddDog.bind(this));
    this.dogsBox.addEventListener("click", this.onDogsClick.bind(this));
    this.holdButton.addEventListener("click", this.onHold.bind(this));
  }

  // ---- State --------------------------------------------------------------------

  /**
   * Read the page's data and state: today, the catalog, 30 nights of availability, the
   * draft with its version, the latest quote, review and receipt.
   *
   * :return: The state as plain JSON, with copies rather than live objects.
   */
  state() {
    const today = App.today();
    return {
      today: today,
      notice: SiteStore.BUSINESS.demoNotice,
      catalog: SiteStore.catalog(),
      bookable: {
        checkIn: {
          earliest: SiteStore.dated(SiteStore.bookableRange(today.date).earliest),
          latest: SiteStore.dated(SiteStore.bookableRange(today.date).latest),
        },
      },
      availability: this.availabilitySummary(today.date),
      version: this.store.version,
      draft: App.labelDraft(this.store.currentDraft()),
      latestQuote: SiteStore.copy(this.latestQuote),
      latestReview: SiteStore.copy(this.latestReview),
      latestReceipt: SiteStore.copy(this.latestReceipt),
    };
  }

  /**
   * Summarize rooms left per size for the next 30 nights.
   *
   * :param today: Today's date.
   * :return: {from, to, nights: [{date, label, peak, left: {small, medium, large}, full}]}.
   */
  availabilitySummary(today) {
    const nights = this.store.calendar({ today: today, days: App.CALENDAR_DAYS }).nights;
    return {
      from: SiteStore.dated(nights[0].date),
      to: SiteStore.dated(nights[nights.length - 1].date),
      nights: nights.map((night) => ({
        date: night.date,
        label: night.label,
        peak: night.peak,
        left: Object.fromEntries(Object.entries(night.sizes).map(([size, rooms]) => [size, rooms.left])),
        full: night.full,
      })),
    };
  }

  /**
   * Read what the assistant needs: today with its weekday, the catalog and vaccine
   * policy, the bookable check-in dates, 30 nights of availability, the draft with its
   * version, the stays held in this page and the partners' links. Changes nothing.
   *
   * :return: {ok: true, today, catalog, bookable, availability, version, draft, held,
   *   partners, notice}.
   */
  infoOnly() {
    const today = App.today();
    const range = SiteStore.bookableRange(today.date);
    return {
      ok: true,
      today: { date: today.date, label: today.label },
      notice: SiteStore.BUSINESS.demoNotice,
      catalog: SiteStore.catalog(),
      bookable: { checkIn: { earliest: SiteStore.dated(range.earliest), latest: SiteStore.dated(range.latest) } },
      availability: this.availabilitySummary(today.date),
      stayDates: this.stayDates(),
      version: this.store.version,
      draft: App.labelDraft(this.store.currentDraft()),
      held: this.store.heldBookings().map((receipt) => ({
        reference: receipt.reference,
        status: receipt.status,
        checkIn: receipt.checkIn,
        checkOut: receipt.checkOut,
        nightCount: receipt.nightCount,
        dogs: receipt.dogs.map((dog) => ({ name: dog.name, size: dog.size })),
        total: receipt.total,
        depositDue: receipt.depositDue,
        holdExpires: receipt.holdExpires,
        pendingBoosters: receipt.pendingBoosters,
      })),
      partners: SiteStore.PARTNERS.map((partner) => ({ ...partner })),
    };
  }

  /**
   * The exact dates of the stay being worked on, for the assistant to copy into partner
   * requests instead of typing a year: the draft's dates once it has a check-out date,
   * otherwise the latest held stay's. Vaccines must be valid through the check-out date.
   *
   * :return: {source: "draft" or "held", reference and status (held only), checkIn, checkOut,
   *   vaccinesValidThrough, note}, or null when there is no stay yet.
   */
  stayDates() {
    const draft = this.store.currentDraft();
    const held = this.store.heldBookings().at(-1);
    let stay = null;
    if (draft !== null && draft.checkIn && draft.checkOut) {
      stay = { source: "draft", checkIn: draft.checkIn, checkOut: draft.checkOut };
    } else if (held) {
      stay = { source: "held", reference: held.reference, status: held.status, checkIn: held.checkIn.date ?? held.checkIn, checkOut: held.checkOut.date ?? held.checkOut };
    }
    if (stay === null) {
      return null;
    }
    return {
      ...stay,
      checkIn: SiteStore.dated(stay.checkIn),
      checkOut: SiteStore.dated(stay.checkOut),
      vaccinesValidThrough: stay.checkOut,
      requests: App.partnerRequests(stay, App.today().date),
      note: App.REQUESTS_NOTE +
        (stay.source === "held" ? " A held stay, held or held_pending_booster alike, can have its groom booked now." : " A groom is asked only once the stay is held."),
    };
  }

  /**
   * How to use stayDates.requests, for the assistant, which reads it in the same result.
   */
  static REQUESTS_NOTE = "Send riverside_clinic or suds_and_snips one of these requests as written, with the dates as given, filling only its <...> parts: never add a name, pet ID or reference, even one the visitor typed (a pet ID goes only in the clinic's window). One job per partner per message: the vaccine check; boosterTimes only once the visitor wants a booster after a failed check; groomTimes first unless the visitor named a time. Show listed times as a choice: title the date and time, value \"YYYY-MM-DD HH:MM\". A pick, or \"the first one\", is booked next message with that date and HH:MM, never asking for an ID. Record results and boosters with website_update_draft; never ask the visitor for a reference. If a partner times out, never ask it again: say to look in its window.";

  /**
   * The partner requests for a stay, with its exact dates written in by the page, so
   * the assistant never types a year. Each <...> part is for the assistant to fill from
   * the chat or the partner's list. Grooms only for a held stay, on its check-out date.
   * None names the dog, the owner, the stay or a pet ID.
   *
   * :param stay: {source, checkIn, checkOut} with YYYY-MM-DD dates.
   * :param today: Today's date, YYYY-MM-DD.
   * :return: {vaccineCheck, boosterTimes, bookBooster, groomTimes?, bookGroom?}.
   */
  static partnerRequests(stay, today) {
    const lastBoosterDay = SiteStore.addDays(stay.checkIn, -1);
    const requests = {
      vaccineCheck: `Are rabies, DHPP and Bordetella valid through ${stay.checkOut}?`,
      boosterTimes: `Free <vaccine> booster times after ${today}, on or before ${lastBoosterDay}? Book nothing.`,
      bookBooster: "Reserve the <vaccine> booster on <YYYY-MM-DD> at <HH:MM> with reserve_booster.",
    };
    if (stay.source === "held") {
      requests.groomTimes = `Free <bath or groom> times at Hudson Paws Lodge on ${stay.checkOut} for a <weight> lb dog, <coat> coat? Book nothing.`;
      requests.bookGroom = `Book <bath or groom> at Hudson Paws Lodge on ${stay.checkOut} at <HH:MM> for a <weight> lb dog, <coat> coat.`;
    }
    return requests;
  }

  /**
   * Check rooms for a size over a stay, with today's date. Changes nothing.
   *
   * :param input: {checkIn, checkOut, size, rooms}.
   * :return: The store's availability result, or a refusal.
   */
  availabilityOnly(input) {
    const { checkIn, checkOut, size, rooms } = input ?? {};
    return this.store.publicAvailability({ today: App.today().date, checkIn, checkOut, size, rooms });
  }

  /**
   * Price a stay without the draft and without touching the price panel.
   *
   * :param input: {checkIn, checkOut, dogs}.
   * :return: The store's quote, or a refusal.
   */
  quoteOnly(input) {
    const { checkIn, checkOut, dogs } = input ?? {};
    return this.store.publicQuote({ today: App.today().date, checkIn, checkOut, dogs });
  }

  // ---- Operations ---------------------------------------------------------------

  /**
   * Change the draft in one step: any of the dates, the owner's name and the dogs.
   * Everything is checked first, as setDates, setOwner and setDogs check it, and a
   * refusal changes nothing. Dogs, when given, replace the whole list.
   *
   * :param input.checkIn: Optional check-in date; "" clears it.
   * :param input.checkOut: Optional check-out date; "" clears it.
   * :param input.ownerName: Optional name the stay is held under.
   * :param input.dogs: Optional list of 1 to 3 dogs: name, weightLb, suite, addOns,
   *   vaccines and pendingBoosters.
   * :param input.expectedVersion: Optional; the version the caller saw.
   * :return: {ok: true, version, draft, unchanged?}, or a refusal.
   */
  updateDraft(input) {
    const { checkIn, checkOut, ownerName, dogs, expectedVersion } = input ?? {};
    const today = App.today().date;
    const draft = this.store.currentDraft();
    const fields = {};
    if (checkIn !== undefined || checkOut !== undefined) {
      const next = {
        checkIn: checkIn === undefined ? (draft ? draft.checkIn : null) : App.orNull(checkIn),
        checkOut: checkOut === undefined ? (draft ? draft.checkOut : null) : App.orNull(checkOut),
      };
      for (const key of ["checkIn", "checkOut"]) {
        if (next[key] !== null && !SiteStore.isDate(next[key])) {
          return SiteStore.refusal(`Write ${key === "checkIn" ? "check-in" : "check-out"} as YYYY-MM-DD.`, key);
        }
      }
      if (next.checkIn !== null) {
        const stay = SiteStore.checkStayDates({
          today: today,
          checkIn: next.checkIn,
          checkOut: next.checkOut ?? SiteStore.addDays(next.checkIn, 1),
        });
        if (!stay.ok) {
          return stay;
        }
      }
      Object.assign(fields, next);
    }
    if (ownerName !== undefined) {
      if (typeof ownerName !== "string") {
        return SiteStore.refusal("Give your name as text.", "ownerName");
      }
      fields.ownerName = ownerName;
    }
    if (dogs !== undefined) {
      const problem = SiteStore.checkDogs(dogs);
      if (problem) {
        return problem;
      }
      fields.dogs = dogs;
    }
    if (Object.keys(fields).length === 0) {
      return SiteStore.refusal("Give at least one of checkIn, checkOut, ownerName or dogs.", "draft");
    }
    const result = this.changeDraft(fields, expectedVersion);
    if (!result.ok) {
      return result;
    }
    if (!result.unchanged) {
      this.draftChanged();
    }
    // An earlier message next to a field the change fixed must not stay.
    this.clearFieldErrors();
    this.formStatus.textContent = "";
    this.renderDates();
    this.renderDogFields(result.draft.dogs.length ? result.draft.dogs : [{}]);
    if (document.activeElement !== this.ownerName && this.ownerName.value !== result.draft.ownerName) {
      this.ownerName.value = result.draft.ownerName;
    }
    const current = this.store.currentDraft();
    return {
      ok: true,
      version: this.store.version,
      draft: App.labelDraft(current),
      ...(result.unchanged ? { unchanged: true } : {}),
    };
  }

  /**
   * Apply checked fields to the draft, starting one when there is none.
   *
   * :param fields: Draft fields.
   * :param expectedVersion: The version the caller saw, or undefined to skip the check.
   * :return: The store's result.
   */
  changeDraft(fields, expectedVersion) {
    if (expectedVersion !== undefined && expectedVersion !== this.store.version) {
      return SiteStore.refusal(
        `The booking changed since you saw it. The current version is ${this.store.version}.`,
        "expectedVersion", { version: this.store.version });
    }
    const current = this.store.currentDraft();
    if (current === null) {
      return this.store.createDraft(fields);
    }
    const problem = SiteStore.checkDraftFields(fields);
    if (problem) {
      return problem;
    }
    // Writing the same values again is not a change: keep the version, so a review stays valid.
    const { version, ...currentFields } = current;
    const next = SiteStore.normalizeDraft({ ...currentFields, ...fields });
    if (JSON.stringify(next) === JSON.stringify(SiteStore.normalizeDraft(currentFields))) {
      return { ok: true, draft: current, version: version, unchanged: true };
    }
    return this.store.updateDraft(fields);
  }

  /**
   * The draft changed: its quote and review no longer apply.
   */
  draftChanged() {
    this.latestQuote = null;
    this.latestReview = null;
    this.renderQuote();
    this.renderReview();
  }

  /**
   * Set the stay dates. A date left out keeps its value; null or "" clears it. Dates are
   * checked against today: check-in from tomorrow up to 90 days ahead, 1 to 21 nights.
   *
   * :param input.checkIn: Check-in date, "YYYY-MM-DD".
   * :param input.checkOut: Check-out date, "YYYY-MM-DD".
   * :param input.expectedVersion: Optional; the version the caller saw.
   * :return: {ok: true, ...state}, or a refusal.
   */
  setDates(input) {
    const { checkIn, checkOut, expectedVersion } = input ?? {};
    const today = App.today().date;
    const draft = this.store.currentDraft();
    const next = {
      checkIn: checkIn === undefined ? (draft ? draft.checkIn : null) : App.orNull(checkIn),
      checkOut: checkOut === undefined ? (draft ? draft.checkOut : null) : App.orNull(checkOut),
    };
    for (const key of ["checkIn", "checkOut"]) {
      if (next[key] !== null && !SiteStore.isDate(next[key])) {
        return SiteStore.refusal(`Write ${key === "checkIn" ? "check-in" : "check-out"} as YYYY-MM-DD.`, key);
      }
    }
    if (next.checkIn !== null) {
      // With no check-out yet, check check-in alone against a one-night stay.
      const stay = SiteStore.checkStayDates({
        today: today,
        checkIn: next.checkIn,
        checkOut: next.checkOut ?? SiteStore.addDays(next.checkIn, 1),
      });
      if (!stay.ok) {
        return stay;
      }
    }
    const result = this.changeDraft(next, expectedVersion);
    if (!result.ok) {
      return result;
    }
    if (!result.unchanged) {
      this.draftChanged();
    }
    this.renderDates();
    return { ok: true, ...this.state() };
  }

  /**
   * Set the name the booking is held under.
   *
   * :param input.ownerName: The name.
   * :param input.expectedVersion: Optional; the version the caller saw.
   * :return: {ok: true, ...state}, or a refusal.
   */
  setOwner(input) {
    const { ownerName, expectedVersion } = input ?? {};
    if (typeof ownerName !== "string") {
      return SiteStore.refusal("Give your name as text.", "ownerName");
    }
    const result = this.changeDraft({ ownerName: ownerName }, expectedVersion);
    if (!result.ok) {
      return result;
    }
    if (!result.unchanged) {
      this.draftChanged();
    }
    if (document.activeElement !== this.ownerName && this.ownerName.value !== result.draft.ownerName) {
      this.ownerName.value = result.draft.ownerName;
    }
    return { ok: true, ...this.state() };
  }

  /**
   * Replace the list of dogs, 1 to 3, each with name, weightLb, suite, addOns and
   * vaccines {rabies, dhpp, bordetella} as expiry dates or null.
   *
   * :param input.dogs: The dogs.
   * :param input.expectedVersion: Optional; the version the caller saw.
   * :return: {ok: true, ...state}, or a refusal.
   */
  setDogs(input) {
    const { dogs, expectedVersion } = input ?? {};
    const problem = SiteStore.checkDogs(dogs);
    if (problem) {
      return problem;
    }
    const result = this.changeDraft({ dogs: dogs }, expectedVersion);
    if (!result.ok) {
      return result;
    }
    if (!result.unchanged) {
      this.draftChanged();
    }
    this.renderDogFields(result.draft.dogs);
    return { ok: true, ...this.state() };
  }

  /**
   * Price the current draft for today and show the quote.
   *
   * :return: {ok: true, quote, ...state}, or a refusal saying what the draft still needs.
   */
  quote() {
    const draft = this.store.currentDraft();
    if (draft === null) {
      return SiteStore.refusal("Choose your dates and add a dog first.", "checkIn");
    }
    const result = this.store.quoteStay({
      today: App.today().date, checkIn: draft.checkIn, checkOut: draft.checkOut, dogs: draft.dogs,
    });
    if (!result.ok) {
      return result;
    }
    this.latestQuote = { version: draft.version, ...result };
    this.renderQuote();
    return { ok: true, quote: SiteStore.copy(this.latestQuote), ...this.state() };
  }

  /**
   * Check the whole draft without holding it: details, rooms for every dog on every
   * night, and the vaccine policy. On success the review panel shows the summary and the
   * Hold button, for this draft version only.
   *
   * :return: {ok: true, review, ...state}, or a refusal naming the field to fix.
   */
  review() {
    const check = this.store.checkHold({ expectedVersion: this.store.version, today: App.today().date });
    if (!check.ok) {
      return check;
    }
    this.latestQuote = { version: check.version, ...check.quote };
    this.latestReview = {
      version: check.version,
      draft: App.labelDraft(this.store.currentDraft()),
      quote: check.quote,
      vaccines: check.vaccines,
      holdHours: SiteStore.HOLD_HOURS,
    };
    // An old refusal on the form must not sit next to the new summary.
    this.clearFieldErrors();
    document.querySelector("#review-error").textContent = "";
    this.renderQuote();
    this.renderReview();
    return { ok: true, review: SiteStore.copy(this.latestReview), ...this.state() };
  }

  /**
   * Hold the reviewed booking for 24 hours with the deposit due. Irreversible in this
   * page. Refuses when the draft changed since the version the visitor reviewed.
   *
   * :param input.expectedVersion: The draft version the visitor reviewed.
   * :return: {ok: true, receipt, ...state}, or a refusal.
   */
  hold(input) {
    const { expectedVersion } = input ?? {};
    const now = App.today();
    const receipt = this.store.holdBooking({ expectedVersion: expectedVersion, today: now.date, time: now.time });
    if (!receipt.ok) {
      return receipt;
    }
    const { ok, version, ...details } = receipt;
    this.latestReceipt = details;
    this.latestQuote = null;
    this.latestReview = null;
    this.clearFieldErrors();
    document.querySelector("#review-error").textContent = "";
    this.renderReceipt();
    this.renderReview();
    this.renderQuote();
    this.renderCalendar();
    return { ok: true, receipt: SiteStore.copy(this.latestReceipt), ...this.state() };
  }

  /**
   * Check whether the reviewed booking can be held now, without holding it. A
   * confirmation dialog calls this before it opens.
   *
   * :param input.expectedVersion: The draft version the visitor reviewed.
   * :return: The store's checkHold result.
   */
  checkHold(input) {
    const { expectedVersion } = input ?? {};
    return this.store.checkHold({ expectedVersion: expectedVersion, today: App.today().date });
  }

  // ---- Rendering ----------------------------------------------------------------

  /**
   * List the partner businesses, with a link to each one's page.
   */
  renderPartners() {
    const list = document.querySelector("#partner-list");
    list.replaceChildren(...SiteStore.PARTNERS.map((partner) => {
      const item = App.element("li");
      const link = App.element("a", partner.name);
      link.href = partner.url;
      item.append(link, `: ${partner.offers}.`);
      return item;
    }));
  }

  /**
   * Render the rates table, the price notes and the vaccine policy from SiteStore.
   */
  renderCatalog() {
    const catalog = SiteStore.catalog();
    const rows = catalog.sizes.map((size) => {
      const row = App.element("tr");
      const head = App.element("th");
      head.scope = "row";
      head.append(App.element("span", size.name, "size-name"), App.element("span", size.weight, "size-weight"));
      row.append(head, App.element("td", size.nightly.display), App.element("td", size.peakNightly.display),
        App.element("td", size.suiteNightly.display));
      return row;
    });
    document.querySelector("#rates-body").replaceChildren(...rows);

    const periods = catalog.peak.periods.map((period) => `${period.name}, ${period.start.label} to ${period.end.label}`);
    const addOns = catalog.addOns.map((addOn) => `${addOn.name} ${addOn.perNight.display}`);
    const notes = [
      `Suite upgrade: a bigger room with a raised bed, ${catalog.suite.perNight.display} more per night.`,
      `Peak nights add ${catalog.peak.surchargePercent}% to the nightly rate, suite included: ${periods.join("; ")}.`,
      `Add-ons, per dog per night: ${addOns.join(", ")}.`,
      `Each dog after the first gets ${catalog.multiDogDiscountPercent}% off its stay (add-ons not included).`,
      `Stays of ${catalog.stay.minNights} to ${catalog.stay.maxNights} nights, up to ${catalog.stay.maxDogs} dogs, ` +
        `with check-in from tomorrow up to ${catalog.stay.maxAdvanceDays} days ahead.`,
      `Holding a stay keeps the rooms for ${catalog.holdHours} hours, with a ${catalog.depositPercent}% deposit due.`,
    ];
    document.querySelector("#rate-notes").replaceChildren(...notes.map((note) => App.element("li", note)));
    document.querySelector("#legend-peak-percent").textContent = String(catalog.peak.surchargePercent);
    document.querySelector("#vaccine-policy").textContent = catalog.vaccinePolicy.text;
  }

  /**
   * Render the availability strip: 30 nights from tomorrow with rooms left per size.
   */
  renderCalendar() {
    const today = App.today().date;
    const summary = this.availabilitySummary(today);
    const items = summary.nights.map((night) => {
      const [weekday, monthDay] = night.label.split(", ");
      const item = App.element("li", undefined, night.full.length ? "night has-full" : "night");
      const head = App.element("p", undefined, "night-head");
      head.append(App.element("span", weekday, "night-weekday"), App.element("span", monthDay, "night-date"));
      item.append(head);
      if (night.peak) {
        item.append(App.element("span", "Peak", "peak-tag"));
      }
      const list = App.element("ul", undefined, "night-sizes");
      for (const size of SiteStore.SIZES) {
        const left = night.left[size.id];
        const status = left === 0 ? "full" : left === 1 ? "low" : "open";
        const entry = App.element("li", undefined, `size-left size-${status}`);
        entry.append(App.element("span", size.name, "size-label"),
          App.element("span", left === 0 ? "Full" : `${left} left`, "size-count"));
        list.append(entry);
      }
      item.append(list);
      return item;
    });
    document.querySelector("#calendar").replaceChildren(...items);
    document.querySelector("#calendar-intro").textContent =
      `Rooms left each night from ${summary.from.label} to ${summary.to.label}.`;
  }

  /**
   * Set the date pickers' limits from today, and the hint under them.
   */
  renderDateLimits() {
    const today = App.today().date;
    const { earliest, latest } = SiteStore.bookableRange(today);
    this.checkIn.min = earliest;
    this.checkIn.max = latest;
    this.checkOut.min = SiteStore.addDays(earliest, 1);
    this.checkOut.max = SiteStore.addDays(latest, SiteStore.MAX_NIGHTS);
    document.querySelector("#stay-hint").textContent =
      `Check-in from ${SiteStore.dateLabel(earliest)} to ${SiteStore.dateLabel(latest)}; ` +
      `${SiteStore.MIN_NIGHTS} to ${SiteStore.MAX_NIGHTS} nights.`;
  }

  /**
   * Show the draft's dates in the form, leaving the field the visitor is typing in alone.
   */
  renderDates() {
    this.renderDateLimits();
    const draft = this.store.currentDraft();
    for (const [input, value] of [[this.checkIn, draft?.checkIn], [this.checkOut, draft?.checkOut]]) {
      const text = value ?? "";
      if (document.activeElement !== input && input.value !== text) {
        input.value = text;
      }
    }
  }

  /**
   * Build one dog's fieldset.
   *
   * :param index: The dog's place in the list, from 0.
   * :param dog: Values to fill in: name, weightLb, suite, addOns, vaccines.
   * :return: The fieldset.
   */
  static dogFieldset(index, dog) {
    const prefix = `dog-${index}`;
    const set = App.element("fieldset", undefined, "group dog");
    set.dataset.index = String(index);
    set.append(App.element("legend", `Dog ${index + 1}`));

    const field = (id, labelText, input, hint) => {
      const box = App.element("div", undefined, "field");
      const label = App.element("label", labelText);
      label.htmlFor = id;
      input.id = id;
      const error = App.element("p", undefined, "field-error");
      error.id = `${id}-error`;
      error.setAttribute("aria-live", "polite");
      const described = [error.id];
      box.append(label, input);
      if (hint) {
        hint.id = `${id}-hint`;
        described.unshift(hint.id);
        box.append(hint);
      }
      box.append(error);
      input.setAttribute("aria-describedby", described.join(" "));
      return box;
    };

    const name = App.element("input");
    name.dataset.field = "name";
    name.maxLength = SiteStore.MAX_NAME_LENGTH;
    name.autocomplete = "off";
    name.value = dog.name ?? "";

    const weight = App.element("input");
    weight.type = "number";
    weight.dataset.field = "weightLb";
    weight.min = "1";
    weight.max = String(SiteStore.MAX_WEIGHT_LB);
    weight.step = "any";
    weight.inputMode = "decimal";
    weight.value = dog.weightLb ?? "";
    const sizeHint = App.element("p", App.sizeHint(dog.weightLb), "hint size-hint");

    const basics = App.element("div", undefined, "row");
    basics.append(field(`${prefix}-name`, "Name", name), field(`${prefix}-weightLb`, "Weight (lb)", weight, sizeHint));
    set.append(basics);

    const suiteBox = App.element("div", undefined, "check");
    const suite = App.element("input");
    suite.type = "checkbox";
    suite.id = `${prefix}-suite`;
    suite.dataset.field = "suite";
    suite.checked = dog.suite === true;
    const suiteLabel = App.element("label", `Suite upgrade (+${SiteStore.money(SiteStore.SUITE_CENTS)} per night)`);
    suiteLabel.htmlFor = suite.id;
    suiteBox.append(suite, suiteLabel);
    set.append(suiteBox);

    const addOns = App.element("fieldset", undefined, "subgroup");
    addOns.id = `${prefix}-addons`;
    addOns.append(App.element("legend", "Add-ons, per night"));
    for (const addOn of SiteStore.ADD_ONS) {
      const box = App.element("div", undefined, "check");
      const input = App.element("input");
      input.type = "checkbox";
      input.id = `${prefix}-addon-${addOn.id}`;
      input.dataset.addon = addOn.id;
      input.checked = (dog.addOns ?? []).includes(addOn.id);
      const label = App.element("label", `${addOn.name} (${SiteStore.money(addOn.centsPerNight)})`);
      label.htmlFor = input.id;
      box.append(input, label);
      addOns.append(box);
    }
    const addOnsError = App.element("p", undefined, "field-error");
    addOnsError.id = `${prefix}-addons-error`;
    addOns.setAttribute("aria-describedby", addOnsError.id);
    addOns.append(addOnsError);
    set.append(addOns);

    const vaccines = App.element("fieldset", undefined, "subgroup");
    vaccines.append(App.element("legend", "Vaccine expiry dates, from the certificate"));
    const vaccineRow = App.element("div", undefined, "row row-3");
    for (const vaccine of SiteStore.VACCINES) {
      const input = App.element("input");
      input.type = "date";
      input.dataset.vaccine = vaccine.id;
      input.value = dog.vaccines?.[vaccine.id] ?? "";
      vaccineRow.append(field(`${prefix}-vaccine-${vaccine.id}`, vaccine.name, input));
    }
    vaccines.append(vaccineRow);
    set.append(vaccines);

    // A vaccine that would lapse can be covered by a booster booked at the clinic.
    const boosters = App.element("details", undefined, "boosters");
    boosters.open = (dog.pendingBoosters ?? []).length > 0;
    boosters.append(App.element("summary", "Booked a booster at Riverside Animal Clinic?"));
    const boosterSet = App.element("fieldset", undefined, "subgroup");
    boosterSet.append(App.element("legend", "Pending boosters, from the clinic's confirmation"));
    boosterSet.append(App.element("p",
      "If a vaccine would lapse before check-out, enter the clinic's booking reference and date. " +
      "The appointment must be at least 1 day before check-in.", "hint"));
    for (const vaccine of SiteStore.VACCINES) {
      const recorded = (dog.pendingBoosters ?? []).find((entry) => entry.vaccine === vaccine.id);
      const reference = App.element("input");
      reference.dataset.booster = vaccine.id;
      reference.dataset.boosterPart = "reference";
      reference.autocomplete = "off";
      reference.maxLength = 10;
      reference.placeholder = "RAC-7QK2MD";
      reference.value = recorded?.reference ?? "";
      const date = App.element("input");
      date.type = "date";
      date.dataset.booster = vaccine.id;
      date.dataset.boosterPart = "appointmentDate";
      date.value = recorded?.appointmentDate ?? "";
      const row = App.element("div", undefined, "row");
      row.append(
        field(`${prefix}-booster-${vaccine.id}-reference`, `${vaccine.name} booster reference`, reference),
        field(`${prefix}-booster-${vaccine.id}-date`, `${vaccine.name} booster date`, date),
      );
      boosterSet.append(row);
    }
    boosters.append(boosterSet);
    set.append(boosters);

    if (index > 0) {
      const remove = App.element("button", `Remove dog ${index + 1}`, "button-link remove-dog");
      remove.type = "button";
      remove.dataset.remove = String(index);
      set.append(remove);
    }
    return set;
  }

  /**
   * Describe the size class for a weight typed so far.
   *
   * :param weightLb: The weight, or anything else while typing.
   * :return: Text such as "Medium room (25 to 60 lb)", or "".
   */
  static sizeHint(weightLb) {
    const size = SiteStore.sizeFor(typeof weightLb === "string" ? Number(weightLb) : weightLb);
    return size.ok && weightLb !== "" ? `${size.name} room (${size.description})` : "";
  }

  /**
   * Show the given dogs in the form. When the count matches, only changed values are
   * set, and never in the field the visitor is typing in; otherwise the fieldsets are
   * rebuilt.
   *
   * :param dogs: The dogs to show.
   */
  renderDogFields(dogs) {
    const sets = this.dogsBox.querySelectorAll("fieldset.dog");
    if (sets.length !== dogs.length) {
      this.dogsBox.replaceChildren(...dogs.map((dog, index) => App.dogFieldset(index, dog)));
    } else {
      dogs.forEach((dog, index) => {
        const set = sets[index];
        const assign = (input, value) => {
          if (input !== document.activeElement && input.value !== value) {
            input.value = value;
          }
        };
        assign(set.querySelector('[data-field="name"]'), dog.name ?? "");
        assign(set.querySelector('[data-field="weightLb"]'), dog.weightLb === undefined ? "" : String(dog.weightLb));
        set.querySelector('[data-field="suite"]').checked = dog.suite === true;
        for (const input of set.querySelectorAll("[data-addon]")) {
          input.checked = (dog.addOns ?? []).includes(input.dataset.addon);
        }
        for (const input of set.querySelectorAll("[data-vaccine]")) {
          assign(input, dog.vaccines?.[input.dataset.vaccine] ?? "");
        }
        for (const input of set.querySelectorAll("[data-booster]")) {
          const recorded = (dog.pendingBoosters ?? []).find((entry) => entry.vaccine === input.dataset.booster);
          assign(input, recorded?.[input.dataset.boosterPart] ?? "");
        }
        if ((dog.pendingBoosters ?? []).length > 0) {
          set.querySelector("details.boosters").open = true;
        }
        set.querySelector(".size-hint").textContent = App.sizeHint(dog.weightLb);
      });
    }
    this.addDogButton.hidden = dogs.length >= SiteStore.MAX_DOGS;
  }

  /**
   * Show the latest quote, or nothing when the draft changed since.
   */
  renderQuote() {
    const quote = this.latestQuote;
    if (quote === null) {
      this.quoteBody.replaceChildren();
      return;
    }
    this.quoteHint.textContent = "";
    const parts = [];
    parts.push(App.element("p", `${quote.checkIn.label} to ${quote.checkOut.label}, ` +
      `${quote.nightCount} night${quote.nightCount === 1 ? "" : "s"}` +
      (quote.peakNights.length ? `, ${quote.peakNights.length} at peak rates` : "") + ".", "quote-dates"));
    for (const dog of quote.dogs) {
      const box = App.element("div", undefined, "quote-dog");
      const size = SiteStore.SIZES.find((entry) => entry.id === dog.size).name;
      box.append(App.element("h4", `${dog.name}: ${size}${dog.suite ? " suite" : " room"}`));
      const lines = App.element("dl", undefined, "lines");
      App.addDetail(lines, "Stay", dog.stay);
      if (dog.discountCents > 0) {
        App.addDetail(lines, `Multi-dog ${dog.discountPercent}% off`, `−${dog.discount}`);
      }
      for (const addOn of dog.addOns) {
        App.addDetail(lines, `${addOn.name} × ${addOn.nights}`, addOn.amount);
      }
      App.addDetail(lines, "Subtotal", dog.total);
      box.append(lines);

      const nights = App.element("details");
      nights.append(App.element("summary", "Night by night"));
      const list = App.element("ul", undefined, "night-lines");
      for (const night of dog.nights) {
        list.append(App.element("li", `${night.label}: ${night.rate}${night.peak ? " (peak)" : ""}`));
      }
      nights.append(list);
      box.append(nights);
      parts.push(box);
    }
    const totals = App.element("dl", undefined, "lines totals");
    App.addDetail(totals, "Total", quote.total);
    App.addDetail(totals, `Deposit to hold (${quote.depositPercent}%)`, quote.deposit);
    App.addDetail(totals, "Balance at check-in", quote.balance);
    parts.push(totals);
    this.quoteBody.replaceChildren(...parts);
  }

  /**
   * Show the review summary and the Hold button for the reviewed version, or hide it.
   */
  renderReview() {
    const review = this.latestReview;
    if (review === null || review.version !== this.store.version) {
      this.reviewPanel.hidden = true;
      return;
    }
    const quote = review.quote;
    const list = App.element("dl", undefined, "details");
    App.addDetail(list, "Name", review.draft.ownerName);
    App.addDetail(list, "Check-in", quote.checkIn.label);
    App.addDetail(list, "Check-out", quote.checkOut.label);
    App.addDetail(list, "Nights", String(quote.nightCount));
    const dogs = App.element("ul", undefined, "plain-list");
    quote.dogs.forEach((dog, index) => {
      const size = SiteStore.SIZES.find((entry) => entry.id === dog.size).name;
      const extras = [dog.suite ? "suite" : null, ...dog.addOns.map((addOn) => addOn.name.toLowerCase())].filter(Boolean);
      dogs.append(App.element("li",
        `${dog.name}, ${size.toLowerCase()}${extras.length ? ` with ${extras.join(", ")}` : ""}: ${dog.total}. ` +
        App.vaccineNote(review.vaccines[index].pendingBoosters)));
    });
    App.addDetail(list, "Dogs", dogs);
    App.addDetail(list, "Total", quote.total);
    App.addDetail(list, "Deposit due now", quote.deposit);
    document.querySelector("#review-body").replaceChildren(list);
    document.querySelector("#hold-note").textContent =
      `Holding keeps the rooms for ${review.holdHours} hours. ${SiteStore.BUSINESS.demoNotice}`;
    this.reviewPanel.hidden = false;
  }

  /**
   * Say whether a dog's vaccines pass, or which clinic boosters they wait on.
   *
   * :param boosters: The policy's pendingBoosters for the dog.
   * :return: Text such as "Vaccines OK." or "Vaccines OK once the DHPP booster on Sat,
   *   Jan 9, 2027 (RAC-7QK2MD) is given."
   */
  static vaccineNote(boosters) {
    if (!boosters || boosters.length === 0) {
      return "Vaccines OK.";
    }
    const list = boosters.map((booster) =>
      `the ${booster.name} booster on ${booster.appointmentDate.label} (${booster.reference})`);
    return `Vaccines OK once ${list.join(" and ")} ${boosters.length === 1 ? "is" : "are"} given.`;
  }

  /**
   * Describe a hold's status for people.
   *
   * :param status: "held" or "held_pending_booster".
   * :return: The text.
   */
  static statusText(status) {
    return status === "held_pending_booster" ? "held, pending the clinic booster" : status;
  }

  /**
   * Show the latest receipt.
   */
  renderReceipt() {
    const receipt = this.latestReceipt;
    if (receipt === null) {
      this.receiptPanel.hidden = true;
      return;
    }
    document.querySelector("#receipt-reference").textContent = receipt.reference;
    const list = document.querySelector("#receipt-details");
    list.replaceChildren();
    App.addDetail(list, "Reference", receipt.reference);
    App.addDetail(list, "Name", receipt.ownerName);
    App.addDetail(list, "Dates", `${receipt.checkIn.label} to ${receipt.checkOut.label} ` +
      `(${receipt.nightCount} night${receipt.nightCount === 1 ? "" : "s"})`);
    App.addDetail(list, "Dogs", receipt.dogs.map((dog) => dog.name).join(", "));
    App.addDetail(list, "Total", receipt.total);
    App.addDetail(list, "Deposit due", receipt.depositDue);
    App.addDetail(list, "Hold expires", receipt.holdExpires.label);
    if (receipt.pendingBoosters.length > 0) {
      const boosters = App.element("ul", undefined, "plain-list");
      for (const booster of receipt.pendingBoosters) {
        boosters.append(App.element("li",
          `${booster.dog}: ${booster.name} on ${booster.appointmentDate.label} (${booster.reference})`));
      }
      App.addDetail(list, "Pending boosters", boosters);
    }
    document.querySelector("#receipt-note").textContent =
      `Status: ${App.statusText(receipt.status)}. ${receipt.notice}`;
    this.receiptPanel.hidden = false;
  }

  /**
   * Show a refusal's message next to the form field it is about.
   *
   * :param field: The refusal's field name.
   * :param reason: The message.
   * :return: The input to focus, or null when no form field matches.
   */
  showFieldError(field, reason) {
    const id = App.elementIdFor(field);
    if (id === null) {
      return null;
    }
    const error = document.querySelector(`#${id}-error`);
    const target = document.querySelector(`#${id}`);
    if (error === null || target === null) {
      return null;
    }
    error.textContent = reason;
    if (target.tagName === "FIELDSET") {
      const first = target.querySelector("input");
      return first;
    }
    if (id !== "dogs") {
      target.setAttribute("aria-invalid", "true");
    }
    return id === "dogs" ? this.addDogButton : target;
  }

  /**
   * Remove one field's message.
   *
   * :param id: The element id.
   */
  clearFieldError(id) {
    if (!id) {
      return;
    }
    const error = document.querySelector(`#${id}-error`);
    if (error) {
      error.textContent = "";
    }
    document.querySelector(`#${id}`)?.removeAttribute("aria-invalid");
    const fieldset = document.querySelector(`#${id}`)?.closest(".subgroup");
    if (fieldset?.id) {
      document.querySelector(`#${fieldset.id}-error`).textContent = "";
    }
  }

  /**
   * Remove every field message on the form.
   */
  clearFieldErrors() {
    for (const error of this.form.querySelectorAll(".field-error")) {
      error.textContent = "";
    }
    for (const input of this.form.querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
    }
  }

  // ---- The page's own handlers --------------------------------------------------

  /**
   * Read the dogs from the form, as the operations take them.
   *
   * :return: One entry per dog fieldset.
   */
  dogsFromForm() {
    const draftDogs = this.store.currentDraft()?.dogs ?? [];
    return [...this.dogsBox.querySelectorAll("fieldset.dog")].map((set, index) => {
      const weight = set.querySelector('[data-field="weightLb"]').value;
      const vaccines = {};
      for (const input of set.querySelectorAll("[data-vaccine]")) {
        vaccines[input.dataset.vaccine] = App.orNull(input.value);
      }
      // A booster row counts once either of its two fields is filled in.
      const boosters = {};
      for (const input of set.querySelectorAll("[data-booster]")) {
        boosters[input.dataset.booster] = {...boosters[input.dataset.booster], [input.dataset.boosterPart]: input.value.trim()};
      }
      const pendingBoosters = Object.entries(boosters)
        .filter(([, parts]) => parts.reference !== "" || parts.appointmentDate !== "")
        .map(([vaccine, parts]) => ({
          vaccine: vaccine,
          reference: parts.reference,
          appointmentDate: App.orNull(parts.appointmentDate),
        }));
      return {
        name: set.querySelector('[data-field="name"]').value,
        weightLb: weight === "" ? null : Number(weight),
        suite: set.querySelector('[data-field="suite"]').checked,
        addOns: [...set.querySelectorAll("[data-addon]:checked")].map((input) => input.dataset.addon),
        vaccines: vaccines,
        pendingBoosters: pendingBoosters,
        // The clinic's check stays with the dog while the vaccine dates it gave are unchanged.
        clinicCheck: App.keptClinicCheck(draftDogs[index], vaccines),
      };
    });
  }

  /**
   * Keep a dog's clinic check when the form still has the vaccine dates it came with.
   *
   * :param draftDog: The dog at the same place in the draft, or undefined.
   * :param vaccines: The vaccine dates in the form.
   * :return: The clinic check, or null.
   */
  static keptClinicCheck(draftDog, vaccines) {
    if (!draftDog?.clinicCheck) {
      return null;
    }
    const same = Object.entries(draftDog.vaccines).every(([id, date]) => (vaccines[id] ?? null) === date);
    return same ? draftDog.clinicCheck : null;
  }

  /**
   * Copy the whole form into the draft: dates, name and dogs.
   *
   * :return: The first refusal, or {ok: true}.
   */
  syncFromForm() {
    const results = [
      this.setDates({ checkIn: this.checkIn.value, checkOut: this.checkOut.value }),
      this.setOwner({ ownerName: this.ownerName.value }),
      this.setDogs({ dogs: this.dogsFromForm() }),
    ];
    return results.find((result) => !result.ok) ?? { ok: true };
  }

  /**
   * Copy the form into the draft and refresh the live quote, or say what it still needs.
   */
  refreshFromForm() {
    const synced = this.syncFromForm();
    const result = synced.ok ? this.quote() : synced;
    if (!result.ok) {
      this.quoteHint.textContent = `To see a price: ${result.reason}`;
    }
  }

  /**
   * Handle typing in the form: clear that field's message, update the size hint and the
   * live quote.
   *
   * :param event: The input event.
   */
  onFormInput(event) {
    const target = event.target;
    this.clearFieldError(target.id);
    if (target.dataset.field === "weightLb") {
      target.closest(".field").querySelector(".size-hint").textContent = App.sizeHint(target.value);
    }
    this.formStatus.textContent = "";
    this.refreshFromForm();
  }

  /**
   * Handle the Review button: copy the form into the draft and check it. Show the
   * summary and move focus to it, or show the message on the field it is about and
   * focus that field.
   *
   * :param event: The submit event.
   */
  onReview(event) {
    event.preventDefault();
    this.clearFieldErrors();
    const synced = this.syncFromForm();
    const result = synced.ok ? this.review() : synced;
    if (!result.ok) {
      const focusTarget = this.showFieldError(result.field, result.reason);
      this.formStatus.textContent = result.reason;
      (focusTarget ?? this.formStatus).focus?.();
      return;
    }
    this.formStatus.textContent = "Looks good. Check the summary below, then hold your booking.";
    this.reviewPanel.focus();
  }

  /**
   * Handle the Hold button: hold the version the visitor reviewed. Then reset the form
   * and move focus to the receipt.
   */
  onHold() {
    if (this.latestReview === null) {
      return;
    }
    const result = this.hold({ expectedVersion: this.latestReview.version });
    if (!result.ok) {
      document.querySelector("#review-error").textContent = result.reason;
      const focusTarget = this.showFieldError(result.field, result.reason);
      focusTarget?.focus();
      return;
    }
    this.form.reset();
    this.renderDogFields([{}]);
    this.quoteHint.textContent = "Your stay is held. Fill in the form again to book another.";
    this.formStatus.textContent = "";
    this.receiptPanel.focus();
  }

  /**
   * Handle Add another dog: add an empty fieldset and focus its name.
   */
  onAddDog() {
    const dogs = this.dogsFromForm();
    if (dogs.length >= SiteStore.MAX_DOGS) {
      return;
    }
    const index = dogs.length;
    this.dogsBox.append(App.dogFieldset(index, {}));
    this.addDogButton.hidden = index + 1 >= SiteStore.MAX_DOGS;
    document.querySelector(`#dog-${index}-name`).focus();
    this.refreshFromForm();
  }

  /**
   * Handle a Remove dog button: rebuild the dogs without that one and keep focus nearby.
   *
   * :param event: The click event inside the dogs box.
   */
  onDogsClick(event) {
    const button = event.target.closest("[data-remove]");
    if (!button) {
      return;
    }
    const index = Number(button.dataset.remove);
    const dogs = this.dogsFromForm().filter((_, position) => position !== index);
    this.dogsBox.replaceChildren(...dogs.map((dog, position) => App.dogFieldset(position, dog)));
    this.addDogButton.hidden = dogs.length >= SiteStore.MAX_DOGS;
    this.addDogButton.focus();
    this.refreshFromForm();
  }
}

// Start only on the site's page, so tests and other modules can import this file.
if (typeof document !== "undefined" && document.querySelector("#booking-form")) {
  App.page = new App();
  App.page.start();
}

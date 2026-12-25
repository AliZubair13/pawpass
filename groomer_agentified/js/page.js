// Suds & Snips' page: the price list, the locations, the slot picker with its location
// toggle, the booking form, the live price and the receipt. Every rule comes from
// SiteStore. The page's own form and buttons call the same methods on App.page that the
// assistant calls through site-actions.js, so both follow one set of rules.

import { SiteStore } from "./site-store.js";

/**
 * Runs the Suds & Snips page and keeps its state in page memory.
 *
 * One instance, App.page, exists per page. Its read-only operations (quoteOnly,
 * slotsOnly, previewBooking) change nothing on the page. Its other operations (quote,
 * openSlots, checkBooking, book) check their whole input first, refuse by returning
 * {ok: false, reason, field} and change nothing then. On success they re-render and
 * return {ok: true, ...state()} with their own result. Focus moves and form resets stay
 * in the page's own handlers. book takes everything it acts on as arguments, so it needs
 * no version counter: the confirmation shows exactly those arguments.
 */
export class App {
  /**
   * The page object that the page and, later, the assistant share. Set once below.
   */
  static page = null;

  /**
   * A fixed clock for tests, as a local date-time string, or null for the real clock.
   */
  static fixedNow = null;

  /**
   * Find the page's elements and start with nothing picked, quoted or booked.
   */
  constructor() {
    this.store = new SiteStore({ seed: Date.now() % 2147483647 });
    // The slot list shown in the picker: its date, service and location, and the slots.
    this.latestSlots = null;
    this.latestQuote = null;
    // The latest passed booking check and the input it checked, or null.
    this.latestCheck = null;
    this.latestReceipt = null;
    this.form = document.querySelector("#booking-form");
    this.dateInput = document.querySelector("#date");
    this.slotBox = document.querySelector("#slot-options");
    this.quoteHint = document.querySelector("#quote-hint");
    this.quoteBody = document.querySelector("#quote-body");
    this.reviewPanel = document.querySelector("#review");
    this.receiptPanel = document.querySelector("#receipt");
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
   * Describe today in the visitor's time zone, worked out on every call.
   *
   * :return: {date: "YYYY-MM-DD", label, time: "HH:MM"}.
   */
  static today() {
    const now = App.now();
    const pad = (value) => String(value).padStart(2, "0");
    const date = SiteStore.dateOf(now);
    return { date: date, label: SiteStore.dateLabel(date), time: `${pad(now.getHours())}:${pad(now.getMinutes())}` };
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
   * Build a radio button with its label.
   *
   * :param name: The group name.
   * :param value: The value.
   * :param id: The input id.
   * :param text: The label text.
   * :param className: The wrapper's class.
   * :return: The wrapper.
   */
  static radio(name, value, id, text, className) {
    const wrap = App.element("div", undefined, className);
    const input = App.element("input");
    input.type = "radio";
    input.name = name;
    input.value = value;
    input.id = id;
    const label = App.element("label", text);
    label.htmlFor = id;
    wrap.append(input, label);
    return wrap;
  }

  // ---- Start --------------------------------------------------------------------

  /**
   * Render everything from SiteStore, pick the salon, a bath and the next open day, and
   * connect the form.
   */
  start() {
    this.renderCatalog();
    this.renderFormChoices();
    const today = App.today().date;
    const { earliest, latest } = SiteStore.bookableRange(today);
    this.dateInput.min = earliest;
    this.dateInput.max = latest;
    document.querySelector("#date-hint").textContent =
      `From ${SiteStore.dateLabel(earliest)} to ${SiteStore.dateLabel(latest)}. ` +
      `Closed ${SiteStore.catalog().closedWeekdays.map((day) => `${day}s`).join(" and ")}.`;
    this.dateInput.value = SiteStore.nextOpenDate(today, "salon") ?? earliest;
    this.openSlots(this.picker());
    this.quoteHint.textContent = "Enter your dog's weight to see the price.";
    this.form.addEventListener("input", this.onInput.bind(this));
    this.form.addEventListener("submit", this.onCheckBooking.bind(this));
    document.querySelector("#book-button").addEventListener("click", this.onBook.bind(this));
  }

  // ---- State --------------------------------------------------------------------

  /**
   * Read the page's data and state: today, the catalog, the slots shown in the picker,
   * the latest price, the groom being confirmed and the latest receipt.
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
        earliest: SiteStore.dated(SiteStore.bookableRange(today.date).earliest),
        latest: SiteStore.dated(SiteStore.bookableRange(today.date).latest),
      },
      shownSlots: SiteStore.copy(this.latestSlots),
      latestQuote: SiteStore.copy(this.latestQuote),
      latestCheck: SiteStore.copy(this.latestCheck?.check ?? null),
      latestReceipt: SiteStore.copy(this.latestReceipt),
    };
  }

  // ---- Operations ---------------------------------------------------------------

  /**
   * Join a date and a start time into the store's slot id, such as "2026-12-29T09:00".
   * Anything else passes through, so the store gives its own reason.
   *
   * :param date: "YYYY-MM-DD".
   * :param time: "HH:MM".
   * :return: The slot id.
   */
  static slotIdOf(date, time) {
    return typeof date === "string" && typeof time === "string" ? `${date}T${time}` : "";
  }

  /**
   * Price a groom without showing it, with today's date. The page's own form uses
   * quote, which runs the same rule and shows the price.
   *
   * :param input: {weightLb, coat, service, location}.
   * :return: The store's publicQuote result, or a refusal.
   */
  quoteOnly(input) {
    const { weightLb, coat, service, location } = input ?? {};
    return SiteStore.publicQuote({ today: App.today().date, weightLb, coat, service, location });
  }

  /**
   * List free start times without touching the picker, with today's date, the bookable
   * range and the catalog. Bookings made in this page count.
   *
   * :param input: {service?, location?, date?, days?}.
   * :return: The store's publicSlots result, or a refusal.
   */
  slotsOnly(input) {
    const { service, location, date, days } = input ?? {};
    return this.store.publicSlots({ today: App.today().date, service, location, date, days });
  }

  /**
   * Check a groom without booking it or showing it: the read-only check that book runs
   * first, for a confirmation shown elsewhere.
   *
   * :param input: {service, location, date, time, weightLb, coat, dogName}.
   * :return: The store's checkBooking result, or a refusal.
   */
  previewBooking(input) {
    const { service, location, date, time, weightLb, coat, dogName } = input ?? {};
    return this.store.checkBooking({
      today: App.today().date, slotId: App.slotIdOf(date, time), service, weightLb, coat, location, dogName,
    });
  }

  /**
   * Book a groom from a date and a start time, as the assistant gives them.
   *
   * :param input: {service, location, date, time, weightLb, coat, dogName}.
   * :return: The same as book.
   */
  bookAt(input) {
    const { service, location, date, time, weightLb, coat, dogName } = input ?? {};
    return this.book({ slotId: App.slotIdOf(date, time), service, weightLb, coat, location, dogName });
  }

  /**
   * Price a groom and show it.
   *
   * :param input: {weightLb, coat, service, location}.
   * :return: {ok: true, quote, ...state}, or a refusal.
   */
  quote(input) {
    input = input ?? {};
    const { weightLb, coat, service, location } = input;
    const result = this.store.quote({ weightLb, coat, service, location });
    if (!result.ok) {
      return result;
    }
    const { ok, ...quote } = result;
    this.latestQuote = quote;
    this.renderQuote();
    return { ok: true, quote: SiteStore.copy(quote), ...this.state() };
  }

  /**
   * List start times for a service at a location on a date, and show them in the
   * picker. The chosen time stays chosen while it is still free.
   *
   * :param input: {date, service, location}.
   * :return: {ok: true, slots, ...state}, or a refusal.
   */
  openSlots(input) {
    input = input ?? {};
    const { date, service, location } = input;
    const result = this.store.openSlots({ today: App.today().date, date, service, location });
    if (!result.ok) {
      return result;
    }
    const { ok, ...slots } = result;
    this.latestSlots = slots;
    this.renderPicker(location, service, date);
    this.renderSlots();
    return { ok: true, slots: SiteStore.copy(slots), ...this.state() };
  }

  /**
   * Check a groom without booking it, and show what would be booked.
   *
   * :param input: {slotId, service, weightLb, coat, location, dogName}.
   * :return: {ok: true, booking, ...state}, or a refusal.
   */
  checkBooking(input) {
    input = input ?? {};
    const { slotId, service, weightLb, coat, location, dogName } = input;
    const clean = { slotId, service, weightLb, coat, location, dogName };
    const check = this.store.checkBooking({ today: App.today().date, ...clean });
    if (!check.ok) {
      return check;
    }
    this.latestCheck = { input: SiteStore.copy(clean), check: check };
    this.clearErrors();
    document.querySelector("#review-error").textContent = "";
    this.renderCheck();
    return { ok: true, booking: SiteStore.copy(check), ...this.state() };
  }

  /**
   * Book a groom: the time span is then taken at that location.
   *
   * :param input: {slotId, service, weightLb, coat, location, dogName}.
   * :return: {ok: true, receipt, ...state}, or a refusal.
   */
  book(input) {
    input = input ?? {};
    const { slotId, service, weightLb, coat, location, dogName } = input;
    const receipt = this.store.bookGroom({ today: App.today().date, slotId, service, weightLb, coat, location, dogName });
    if (!receipt.ok) {
      return receipt;
    }
    const { ok, ...details } = receipt;
    this.latestReceipt = details;
    this.latestCheck = null;
    this.clearErrors();
    document.querySelector("#review-error").textContent = "";
    this.renderCheck();
    this.renderReceipt();
    if (this.latestSlots !== null) {
      // Refresh the picker so the booked time shows as taken.
      const shown = this.latestSlots;
      const refreshed = this.store.openSlots({
        today: App.today().date, date: shown.date, service: shown.service.id, location: shown.location.id,
      });
      if (refreshed.ok) {
        const { ok: unused, ...slots } = refreshed;
        this.latestSlots = slots;
        this.renderSlots();
      }
    }
    return { ok: true, receipt: SiteStore.copy(details), ...this.state() };
  }

  // ---- Rendering ----------------------------------------------------------------

  /**
   * Render the price tables, notes and location cards from SiteStore.
   */
  renderCatalog() {
    const catalog = SiteStore.catalog();
    document.querySelector("#size-note").textContent =
      catalog.sizes.map((size) => `${size.name.toLowerCase()} ${size.description}`).join(", ");
    const tables = catalog.services.filter((service) => service.coatSurcharge).map((service) => {
      const scroll = App.element("div", undefined, "table-scroll");
      scroll.setAttribute("role", "region");
      scroll.tabIndex = 0;
      const table = App.element("table", undefined, "rates");
      const caption = App.element("caption");
      caption.id = `caption-${service.id}`;
      caption.append(App.element("span", `${service.name}, ${service.minutes} min`, "caption-title"),
        App.element("span", service.description, "caption-note"));
      scroll.setAttribute("aria-labelledby", caption.id);
      const head = App.element("tr");
      const corner = App.element("th", "Size");
      corner.scope = "col";
      head.append(corner);
      for (const coat of catalog.coats) {
        const th = App.element("th", coat.name);
        th.scope = "col";
        head.append(th);
      }
      const thead = App.element("thead");
      thead.append(head);
      const tbody = App.element("tbody");
      for (const size of catalog.sizes) {
        const row = App.element("tr");
        const th = App.element("th");
        th.scope = "row";
        th.append(App.element("span", size.name, "size-name"), App.element("span", size.description, "size-weight"));
        row.append(th);
        for (const coat of catalog.coats) {
          row.append(App.element("td", service.prices[size.id][coat.id].display));
        }
        tbody.append(row);
      }
      table.append(caption, thead, tbody);
      scroll.append(table);
      return scroll;
    });
    document.querySelector("#price-tables").replaceChildren(...tables);

    const nails = catalog.services.find((service) => !service.coatSurcharge);
    const coats = catalog.coats.filter((coat) => coat.surcharge.cents > 0)
      .map((coat) => `${coat.name.toLowerCase()} +${coat.surcharge.display}`);
    const lodge = catalog.locations.find((place) => place.id === "lodge");
    document.querySelector("#price-notes").replaceChildren(...[
      `${nails.name}: ${nails.flatPrice.display} for any size or coat, ${nails.minutes} min.`,
      `Coat surcharges, included above: ${coats.join(", ")}.`,
      `Grooming at Hudson Paws Lodge adds a ${lodge.visitFee.display} visit fee.`,
      "You pay at the groom.",
    ].map((note) => App.element("li", note)));

    document.querySelector("#location-cards").replaceChildren(...catalog.locations.map((place) => {
      const card = App.element("article", undefined, "card");
      card.append(App.element("h3", place.name), App.element("p", place.address, "hint"));
      const list = App.element("dl", undefined, "details compact");
      App.addDetail(list, "Days", `${place.days[0]} to ${place.days[place.days.length - 1]}`);
      App.addDetail(list, "Hours", place.hours);
      App.addDetail(list, "Visit fee", place.visitFee.cents ? place.visitFee.display : "None");
      card.append(list);
      if (place.id === "lodge") {
        card.append(App.element("p",
          "For dogs boarding at the lodge: we groom on checkout morning, so they go home clean."));
      }
      return card;
    }));
    document.querySelector("#closed-note").textContent =
      `Both are closed ${catalog.closedWeekdays.map((day) => `${day}s`).join(", ")}, ${catalog.closedDates.map((entry) => `${entry.name} (${entry.label})`).join(" and ")}.`;
  }

  /**
   * Render the location toggle, the service choices and the coat list.
   */
  renderFormChoices() {
    document.querySelector("#location-options").replaceChildren(...SiteStore.LOCATIONS.map((place) => {
      const fee = place.visitFeeCents ? ` (+${SiteStore.money(place.visitFeeCents)})` : "";
      const option = App.radio("location", place.id, `location-${place.id}`,
        `${place.id === "salon" ? "At the salon" : "At Hudson Paws Lodge"}${fee}`, "toggle-option");
      option.querySelector("input").checked = place.id === "salon";
      return option;
    }));
    document.querySelector("#service-options").replaceChildren(...SiteStore.SERVICES.map((service) => {
      const option = App.radio("service", service.id, `service-${service.id}`, `${service.name} (${service.minutes} min)`, "check");
      option.querySelector("input").checked = service.id === "bath";
      return option;
    }));
    const coat = document.querySelector("#coat");
    coat.replaceChildren(...SiteStore.COATS.map((entry) => {
      const option = App.element("option",
        entry.surchargeCents ? `${entry.name} (+${SiteStore.money(entry.surchargeCents)})` : entry.name);
      option.value = entry.id;
      return option;
    }));
  }

  /**
   * Show a picker choice in the form, leaving a field the visitor is in alone.
   *
   * :param location: The location id.
   * :param service: The service id.
   * :param date: The date.
   */
  renderPicker(location, service, date) {
    const pick = (selector) => {
      const input = document.querySelector(selector);
      if (input && !input.checked) {
        input.checked = true;
      }
    };
    pick(`#location-${location}`);
    pick(`#service-${service}`);
    if (document.activeElement !== this.dateInput && this.dateInput.value !== date) {
      this.dateInput.value = date;
    }
  }

  /**
   * Render the start times shown in the picker as radio chips; taken ones are disabled.
   */
  renderSlots() {
    const shown = this.latestSlots;
    const chosen = this.form.querySelector('input[name="slotId"]:checked')?.value ?? null;
    const status = document.querySelector("#slots-status");
    if (!shown.open) {
      this.slotBox.replaceChildren();
      status.textContent = `${shown.closedReason}. Choose another date.`;
      return;
    }
    this.slotBox.replaceChildren(...shown.slots.map((slot) => {
      const option = App.radio("slotId", slot.slotId, `slot-${slot.time.replace(":", "")}`,
        `${slot.timeLabel} to ${slot.endLabel}`, slot.available ? "slot" : "slot taken");
      const input = option.querySelector("input");
      input.disabled = !slot.available;
      input.checked = slot.available && slot.slotId === chosen;
      if (!slot.available) {
        option.querySelector("label").append(App.element("span", " (taken)", "visually-hidden"));
      }
      return option;
    }));
    status.textContent = `${shown.location.name}, ${shown.label}, ${shown.hours.label}: ` +
      `${shown.availableCount} of ${shown.slots.length} ${shown.service.name.toLowerCase()} times free.`;
  }

  /**
   * Show the latest price, or nothing.
   */
  renderQuote() {
    const quote = this.latestQuote;
    if (quote === null) {
      this.quoteBody.replaceChildren();
      return;
    }
    this.quoteHint.textContent = "";
    const size = SiteStore.SIZES.find((entry) => entry.id === quote.size);
    const intro = App.element("p",
      `${quote.service.name} for a ${size.name.toLowerCase()} dog (${quote.coat.name.toLowerCase()}), ` +
      `${quote.minutes} minutes, ${quote.location.where}.`, "quote-dates");
    const lines = App.element("dl", undefined, "lines");
    for (const line of quote.lines) {
      App.addDetail(lines, line.label, line.amount);
    }
    const totals = App.element("dl", undefined, "lines totals");
    App.addDetail(totals, "Total, paid at the groom", quote.total);
    this.quoteBody.replaceChildren(intro, lines, totals);
  }

  /**
   * Show the groom being confirmed, or hide the panel.
   */
  renderCheck() {
    const pending = this.latestCheck;
    if (pending === null) {
      this.reviewPanel.hidden = true;
      return;
    }
    const check = pending.check;
    const list = document.querySelector("#review-details");
    list.replaceChildren();
    App.addDetail(list, "Dog", check.dogName);
    App.addDetail(list, "Service", check.quote.service.name);
    App.addDetail(list, "Coat", check.quote.coat.name);
    App.addDetail(list, "Where", `${check.quote.location.name}, ${check.quote.location.address}`);
    App.addDetail(list, "When", `${check.slot.label}, ${check.slot.timeLabel} to ${check.slot.endLabel}`);
    App.addDetail(list, "Total", `${check.quote.total}, paid at the groom`);
    document.querySelector("#review-note").textContent = SiteStore.BUSINESS.demoNotice;
    this.reviewPanel.hidden = false;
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
    App.addDetail(list, "Dog", receipt.dogName);
    App.addDetail(list, "Service", receipt.service.name);
    App.addDetail(list, "Coat", receipt.coat.name);
    App.addDetail(list, "Where", `${receipt.location.name}, ${receipt.location.address}`);
    App.addDetail(list, "When", `${receipt.slot.label}, ${receipt.slot.timeLabel} to ${receipt.slot.endLabel}`);
    App.addDetail(list, "Total", `${receipt.total}, paid at the groom`);
    document.querySelector("#receipt-note").textContent = `Status: ${receipt.status}. ${receipt.notice}`;
    this.receiptPanel.hidden = false;
  }

  /**
   * Show a refusal's message next to the field it is about.
   *
   * :param field: The refusal's field name.
   * :param reason: The message.
   * :return: The element to focus, or null.
   */
  showFieldError(field, reason) {
    const ids = { dogName: "dog-name", weightLb: "weight", coat: "coat", date: "date", service: "service", slotId: "slots" };
    const id = ids[field];
    if (!id) {
      return null;
    }
    const errorId = field === "slotId" ? "slotId-error" : `${id}-error`;
    document.querySelector(`#${errorId}`).textContent = reason;
    const target = document.querySelector(`#${id}`);
    if (target.tagName === "FIELDSET") {
      return target.querySelector("input:not(:disabled)") ?? this.dateInput;
    }
    target.setAttribute("aria-invalid", "true");
    return target;
  }

  /**
   * Remove every field message on the form.
   */
  clearErrors() {
    for (const error of this.form.querySelectorAll(".field-error")) {
      error.textContent = "";
    }
    for (const input of this.form.querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
    }
  }

  // ---- The page's own handlers --------------------------------------------------

  /**
   * Read the picker: date, service and location.
   *
   * :return: {date, service, location}.
   */
  picker() {
    return {
      date: this.dateInput.value,
      service: this.form.querySelector('input[name="service"]:checked')?.value ?? "",
      location: this.form.querySelector('input[name="location"]:checked')?.value ?? "",
    };
  }

  /**
   * Read the whole booking form.
   *
   * :return: {slotId, service, weightLb, coat, location, dogName}.
   */
  bookingInput() {
    const weight = document.querySelector("#weight").value;
    const { service, location } = this.picker();
    return {
      slotId: this.form.querySelector('input[name="slotId"]:checked')?.value ?? "",
      service: service,
      weightLb: weight === "" ? null : Number(weight),
      coat: document.querySelector("#coat").value,
      location: location,
      dogName: document.querySelector("#dog-name").value,
    };
  }

  /**
   * Handle any change in the form: clear that field's message, refresh the times when
   * the location, service or date changed, refresh the price, and drop a shown
   * confirmation, which no longer matches.
   *
   * :param event: The input event.
   */
  onInput(event) {
    const target = event.target;
    target.removeAttribute("aria-invalid");
    const errorFor = { "dog-name": "dog-name-error", weight: "weight-error", coat: "coat-error", date: "date-error" };
    if (errorFor[target.id]) {
      document.querySelector(`#${errorFor[target.id]}`).textContent = "";
    }
    if (target.name === "slotId" || target.name === "service" || target.name === "location") {
      document.querySelector("#slotId-error").textContent = "";
      document.querySelector("#service-error").textContent = "";
    }
    if (target.id === "weight") {
      const size = SiteStore.sizeFor(target.value === "" ? null : Number(target.value));
      document.querySelector("#weight-hint").textContent = size.ok ? `${size.name} (${size.description})` : "";
    }
    if (["location", "service"].includes(target.name) || target.id === "date") {
      const result = this.openSlots(this.picker());
      if (!result.ok) {
        this.slotBox.replaceChildren();
        document.querySelector("#slots-status").textContent = result.reason;
      }
    }
    const input = this.bookingInput();
    const quoted = this.quote(input);
    if (!quoted.ok) {
      this.latestQuote = null;
      this.renderQuote();
      this.quoteHint.textContent = `To see the price: ${quoted.reason}`;
    }
    if (this.latestCheck !== null) {
      this.latestCheck = null;
      this.renderCheck();
    }
    document.querySelector("#book-status").textContent = "";
  }

  /**
   * Handle Check booking: show the confirmation or the message on the field to fix.
   *
   * :param event: The submit event.
   */
  onCheckBooking(event) {
    event.preventDefault();
    this.clearErrors();
    const result = this.checkBooking(this.bookingInput());
    if (!result.ok) {
      document.querySelector("#book-status").textContent = result.reason;
      this.showFieldError(result.field, result.reason)?.focus();
      return;
    }
    document.querySelector("#book-status").textContent = "Check the details below, then book.";
    this.reviewPanel.focus();
  }

  /**
   * Handle Book groom: book exactly what the confirmation shows. Then clear the dog's
   * details and move focus to the receipt.
   */
  onBook() {
    if (this.latestCheck === null) {
      return;
    }
    const result = this.book(this.latestCheck.input);
    if (!result.ok) {
      document.querySelector("#review-error").textContent = result.reason;
      this.showFieldError(result.field, result.reason);
      return;
    }
    for (const id of ["#dog-name", "#weight"]) {
      document.querySelector(id).value = "";
    }
    document.querySelector("#weight-hint").textContent = "";
    this.latestQuote = null;
    this.renderQuote();
    this.quoteHint.textContent = "Booked. Enter another dog to book again.";
    document.querySelector("#book-status").textContent = "";
    this.receiptPanel.focus();
  }
}

// Start only on the site's page, so tests and other modules can import this file.
if (typeof document !== "undefined" && document.querySelector("#booking-form")) {
  App.page = new App();
  App.page.start();
}

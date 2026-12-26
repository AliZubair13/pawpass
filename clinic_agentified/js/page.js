// Riverside Animal Clinic's page: services and prices, the appointment calendar, the
// private vaccine check, the booking form and the receipt. Every rule comes from
// SiteStore. The page's own forms and buttons call the same methods on App.page that the
// assistant calls through site-actions.js, so both follow one set of rules.

import { SiteStore } from "./site-store.js";

/**
 * Runs the Riverside Animal Clinic page and keeps its state in page memory.
 *
 * One instance, App.page, exists per page. Its read-only operations (openSlots,
 * vaccineStatus, previewBooking) change nothing on the page. Its other operations
 * (lookupRecord, checkVaccines, checkBooking, book) check their whole input first, refuse by returning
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
   * Days shown in the appointment calendar, starting tomorrow.
   */
  static CALENDAR_DAYS = 14;

  /**
   * Find the page's elements and start with no check, pending booking or receipt.
   */
  constructor() {
    this.store = new SiteStore({ seed: Date.now() % 2147483647 });
    // The latest vaccine check's minimal answer, or null.
    this.latestVaccineCheck = null;
    // The latest passed booking check and the input it checked, or null.
    this.latestBookingCheck = null;
    this.latestReceipt = null;
    this.checkForm = document.querySelector("#check-form");
    this.bookingForm = document.querySelector("#booking-form");
    this.slotSelect = document.querySelector("#slot");
    this.checkResult = document.querySelector("#check-result");
    this.reviewPanel = document.querySelector("#book-review");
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
   * Find a vaccine's display name.
   *
   * :param id: The vaccine id.
   * :return: The name, such as "DHPP".
   */
  static vaccineName(id) {
    return SiteStore.findVaccine(id)?.name ?? id;
  }

  // ---- Start --------------------------------------------------------------------

  /**
   * Render everything from SiteStore and connect the forms.
   */
  start() {
    this.renderCatalog();
    this.renderVaccineOptions("check", true);
    this.renderVaccineOptions("book", false);
    this.renderSlots();
    const tomorrow = SiteStore.bookableRange(App.today().date).earliest;
    document.querySelector("#check-valid-through").min = App.today().date;
    document.querySelector("#check-valid-through").value = tomorrow;
    this.checkForm.addEventListener("submit", this.onCheck.bind(this));
    this.checkForm.addEventListener("input", this.onInput.bind(this));
    this.bookingForm.addEventListener("submit", this.onCheckBooking.bind(this));
    this.bookingForm.addEventListener("input", this.onBookingInput.bind(this));
    document.querySelector("#calendar").addEventListener("click", this.onPickSlot.bind(this));
    document.querySelector("#book-button").addEventListener("click", this.onBook.bind(this));
    document.querySelector("#check-result-list").addEventListener("click", this.onBookBooster.bind(this));
  }

  // ---- State --------------------------------------------------------------------

  /**
   * Read the page's data and state: today, the catalog, 14 days of appointment times,
   * the latest vaccine check, the booking being confirmed and the latest receipt. It
   * holds no pet records.
   *
   * :return: The state as plain JSON, with copies rather than live objects.
   */
  state() {
    const today = App.today();
    return {
      today: today,
      notice: SiteStore.BUSINESS.demoNotice,
      catalog: SiteStore.catalog(),
      slots: this.slotSummary(today.date),
      latestVaccineCheck: SiteStore.copy(this.latestVaccineCheck),
      latestBookingCheck: SiteStore.copy(this.latestBookingCheck?.check ?? null),
      latestReceipt: SiteStore.copy(this.latestReceipt),
    };
  }

  /**
   * Summarize appointment times for the next 14 days.
   *
   * :param today: Today's date.
   * :return: {from, to, availableCount, days: [{date, label, open, closedReason, hours, available}]}.
   */
  slotSummary(today) {
    const result = this.store.openSlots({ today: today, days: App.CALENDAR_DAYS });
    return {
      from: result.from,
      to: result.to,
      availableCount: result.availableCount,
      days: result.days.map((day) => ({
        date: day.date,
        label: day.label,
        open: day.open,
        closedReason: day.closedReason,
        hours: day.hours?.label ?? null,
        available: day.slots.filter((slot) => slot.available).map((slot) => ({ slotId: slot.slotId, time: slot.timeLabel })),
      })),
    };
  }

  // ---- Operations ---------------------------------------------------------------

  /**
   * List free appointment times with the clinic's prices, hours and closed dates, from
   * today's date. Changes nothing on the page.
   *
   * :param input.fromDate: The first day to list; tomorrow when left out.
   * :param input.days: How many days to list, 7 by default.
   * :param input.before: The last day for the short list of earliest free slots.
   * :param input.limit: How many slots the short list holds, 6 by default.
   * :return: The store's publicSlots result, or a refusal.
   */
  openSlots(input) {
    const { fromDate, days, before, limit } = input ?? {};
    return this.store.publicSlots({ today: App.today().date, fromDate: fromDate, days: days, before: before, limit: limit });
  }

  /**
   * Check whether vaccines are valid through a date, without showing the answer on the
   * page. The page's own form uses checkVaccines, which runs the same rule and shows it.
   *
   * :param input: {petId, ownerLastName, vaccines, validThrough}.
   * :return: {ok: true, validThrough, vaccines: [{name, valid, expires}]}, or a refusal.
   */
  vaccineStatus(input) {
    const { petId, ownerLastName, vaccines, validThrough } = input ?? {};
    return this.store.vaccineStatus({ petId, ownerLastName, vaccines, validThrough, today: App.today().date });
  }

  /**
   * Check a booster booking without making it or showing it: the read-only check that
   * book runs first, for a confirmation shown elsewhere.
   *
   * :param input: {slotId, petId, ownerLastName, vaccines}.
   * :return: The store's checkBooking result, or a refusal.
   */
  previewBooking(input) {
    const { slotId, petId, ownerLastName, vaccines } = input ?? {};
    return this.store.checkBooking({ today: App.today().date, slotId, petId, ownerLastName, vaccines });
  }

  /**
   * Look up a pet's record for its owner: both the pet ID and last name must match.
   *
   * :param input: {petId, ownerLastName}.
   * :return: {ok: true, pet}, or the one generic refusal.
   */
  lookupRecord(input) {
    input = input ?? {};
    return this.store.lookupRecord(input);
  }

  /**
   * Check whether vaccines are valid through a date, and show the minimal answer.
   *
   * :param input.petId: The pet ID.
   * :param input.ownerLastName: The owner's last name.
   * :param input.vaccines: Vaccine ids, such as ["bordetella"].
   * :param input.validThrough: "YYYY-MM-DD".
   * :return: {ok: true, check: {validThrough, vaccines: [{name, valid, expires}]}, ...state},
   *   or a refusal.
   */
  checkVaccines(input) {
    input = input ?? {};
    const result = this.store.vaccineStatus({ ...input, today: App.today().date });
    if (!result.ok) {
      return result;
    }
    const { ok, ...check } = result;
    this.latestVaccineCheck = check;
    this.clearErrors(this.checkForm);
    this.renderVaccineCheck();
    return { ok: true, check: SiteStore.copy(check), ...this.state() };
  }

  /**
   * Check a booster booking without making it, and show what would be booked.
   *
   * :param input: {slotId, petId, ownerLastName, vaccines}.
   * :return: {ok: true, booking, ...state}, or a refusal.
   */
  checkBooking(input) {
    input = input ?? {};
    const { slotId, petId, ownerLastName, vaccines } = input;
    const clean = { slotId, petId, ownerLastName, vaccines };
    const check = this.previewBooking(clean);
    if (!check.ok) {
      return check;
    }
    this.latestBookingCheck = { input: SiteStore.copy(clean), check: check };
    this.clearErrors(this.bookingForm);
    document.querySelector("#book-review-error").textContent = "";
    this.renderBookingCheck();
    return { ok: true, booking: SiteStore.copy(check), ...this.state() };
  }

  /**
   * Book a booster appointment: the slot is taken and the vaccines count as renewed for
   * a year from the appointment date. Calls checkBooking's rules first.
   *
   * :param input: {slotId, petId, ownerLastName, vaccines}.
   * :return: {ok: true, receipt, ...state}, or a refusal.
   */
  book(input) {
    input = input ?? {};
    const { slotId, petId, ownerLastName, vaccines } = input;
    const receipt = this.store.bookAppointment({ today: App.today().date, slotId, petId, ownerLastName, vaccines });
    if (!receipt.ok) {
      return receipt;
    }
    const { ok, ...details } = receipt;
    this.latestReceipt = details;
    this.latestBookingCheck = null;
    this.clearErrors(this.bookingForm);
    document.querySelector("#book-review-error").textContent = "";
    this.renderBookingCheck();
    this.renderReceipt();
    this.renderSlots();
    return { ok: true, receipt: SiteStore.copy(details), ...this.state() };
  }

  // ---- Rendering ----------------------------------------------------------------

  /**
   * Render prices, hours, closed dates and the Try it list from SiteStore.
   */
  renderCatalog() {
    const catalog = SiteStore.catalog();
    document.querySelector("#services-intro").textContent =
      `Each booster visit takes ${catalog.appointmentMinutes} minutes and renews the vaccine for ` +
      `${catalog.renewalYears} year from the visit. You pay at the visit.`;
    document.querySelector("#prices-body").replaceChildren(...catalog.vaccines.map((vaccine) => {
      const row = App.element("tr");
      const head = App.element("th", vaccine.name);
      head.scope = "row";
      row.append(head, App.element("td", vaccine.protects, "protects"), App.element("td", vaccine.price.display, "price"));
      return row;
    }));
    const hours = document.querySelector("#hours");
    hours.replaceChildren();
    for (const day of catalog.hours) {
      App.addDetail(hours, day.day, day.lastSlot ? `${day.label} (last appointment ${day.lastSlot})` : day.label);
    }
    document.querySelector("#closed-dates").replaceChildren(
      ...catalog.closedDates.map((entry) => App.element("li", `${entry.name}, ${entry.label}`)));
    document.querySelector("#footer-address").textContent = catalog.address;
    document.querySelector("#footer-walk-ins").textContent = catalog.walkIns;
    document.querySelector("#booking-rules").textContent =
      `Appointments can be booked from tomorrow up to ${catalog.maxAdvanceDays} days ahead.`;
    document.querySelector("#try-it-list").replaceChildren(...catalog.tryIt.map((pet) => {
      const item = App.element("li");
      item.append(App.element("code", pet.petId), " with last name ", App.element("strong", pet.ownerLastName));
      return item;
    }));
  }

  /**
   * Render a form's vaccine checkboxes.
   *
   * :param prefix: "check" or "book".
   * :param checked: Whether they start checked.
   */
  renderVaccineOptions(prefix, checked) {
    const box = document.querySelector(`#${prefix}-vaccine-options`);
    box.replaceChildren(...SiteStore.VACCINES.map((vaccine) => {
      const wrap = App.element("div", undefined, "check");
      const input = App.element("input");
      input.type = "checkbox";
      input.id = `${prefix}-vaccine-${vaccine.id}`;
      input.value = vaccine.id;
      input.checked = checked;
      const label = App.element("label", prefix === "book"
        ? `${vaccine.name} (${SiteStore.money(vaccine.priceCents)})` : vaccine.name);
      label.htmlFor = input.id;
      wrap.append(input, label);
      return wrap;
    }));
  }

  /**
   * Render the calendar and the booking form's time list from the store. The chosen
   * time stays chosen while it is still free.
   */
  renderSlots() {
    const summary = this.store.openSlots({ today: App.today().date, days: App.CALENDAR_DAYS });
    const days = summary.days.map((day) => {
      const item = App.element("li", undefined, day.open ? "day" : "day closed");
      const head = App.element("div", undefined, "day-head");
      head.append(App.element("h3", day.label.replace(/, \d{4}$/, "")),
        App.element("span", day.open ? day.hours.label : day.closedReason, "day-hours"));
      item.append(head);
      if (day.open) {
        const list = App.element("ul", undefined, "slot-list");
        for (const slot of day.slots) {
          const entry = App.element("li");
          if (slot.available) {
            const button = App.element("button", slot.timeLabel, "slot");
            button.type = "button";
            button.dataset.slot = slot.slotId;
            button.setAttribute("aria-label", `Choose ${day.label} at ${slot.timeLabel}`);
            entry.append(button);
          } else {
            const taken = App.element("span", slot.timeLabel, "slot taken");
            taken.append(App.element("span", " (taken)", "visually-hidden"));
            entry.append(taken);
          }
          list.append(entry);
        }
        item.append(list);
      }
      return item;
    });
    document.querySelector("#calendar").replaceChildren(...days);
    document.querySelector("#calendar-intro").textContent =
      `${summary.availableCount} open times from ${summary.from.label} to ${summary.to.label}. ` +
      "Pick one to fill in the booking form.";

    const chosen = this.slotSelect.value;
    const options = [App.element("option", "Choose a time")];
    options[0].value = "";
    for (const day of summary.days) {
      const free = day.slots.filter((slot) => slot.available);
      if (free.length === 0) {
        continue;
      }
      const group = App.element("optgroup");
      group.label = day.label;
      for (const slot of free) {
        const option = App.element("option", `${day.label.replace(/, \d{4}$/, "")}, ${slot.timeLabel}`);
        option.value = slot.slotId;
        group.append(option);
      }
      options.push(group);
    }
    this.slotSelect.replaceChildren(...options);
    this.slotSelect.value = chosen;
    if (this.slotSelect.value !== chosen) {
      this.slotSelect.value = "";
    }
  }

  /**
   * Show the latest vaccine check's minimal answer.
   */
  renderVaccineCheck() {
    const check = this.latestVaccineCheck;
    if (check === null) {
      this.checkResult.hidden = true;
      return;
    }
    const lapsed = check.vaccines.filter((entry) => !entry.valid);
    document.querySelector("#check-result-heading").textContent = lapsed.length === 0
      ? `All clear through ${check.validThrough.label}`
      : `${lapsed.length} of ${check.vaccines.length} need a booster before ${check.validThrough.label}`;
    document.querySelector("#check-result-list").replaceChildren(...check.vaccines.map((entry) => {
      const item = App.element("li", undefined, entry.valid ? "status-item ok" : "status-item bad");
      item.append(App.element("span", entry.valid ? "✓" : "✕", "status-icon"),
        App.element("strong", App.vaccineName(entry.name)),
        App.element("span", entry.valid ? " valid" : " not valid", "status-word"),
        App.element("span", `, expires ${entry.expires.label}`));
      if (!entry.valid) {
        const button = App.element("button", "Book a booster", "button-link");
        button.type = "button";
        button.dataset.booster = entry.name;
        item.append(" ", button);
      }
      return item;
    }));
    this.checkResult.classList.toggle("has-lapsed", lapsed.length > 0);
    this.checkResult.hidden = false;
  }

  /**
   * Show the booking being confirmed, or hide the panel.
   */
  renderBookingCheck() {
    const pending = this.latestBookingCheck;
    if (pending === null) {
      this.reviewPanel.hidden = true;
      return;
    }
    const check = pending.check;
    const list = document.querySelector("#book-review-details");
    list.replaceChildren();
    App.addDetail(list, "When", `${check.slot.dateLabel} at ${check.slot.timeLabel} (${check.slot.durationMinutes} minutes)`);
    App.addDetail(list, "Pet", check.pet.name);
    App.addDetail(list, "Vaccines", check.vaccines.map((item) => `${item.displayName} ${item.price}`).join(", "));
    App.addDetail(list, "Total", `${check.total}, paid at the visit`);
    App.addDetail(list, "Renews through", check.renewsThrough.label);
    document.querySelector("#book-note").textContent = SiteStore.BUSINESS.demoNotice;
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
    App.addDetail(list, "When", `${receipt.slot.dateLabel} at ${receipt.slot.timeLabel}`);
    App.addDetail(list, "Pet", receipt.pet.name);
    const vaccines = App.element("ul", undefined, "plain-list");
    for (const item of receipt.vaccines) {
      vaccines.append(App.element("li", `${item.displayName} ${item.price}, renewed through ${item.renewedThrough.label}`));
    }
    App.addDetail(list, "Vaccines", vaccines);
    App.addDetail(list, "Total", `${receipt.total}, paid at the visit`);
    document.querySelector("#receipt-note").textContent = `Status: ${receipt.status}. ${receipt.notice}`;
    this.receiptPanel.hidden = false;
  }

  /**
   * Show a refusal's message next to the field it is about.
   *
   * :param prefix: "check" or "book", the form the refusal came from.
   * :param field: The refusal's field name.
   * :param reason: The message.
   * :return: The element to focus, or null.
   */
  showFieldError(prefix, field, reason) {
    const ids = {
      petId: `${prefix}-pet-id`,
      ownerLastName: `${prefix}-last-name`,
      vaccines: `${prefix}-vaccines`,
      validThrough: "check-valid-through",
      slotId: "slot",
    };
    const id = ids[field];
    const target = id ? document.querySelector(`#${id}`) : null;
    if (!target) {
      return null;
    }
    document.querySelector(`#${id}-error`).textContent = reason;
    if (target.tagName === "FIELDSET") {
      return target.querySelector("input");
    }
    target.setAttribute("aria-invalid", "true");
    return target;
  }

  /**
   * Remove every field message on a form.
   *
   * :param form: The form.
   */
  clearErrors(form) {
    for (const error of form.querySelectorAll(".field-error")) {
      error.textContent = "";
    }
    for (const input of form.querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
    }
  }

  // ---- The page's own handlers --------------------------------------------------

  /**
   * Read the checked vaccine ids of a form.
   *
   * :param prefix: "check" or "book".
   * :return: The ids.
   */
  static checkedVaccines(prefix) {
    return [...document.querySelectorAll(`#${prefix}-vaccine-options input:checked`)].map((input) => input.value);
  }

  /**
   * Read the booking form.
   *
   * :return: {slotId, petId, ownerLastName, vaccines}.
   */
  bookingInput() {
    return {
      slotId: this.slotSelect.value,
      petId: document.querySelector("#book-pet-id").value,
      ownerLastName: document.querySelector("#book-last-name").value,
      vaccines: App.checkedVaccines("book"),
    };
  }

  /**
   * Clear a field's message as soon as the visitor edits it.
   *
   * :param event: The input event.
   */
  onInput(event) {
    const target = event.target;
    const id = target.closest("fieldset.subgroup")?.id ?? target.id;
    const error = document.querySelector(`#${id}-error`);
    if (error) {
      error.textContent = "";
    }
    target.removeAttribute("aria-invalid");
  }

  /**
   * Any change to the booking form means the shown confirmation no longer applies.
   *
   * :param event: The input event.
   */
  onBookingInput(event) {
    this.onInput(event);
    if (this.latestBookingCheck !== null) {
      this.latestBookingCheck = null;
      this.renderBookingCheck();
    }
    document.querySelector("#book-status").textContent = "";
  }

  /**
   * Handle the vaccine check form, and move focus to the answer or the field to fix.
   *
   * :param event: The submit event.
   */
  onCheck(event) {
    event.preventDefault();
    this.clearErrors(this.checkForm);
    const result = this.checkVaccines({
      petId: document.querySelector("#check-pet-id").value,
      ownerLastName: document.querySelector("#check-last-name").value,
      vaccines: App.checkedVaccines("check"),
      validThrough: document.querySelector("#check-valid-through").value,
    });
    if (!result.ok) {
      this.latestVaccineCheck = null;
      this.renderVaccineCheck();
      this.showFieldError("check", result.field, result.reason)?.focus();
      return;
    }
    this.checkResult.focus();
  }

  /**
   * Handle a Book a booster button in the check result: copy the pet into the booking
   * form, tick that vaccine and move focus to the time list.
   *
   * :param event: The click event.
   */
  onBookBooster(event) {
    const button = event.target.closest("[data-booster]");
    if (!button) {
      return;
    }
    document.querySelector("#book-pet-id").value = document.querySelector("#check-pet-id").value;
    document.querySelector("#book-last-name").value = document.querySelector("#check-last-name").value;
    for (const input of document.querySelectorAll("#book-vaccine-options input")) {
      input.checked = input.value === button.dataset.booster;
    }
    this.latestBookingCheck = null;
    this.renderBookingCheck();
    this.slotSelect.focus();
  }

  /**
   * Handle a time in the calendar: choose it in the booking form and focus the form.
   *
   * :param event: The click event.
   */
  onPickSlot(event) {
    const button = event.target.closest("[data-slot]");
    if (!button) {
      return;
    }
    this.slotSelect.value = button.dataset.slot;
    this.slotSelect.dispatchEvent(new Event("input", { bubbles: true }));
    this.slotSelect.focus();
  }

  /**
   * Handle Check booking: show the confirmation or the message on the field to fix.
   *
   * :param event: The submit event.
   */
  onCheckBooking(event) {
    event.preventDefault();
    this.clearErrors(this.bookingForm);
    const result = this.checkBooking(this.bookingInput());
    if (!result.ok) {
      document.querySelector("#book-status").textContent = result.reason;
      this.showFieldError("book", result.field, result.reason)?.focus();
      return;
    }
    document.querySelector("#book-status").textContent = "Check the details below, then book.";
    this.reviewPanel.focus();
  }

  /**
   * Handle Book appointment: book exactly what the confirmation shows. Then reset the
   * form and move focus to the receipt.
   */
  onBook() {
    if (this.latestBookingCheck === null) {
      return;
    }
    const result = this.book(this.latestBookingCheck.input);
    if (!result.ok) {
      document.querySelector("#book-review-error").textContent = result.reason;
      this.showFieldError("book", result.field, result.reason);
      return;
    }
    this.bookingForm.reset();
    document.querySelector("#book-status").textContent = "";
    this.receiptPanel.focus();
  }
}

// Start only on the site's page, so tests and other modules can import this file.
if (typeof document !== "undefined" && document.querySelector("#check-form")) {
  App.page = new App();
  App.page.start();
}

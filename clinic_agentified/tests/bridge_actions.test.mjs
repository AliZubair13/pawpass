// Checks what Riverside Animal Clinic shares with other agent sites through its action
// bridge (bridge/bridge-actions.js): open_slots for every site, and two writes for Hudson
// Paws Lodge that open the clinic's own window, where the owner types the pet ID and last
// name. The calling chat gets back only status, dates and a reference.
// These tests use the real site code with DOM stand-ins. They call no LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SiteHarness } from "./site_harness.mjs";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";

const { registerActions } = await import("../bridge/bridge-actions.js");
const { SiteStore, App } = SiteHarness;

/**
 * Drives the bridge's actions and the clinic's window.
 */
class BridgeActionsTest {
  /**
   * The lodge, hosted and on this machine: the only sites that may make the writes.
   */
  static LODGE = ["https://pawpass-lodge-clns.pages.dev", "http://127.0.0.1:8080"];

  /**
   * Every string from the demo records that must never reach another site's chat.
   */
  static PRIVATE = [].concat(...Object.values(SiteHarness.PRIVATE), ...Object.keys(SiteHarness.PRIVATE));

  /**
   * List the bridge's actions by name.
   *
   * :return: A map of name to definition.
   */
  static async shared() {
    const definitions = [];
    await registerActions({register: definitions.push.bind(definitions)});
    return new Map(definitions.map((definition) => [definition.name, definition]));
  }

  /**
   * Today as the bridge and its windows see it: the real clock.
   *
   * :return: "YYYY-MM-DD".
   */
  static today() {
    return SiteStore.dateOf(new Date());
  }

  /**
   * Run a write's execute in a fresh window document, as the bridge's window would.
   *
   * :param definition: The bridge action.
   * :param args: Its arguments.
   * :return: {result, page}: the execute result (a promise once the form shows) and the
   *   window's document.
   */
  static openWindow(definition, args) {
    const page = new StubDocument();
    page.head = new StubElement("head");
    globalThis.document = page;
    try {
      const result = definition.execute(args, {callerOrigin: "http://127.0.0.1:8080"});
      return {result, page};
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
  }

  /**
   * The test page's document, put back after each window.
   */
  static pageDocument = globalThis.document;

  /**
   * Find every descendant with a tag.
   *
   * :param root: An element.
   * :param tag: The tag name.
   * :return: The matches, depth first.
   */
  static find(root, tag) {
    return root.querySelectorAll(tag);
  }

  /**
   * Fill the window's two fields and press its confirm button.
   *
   * :param page: The window's document.
   * :param petId: What the owner types as the pet ID.
   * :param ownerLastName: What the owner types as the last name.
   */
  static submit(page, petId, ownerLastName) {
    const inputs = BridgeActionsTest.find(page.body, "input");
    assert.deepEqual(inputs.map((input) => input.name), ["petId", "ownerLastName"]);
    inputs[0].value = petId;
    inputs[1].value = ownerLastName;
    BridgeActionsTest.find(page.body, "form")[0].dispatch("submit", {preventDefault: SiteHarness.ignore});
  }

  /**
   * Read the text of every element in the window, for checks of what it shows.
   *
   * :param root: An element.
   * :return: The texts, joined.
   */
  static text(root) {
    const parts = [root.textContent];
    for (const child of root.children) {
      parts.push(child instanceof StubElement ? BridgeActionsTest.text(child) : String(child));
    }
    return parts.join(" ");
  }

  /**
   * Tell whether a promise has settled yet.
   *
   * :param promise: The promise.
   * :return: A promise of true when it has settled.
   */
  static async settled(promise) {
    const marker = Symbol("pending");
    return (await Promise.race([promise, Promise.resolve(marker)])) !== marker;
  }

  /**
   * The free slots a fresh store gives today, as the window sees them.
   *
   * :return: [{slotId, date}].
   */
  static freshFreeSlots() {
    const listing = new SiteStore().publicSlots({today: BridgeActionsTest.today(), days: 14});
    return listing.days.flatMap((day) => day.available.map((slot) => ({slotId: slot.slotId, date: day.date})));
  }

  /**
   * The bridge shares open_slots with every site, and the two writes with the lodge only,
   * each in agentTools. The bridge imports no page code.
   */
  static async testWhatIsShared() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    assert.equal(bridge.actions.module, "./bridge-actions.js");
    const shared = await BridgeActionsTest.shared();
    assert.deepEqual([...shared.keys()], ["open_slots", "share_vaccine_status", "reserve_booster"]);
    const read = shared.get("open_slots");
    assert.deepEqual([read.effect, read.availability, read.callerOrigins], ["read", "bridge", ["*"]]);
    for (const name of ["share_vaccine_status", "reserve_booster"]) {
      const write = shared.get(name);
      assert.deepEqual([write.effect, write.availability, write.confirmsInWindow], ["irreversible", "bridge", true]);
      assert.deepEqual(write.callerOrigins, BridgeActionsTest.LODGE);
      assert.ok(write.description.includes("never ask for them or repeat them"), `${name} does not say to keep the pet's details out of the chat.`);
    }
    for (const name of shared.keys()) {
      assert.ok(manifest.actions.agentTools.includes(name));
    }
    assert.deepEqual(Object.keys(shared.get("share_vaccine_status").inputSchema.properties), ["vaccines", "validThrough"]);
    assert.deepEqual(Object.keys(shared.get("reserve_booster").inputSchema.properties), ["date", "time", "slotId", "vaccine"]);
    for (const file of ["bridge-actions.js", "clinic-window.js", "vaccine-status-window.js", "booster-window.js"]) {
      const source = await readFile(new URL(`../bridge/${file}`, import.meta.url), "utf8");
      const imports = source.split("\n").filter((line) => line.startsWith("import "));
      assert.ok(imports.length > 0 && !imports.some((line) => line.includes("page.js")), `bridge/${file} imports the page script.`);
    }
  }

  /**
   * The shared open_slots has the page's description and input, and gives what a fresh
   * page gives for the same day: no booking made on one page shows on another.
   */
  static async testOpenSlotsMatchesAFreshPage() {
    const registry = await SiteHarness.registry();
    const page = registry.catalog(SiteHarness.scope()).find((entry) => entry.name === "open_slots");
    const read = (await BridgeActionsTest.shared()).get("open_slots");
    assert.equal(read.description, page.description);
    assert.deepEqual(read.inputSchema, page.inputSchema);
    const saved = App.fixedNow;
    App.fixedNow = null;
    try {
      for (const args of [{}, {days: 3}, {fromDate: SiteStore.addDays(BridgeActionsTest.today(), 2), days: 5}]) {
        const fromBridge = read.execute(args);
        assert.equal(fromBridge.ok, true, fromBridge.reason);
        assert.deepEqual(fromBridge, new SiteStore().publicSlots({today: BridgeActionsTest.today(), ...args}));
        assert.equal(fromBridge.today.date, App.today().date);
        BridgeActionsTest.assertNothingPrivate(fromBridge, "open_slots");
      }
    } finally {
      App.fixedNow = saved;
    }
  }

  /**
   * Check that a result holds nothing from the demo pet records.
   *
   * :param result: Any JSON data.
   * :param what: What it is, for the message.
   */
  static assertNothingPrivate(result, what) {
    SiteHarness.assertHoldsNone(result, BridgeActionsTest.PRIVATE, what);
    assert.ok(!JSON.stringify(result).includes("tryIt"), `${what} lists the demo pets.`);
  }

  /**
   * share_vaccine_status refuses a request the clinic would refuse before any window.
   */
  static async testStatusRefusesBeforeAWindow() {
    const write = (await BridgeActionsTest.shared()).get("share_vaccine_status");
    for (const args of [
      {vaccines: [], validThrough: "2027-01-08"},
      {vaccines: ["rabies", "rabies"], validThrough: "2027-01-08"},
      {vaccines: ["flu"], validThrough: "2027-01-08"},
      {vaccines: ["rabies"], validThrough: "2027-02-30"},
      {vaccines: ["bordetella"], validThrough: "2025-02-16"},
      {vaccines: ["bordetella"], validThrough: SiteStore.addDays(BridgeActionsTest.today(), -1)},
    ]) {
      const { result, page } = BridgeActionsTest.openWindow(write, args);
      assert.equal(result.ok, false, JSON.stringify(args));
      assert.ok(result.reason);
      assert.equal(page.body.children.length, 0, "A window opened for a refused request.");
    }
    // A wrong year, such as 2025 for a stay that ends in 2027, is refused with its reason,
    // so a lodge never reads "valid" for a date already past.
    const { result } = BridgeActionsTest.openWindow(write, {vaccines: ["bordetella"], validThrough: "2025-02-16"});
    assert.equal(result.field, "validThrough");
    assert.match(result.reason, /2025-02-16 .* is before today, .*Check the year/);
  }

  /**
   * In the window, a wrong pet ID or last name shows the clinic's one generic reason
   * under the pet ID and keeps the form open. The right ones share only status and
   * expiry with a RAC-CHK- reference; the window shows the same.
   */
  static async testStatusSharesOnlyStatus() {
    const write = (await BridgeActionsTest.shared()).get("share_vaccine_status");
    const { result, page } = BridgeActionsTest.openWindow(write, {vaccines: ["dhpp", "bordetella"], validThrough: "2027-08-01"});
    assert.ok(result instanceof Promise);
    const shown = BridgeActionsTest.text(page.body);
    assert.ok(shown.includes("DHPP, Bordetella") && shown.includes("Sun, Aug 1, 2027"), shown);
    assert.ok(shown.includes("127.0.0.1:8080"), "The window does not name the site that asked.");
    const inputs = BridgeActionsTest.find(page.body, "input");
    assert.equal(inputs[0].focused, true, "The pet ID field does not start with focus.");
    globalThis.document = page;
    try {
      BridgeActionsTest.submit(page, "MAX-4821", "Rive");
      assert.equal(await BridgeActionsTest.settled(result), false, "A near miss ended the window.");
      assert.equal(inputs[0].getAttribute("aria-invalid"), "true");
      assert.ok(BridgeActionsTest.text(page.body).includes(SiteStore.NOT_FOUND));
      BridgeActionsTest.submit(page, " max-4821 ", " Rivera ");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    const shared = await result;
    assert.deepEqual(Object.keys(shared), ["ok", "reference", "validThrough", "vaccines", "note"]);
    assert.match(shared.reference, /^RAC-CHK-[A-HJ-NP-Z2-9]{6}$/);
    assert.deepEqual(shared.validThrough, {date: "2027-08-01", label: "Sun, Aug 1, 2027"});
    // Expires on the day still counts as valid. In the clinic's order.
    assert.deepEqual(shared.vaccines, [
      {name: "dhpp", valid: true, expires: {date: "2027-08-01", label: "Sun, Aug 1, 2027"}},
      {name: "bordetella", valid: false, expires: {date: "2026-11-30", label: "Mon, Nov 30, 2026"}},
    ]);
    BridgeActionsTest.assertNothingPrivate(shared, "share_vaccine_status");
    assert.ok(!JSON.stringify(shared).includes("72"), "The pet's weight went back to the chat.");
    const done = BridgeActionsTest.text(page.body);
    assert.ok(done.includes(shared.reference) && done.includes("Not valid, expires Mon, Nov 30, 2026"), done);
  }

  /**
   * Cancel in the window shares nothing.
   */
  static async testStatusCancel() {
    const write = (await BridgeActionsTest.shared()).get("share_vaccine_status");
    const { result, page } = BridgeActionsTest.openWindow(write, {vaccines: ["rabies"], validThrough: "2027-01-08"});
    const cancel = BridgeActionsTest.find(page.body, "button").find((button) => button.textContent === "Cancel");
    globalThis.document = page;
    try {
      cancel.dispatch("click");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    assert.deepEqual(await result, {ok: false, reason: "The owner cancelled in the clinic's window. Nothing was done."});
  }

  /**
   * reserve_booster through the bridge refuses a slot the clinic would refuse before any
   * window, with the clinic's own reasons.
   */
  static async testBoosterRefusesBeforeAWindow() {
    const write = (await BridgeActionsTest.shared()).get("reserve_booster");
    const today = BridgeActionsTest.today();
    const store = new SiteStore();
    const listing = store.openSlots({today: today, days: 14});
    const closed = listing.days.find((day) => !day.open);
    const taken = listing.days.flatMap((day) => day.slots).find((slot) => !slot.available);
    const cases = [
      `${today}T10:00`,
      `${SiteStore.addDays(today, 61)}T10:00`,
      `${closed.date}T10:00`,
      `${listing.days.find((day) => day.open).date}T10:15`,
      taken.slotId,
      "tomorrow at ten",
      `${SiteStore.addDays(today, -1)}T10:00`,
      "2025-02-08T10:00",
    ];
    for (const slotId of cases) {
      const args = {slotId: slotId, vaccine: "rabies"};
      const expected = store.checkBoosterRequest({today: today, slotId: slotId, vaccines: ["rabies"]});
      const { result, page } = BridgeActionsTest.openWindow(write, args);
      assert.equal(result.ok, false, slotId);
      assert.equal(result.reason, expected.reason);
      assert.equal(page.body.children.length, 0, `A window opened for ${slotId}.`);
    }
    // A past date given as a date and time is refused too, naming today and the year.
    const { result } = BridgeActionsTest.openWindow(write, {date: "2025-02-08", time: "10:00", vaccine: "bordetella"});
    assert.equal(result.ok, false);
    assert.match(result.reason, /2025-02-08 .* is in the past: today is .*Check the year/);
  }

  /**
   * In the window, the owner sees the time, vaccine, price and terms, types the pet ID
   * and last name, and books. The chat gets only the reference, the date and time, and
   * the vaccine; the window shows the pet's name too.
   */
  static async testBoosterBooksInTheWindow() {
    const write = (await BridgeActionsTest.shared()).get("reserve_booster");
    const [slot] = BridgeActionsTest.freshFreeSlots();
    const { result, page } = BridgeActionsTest.openWindow(write, {slotId: slot.slotId, vaccine: "bordetella"});
    assert.ok(result instanceof Promise, JSON.stringify(result));
    const shown = BridgeActionsTest.text(page.body);
    assert.ok(shown.includes("Bordetella $35.00") && shown.includes("$35.00, paid at the visit") && shown.includes("cannot be cancelled online"), shown);
    globalThis.document = page;
    try {
      BridgeActionsTest.submit(page, "LUNA-1107", "");
      assert.equal(await BridgeActionsTest.settled(result), false);
      assert.ok(BridgeActionsTest.text(page.body).includes("Enter the owner's last name."));
      BridgeActionsTest.submit(page, "luna-1107", "chen");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    const booked = await result;
    assert.deepEqual(Object.keys(booked), ["ok", "reference", "status", "date", "time", "vaccine", "note"]);
    assert.match(booked.reference, /^RAC-[A-HJ-NP-Z2-9]{6}$/);
    assert.deepEqual(booked.date, {date: slot.date, label: SiteStore.dateLabel(slot.date)});
    assert.equal(`${booked.date.date}T${booked.time.time}`, slot.slotId);
    assert.deepEqual(booked.vaccine, {name: "bordetella", displayName: "Bordetella"});
    BridgeActionsTest.assertNothingPrivate(booked, "reserve_booster through the bridge");
    const done = BridgeActionsTest.text(page.body);
    assert.ok(done.includes(booked.reference) && done.includes("Luna"), done);
  }

  /**
   * reserve_booster takes the picked date and time instead of a slotId, like the
   * groomer's book_groom, with the time as HH:MM or as listed ("9:00 AM"). The store's
   * own rule turns them into the slotId, so each form opens the same window. A slotId
   * given with them must name the same slot; anything else is refused before a window.
   */
  static async testBoosterTakesADateAndTime() {
    const write = (await BridgeActionsTest.shared()).get("reserve_booster");
    assert.deepEqual(write.inputSchema.required, ["vaccine"]);
    const [slot, other] = BridgeActionsTest.freshFreeSlots();
    const time = slot.slotId.slice(11);
    const label = SiteStore.timeLabel(time);
    const when = `${SiteStore.dateLabel(slot.date)} at ${label}`;
    for (const args of [
      {slotId: slot.slotId},
      {date: slot.date, time: time},
      {date: slot.date, time: label},
      {date: slot.date, time: label, slotId: slot.slotId},
    ]) {
      const { result, page } = BridgeActionsTest.openWindow(write, {...args, vaccine: "bordetella"});
      assert.ok(result instanceof Promise, `${JSON.stringify(args)}: ${JSON.stringify(result)}`);
      assert.ok(BridgeActionsTest.text(page.body).includes(when), JSON.stringify(args));
      const cancel = BridgeActionsTest.find(page.body, "button").find((button) => button.textContent === "Cancel");
      globalThis.document = page;
      try {
        cancel.dispatch("click");
      } finally {
        globalThis.document = BridgeActionsTest.pageDocument;
      }
      assert.equal((await result).ok, false);
    }
    const refused = [
      [{date: slot.date, time: time, slotId: other.slotId}, "slotId"],
      [{date: slot.date}, "time"],
      [{date: slot.date, time: "morning"}, "time"],
      [{time: time}, "date"],
      [{}, "slotId"],
    ];
    for (const [args, field] of refused) {
      const { result, page } = BridgeActionsTest.openWindow(write, {...args, vaccine: "bordetella"});
      assert.deepEqual([result.ok, result.field], [false, field], JSON.stringify(args));
      assert.equal(page.body.children.length, 0, `A window opened for ${JSON.stringify(args)}.`);
    }
    assert.equal(SiteStore.slotIdFor({date: slot.date, time: time, slotId: other.slotId}).reason,
      `The slotId ${other.slotId} is not ${when}. Give one time.`);
    // Booked from the date and time label, the chat gets that slot.
    const { result, page } = BridgeActionsTest.openWindow(write, {date: slot.date, time: label, vaccine: "bordetella"});
    globalThis.document = page;
    try {
      BridgeActionsTest.submit(page, "luna-1107", "chen");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    const booked = await result;
    assert.equal(`${booked.date.date}T${booked.time.time}`, slot.slotId);
    assert.equal(booked.time.label, label);
  }

  /**
   * The store's rule for a slot named by date and time: 24-hour and labelled times give
   * the slot() id, and a refusal changes nothing.
   */
  static testSlotIdForDateAndTime() {
    const cases = [
      [{date: "2026-12-28", time: "09:00"}, "2026-12-28T09:00"],
      [{date: "2026-12-28", time: "9:00"}, "2026-12-28T09:00"],
      [{date: "2026-12-28", time: "9:00 AM"}, "2026-12-28T09:00"],
      [{date: "2026-12-28", time: "12:30 PM"}, "2026-12-28T12:30"],
      [{date: "2026-12-28", time: "2:15 pm"}, "2026-12-28T14:15"],
      [{date: "2026-12-28", time: "9:00 AM", slotId: "2026-12-28T09:00"}, "2026-12-28T09:00"],
      [{slotId: "2026-12-28T09:00"}, "2026-12-28T09:00"],
    ];
    for (const [input, slotId] of cases) {
      assert.deepEqual(SiteStore.slotIdFor(input), {ok: true, slotId: slotId}, JSON.stringify(input));
      assert.equal(new SiteStore().slot(input.date || "2026-12-28", slotId.slice(11)).slotId, slotId);
    }
    for (const time of ["13:00 PM", "25:00", "9", "nine", ""]) {
      const refusal = SiteStore.slotIdFor({date: "2026-12-28", time: time});
      assert.deepEqual([refusal.ok, refusal.field], [false, "time"], time);
    }
    assert.equal(SiteStore.slotIdFor({date: "Dec 28", time: "09:00"}).field, "date");
  }

  /**
   * The store additions in the copy: a RAC-CHK- reference never repeats a booking's, and
   * checkBoosterRequest agrees with checkBooking on the slot, vaccines and total.
   */
  static testStoreAdditions() {
    const store = new SiteStore({seed: 7});
    const today = "2026-12-24";
    const slots = store.publicSlots({today: today, days: 14}).days.flatMap((day) => day.available);
    const booking = store.bookAppointment({today: today, slotId: slots[0].slotId, petId: "COOPER-3390", ownerLastName: "Patel", vaccines: ["dhpp"]});
    const check = store.shareVaccineStatus({today: today, petId: "COOPER-3390", ownerLastName: "Patel", vaccines: ["dhpp"], validThrough: "2027-06-12"});
    assert.notEqual(check.reference.slice(8), booking.reference.slice(4));
    // The booking renewed DHPP from the visit.
    assert.equal(check.vaccines[0].valid, true);
    const args = {today: today, slotId: slots[1].slotId, vaccines: ["bordetella", "rabies", "dhpp"]};
    const request = store.checkBoosterRequest(args);
    const full = store.checkBooking({...args, petId: "MAX-4821", ownerLastName: "Rivera"});
    const { pet, ...rest } = full;
    assert.deepEqual(request, rest);
    assert.equal(request.total, "$105.00");
    assert.equal(SiteStore.dateOf(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  }
}

test("the bridge shares open_slots with every site and two writes with the lodge only", BridgeActionsTest.testWhatIsShared);
test("the shared open_slots matches the page's action on a fresh page", BridgeActionsTest.testOpenSlotsMatchesAFreshPage);
test("share_vaccine_status refuses a bad request before any window", BridgeActionsTest.testStatusRefusesBeforeAWindow);
test("share_vaccine_status shares only status, expiry and a reference", BridgeActionsTest.testStatusSharesOnlyStatus);
test("share_vaccine_status cancelled in the window shares nothing", BridgeActionsTest.testStatusCancel);
test("reserve_booster through the bridge refuses a bad slot before any window", BridgeActionsTest.testBoosterRefusesBeforeAWindow);
test("reserve_booster through the bridge books in the clinic's window and returns no pet details", BridgeActionsTest.testBoosterBooksInTheWindow);
test("reserve_booster takes the picked date and time, and a slotId with them must match", BridgeActionsTest.testBoosterTakesADateAndTime);
test("the store turns a date and time into the slotId with its own rule", BridgeActionsTest.testSlotIdForDateAndTime);
test("the store's additions agree with its own checks", BridgeActionsTest.testStoreAdditions);

// Checks what Suds & Snips shares with other agent sites through its action bridge
// (bridge/bridge-actions.js): quote and open_slots for every site, and book_groom for
// Hudson Paws Lodge, which opens the groomer's own window, where the owner types the
// dog's name. The calling chat gets back the reference, date, time, location and price.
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
 * Drives the bridge's actions and the groomer's window.
 */
class BridgeActionsTest {
  /**
   * The lodge, hosted and on this machine: the only sites that may book.
   */
  static LODGE = ["https://pawpass-lodge-clns.pages.dev", "http://127.0.0.1:8080"];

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
   * Today as the bridge and its window see it: the real clock.
   *
   * :return: "YYYY-MM-DD".
   */
  static today() {
    return SiteStore.dateOf(new Date());
  }

  /**
   * The test page's document, put back after each window.
   */
  static pageDocument = globalThis.document;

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
   * Type the dog's name in the window and press its confirm button.
   *
   * :param page: The window's document.
   * :param dogName: What the owner types.
   */
  static submit(page, dogName) {
    const inputs = page.body.querySelectorAll("input");
    assert.deepEqual(inputs.map((input) => input.name), ["dogName"]);
    inputs[0].value = dogName;
    page.body.querySelectorAll("form")[0].dispatch("submit", {preventDefault: SiteHarness.ignore});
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
   * The first free start time a fresh store gives, as the window sees it.
   *
   * :param service: The service id.
   * :param location: The location id.
   * :return: {date, time, label, timeLabel}.
   */
  static freshFreeTime(service, location) {
    const listing = new SiteStore().publicSlots({today: BridgeActionsTest.today(), service, location, days: 7});
    for (const day of listing.times.days) {
      if (day.available.length) {
        return {date: day.date, label: day.label, ...day.available[0]};
      }
    }
    throw new Error("No free time in a week.");
  }

  /**
   * The bridge shares quote and open_slots with every site, and book_groom with the lodge
   * only, each in agentTools. The bridge imports no page code.
   */
  static async testWhatIsShared() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    assert.equal(bridge.actions.module, "./bridge-actions.js");
    const shared = await BridgeActionsTest.shared();
    assert.deepEqual([...shared.keys()], ["quote", "open_slots", "book_groom"]);
    for (const name of ["quote", "open_slots"]) {
      const read = shared.get(name);
      assert.deepEqual([read.effect, read.availability, read.callerOrigins], ["read", "bridge", ["*"]]);
    }
    const write = shared.get("book_groom");
    assert.deepEqual([write.effect, write.availability, write.confirmsInWindow], ["irreversible", "bridge", true]);
    assert.deepEqual(write.callerOrigins, BridgeActionsTest.LODGE);
    assert.ok(write.description.includes("never ask for it or repeat it"), "book_groom does not say to keep the dog's name out of the chat.");
    assert.deepEqual(Object.keys(write.inputSchema.properties), ["service", "location", "date", "time", "weightLb", "coat"]);
    assert.equal(write.inputSchema.additionalProperties, false);
    for (const name of shared.keys()) {
      assert.ok(manifest.actions.agentTools.includes(name));
    }
    for (const file of ["bridge-actions.js", "groom-window.js", "booking-window.js"]) {
      const source = await readFile(new URL(`../bridge/${file}`, import.meta.url), "utf8");
      const imports = source.split("\n").filter((line) => line.startsWith("import "));
      assert.ok(imports.length > 0 && !imports.some((line) => line.includes("page.js")), `bridge/${file} imports the page script.`);
    }
  }

  /**
   * The shared reads have the page's descriptions and inputs, and give what a fresh page
   * gives today: no booking made on one page shows on another.
   */
  static async testReadsMatchAFreshPage() {
    const registry = await SiteHarness.registry();
    const page = new Map(registry.catalog(SiteHarness.scope()).map((entry) => [entry.name, entry]));
    const shared = await BridgeActionsTest.shared();
    for (const name of ["quote", "open_slots"]) {
      assert.equal(shared.get(name).description, page.get(name).description, name);
      assert.deepEqual(shared.get(name).inputSchema, page.get(name).inputSchema, name);
    }
    const today = BridgeActionsTest.today();
    const saved = App.fixedNow;
    App.fixedNow = null;
    try {
      for (const args of [{}, {service: "bath", location: "salon"}, {service: "groom", location: "lodge", date: SiteStore.addDays(today, 2), days: 5}]) {
        const fromBridge = shared.get("open_slots").execute(args);
        assert.equal(fromBridge.ok, true, fromBridge.reason);
        assert.deepEqual(fromBridge, new SiteStore().publicSlots({today, ...args}));
        assert.equal(fromBridge.today.date, App.today().date);
      }
      const quote = shared.get("quote").execute({weightLb: 70, coat: "double", service: "groom", location: "salon"});
      assert.equal(quote.total, "$115.00");
      assert.deepEqual(quote, App.page.quoteOnly({weightLb: 70, coat: "double", service: "groom", location: "salon"}));
    } finally {
      App.fixedNow = saved;
    }
  }

  /**
   * book_groom through the bridge refuses a request the groomer would refuse before any
   * window, with the groomer's own reasons, and never asks for the dog's name to do so.
   */
  static async testBookingRefusesBeforeAWindow() {
    const write = (await BridgeActionsTest.shared()).get("book_groom");
    const today = BridgeActionsTest.today();
    const free = BridgeActionsTest.freshFreeTime("bath", "salon");
    const valid = {service: "bath", location: "salon", date: free.date, time: free.time, weightLb: 40, coat: "short"};
    const cases = [
      {...valid, date: today},
      {...valid, date: SiteStore.addDays(today, 61)},
      {...valid, time: "10:15"},
      {...valid, time: "9am"},
      {...valid, weightLb: 0},
      {...valid, service: "nails", location: "lodge", time: "11:00"},
    ];
    const store = new SiteStore();
    for (const args of cases) {
      const expected = store.checkGroomRequest({today, slotId: `${args.date}T${args.time}`, service: args.service, weightLb: args.weightLb, coat: args.coat, location: args.location});
      const { result, page } = BridgeActionsTest.openWindow(write, args);
      assert.equal(result.ok, false, JSON.stringify(args));
      assert.equal(result.reason, expected.reason);
      assert.notEqual(result.field, "dogName");
      assert.equal(page.body.children.length, 0, `A window opened for ${JSON.stringify(args)}.`);
    }
    // A past date, such as a wrong year, is refused before any window, naming today.
    for (const date of [SiteStore.addDays(today, -1), "2025-02-16"]) {
      const { result, page } = BridgeActionsTest.openWindow(write, {...valid, date: date, time: "09:00"});
      assert.equal(result.ok, false, date);
      assert.equal(result.field, "slotId");
      assert.match(result.reason, new RegExp(`^${date} .* is in the past: today is ${today} .*Check the year`));
      assert.equal(page.body.children.length, 0, `A window opened for ${date}.`);
    }
  }

  /**
   * In the window, the owner sees the time, service, dog's size and coat, price lines and
   * terms, types the dog's name and books. The chat gets the reference, date, time,
   * location and price, never the dog's name; the window shows the name too.
   */
  static async testBookingBooksInTheWindow() {
    const write = (await BridgeActionsTest.shared()).get("book_groom");
    const free = BridgeActionsTest.freshFreeTime("groom", "lodge");
    const { result, page } = BridgeActionsTest.openWindow(write, {service: "groom", location: "lodge", date: free.date, time: free.time, weightLb: 70, coat: "double"});
    assert.ok(result instanceof Promise, JSON.stringify(result));
    const shown = BridgeActionsTest.text(page.body);
    for (const part of ["Full groom, 90 minutes", "Large (70 lb), double coat", "Lodge visit fee", "$125.00, paid at the groom", "cannot be cancelled online", free.label, "127.0.0.1:8080"]) {
      assert.ok(shown.includes(part), `The window does not show ${part}: ${shown}`);
    }
    const input = page.body.querySelectorAll("input")[0];
    assert.equal(input.focused, true, "The dog's name field does not start with focus.");
    globalThis.document = page;
    try {
      BridgeActionsTest.submit(page, "   ");
      assert.equal(await BridgeActionsTest.settled(result), false, "A blank name ended the window.");
      assert.equal(input.getAttribute("aria-invalid"), "true");
      assert.ok(BridgeActionsTest.text(page.body).includes("Enter your dog's name."));
      BridgeActionsTest.submit(page, " Juniper ");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    const booked = await result;
    assert.deepEqual(Object.keys(booked), ["ok", "reference", "status", "service", "date", "time", "location", "price", "note"]);
    assert.match(booked.reference, /^SNS-[A-HJ-NP-Z2-9]{6}$/);
    assert.deepEqual(booked.date, {date: free.date, label: SiteStore.dateLabel(free.date)});
    assert.equal(booked.time.time, free.time);
    assert.deepEqual(booked.location, {id: "lodge", name: "Visit at Hudson Paws Lodge", address: "14 Towpath Lane, Riverbend"});
    // 100 + 15 + 10.
    assert.deepEqual(booked.price, {totalCents: 12500, total: "$125.00", payment: "Paid at the groom"});
    assert.ok(!JSON.stringify(booked).includes("Juniper"), "The dog's name went back to the chat.");
    const done = BridgeActionsTest.text(page.body);
    assert.ok(done.includes(booked.reference) && done.includes("Juniper"), done);
  }

  /**
   * Cancel in the window books nothing.
   */
  static async testBookingCancel() {
    const write = (await BridgeActionsTest.shared()).get("book_groom");
    const free = BridgeActionsTest.freshFreeTime("nails", "salon");
    const { result, page } = BridgeActionsTest.openWindow(write, {service: "nails", location: "salon", date: free.date, time: free.time, weightLb: 20, coat: "short"});
    const cancel = page.body.querySelectorAll("button").find((button) => button.textContent === "Cancel");
    globalThis.document = page;
    try {
      cancel.dispatch("click");
    } finally {
      globalThis.document = BridgeActionsTest.pageDocument;
    }
    assert.deepEqual(await result, {ok: false, reason: "The owner cancelled in the groomer's window. Nothing was booked."});
  }

  /**
   * The store additions in the copy: checkGroomRequest agrees with checkBooking without
   * the dog's name, publicQuote matches quote, and publicSlots lists only free times.
   */
  static testStoreAdditions() {
    const store = new SiteStore({seed: 7});
    const today = "2026-12-24";
    const args = {today, slotId: "2026-12-29T09:00", service: "groom", weightLb: 30, coat: "long", location: "salon"};
    const request = store.checkGroomRequest(args);
    const full = store.checkBooking({...args, dogName: "Pip"});
    const { dogName, ...rest } = full;
    assert.equal(dogName, "Pip");
    assert.deepEqual(request, rest);
    // 80 + 20.
    assert.equal(request.quote.total, "$100.00");
    const { today: dated, ...quote } = SiteStore.publicQuote({today, weightLb: 30, coat: "long", service: "groom", location: "salon"});
    assert.deepEqual(dated, {date: today, label: "Thu, Dec 24, 2026"});
    assert.deepEqual(quote, SiteStore.quote({weightLb: 30, coat: "long", service: "groom", location: "salon"}));
    const listing = store.publicSlots({today, service: "bath", location: "salon", date: "2026-12-26"});
    const all = store.openSlots({today, date: "2026-12-26", service: "bath", location: "salon"}).slots;
    assert.deepEqual(listing.times.days[0].available.map((slot) => slot.time), all.filter((slot) => slot.available).map((slot) => slot.time));
    assert.equal(store.publicSlots({today, service: "bath", location: "salon", days: 0}).field, "days");
    // An open day with every time booked: nextAvailable is the next day with a free time.
    const booked = new SiteStore({seed: 11});
    const day = "2027-02-16";
    for (const slot of booked.publicSlots({today, service: "bath", location: "lodge", date: day}).times.days[0].available) {
      const receipt = booked.bookGroom({today, slotId: `${day}T${slot.time}`, service: "bath", weightLb: 30, coat: "short", location: "lodge", dogName: "Pip"});
      assert.equal(receipt.ok, true, receipt.reason);
    }
    const listed = booked.publicSlots({today, service: "bath", location: "lodge", date: day});
    assert.deepEqual([listed.times.days[0].open, listed.times.availableCount], [true, 0]);
    assert.equal(listed.times.nextAvailable.label, "Wed, Feb 17, 2027");
    assert.ok(listed.times.nextAvailable.available.length > 0);
    assert.equal(SiteStore.dateOf(new Date(2027, 0, 5, 23, 59)), "2027-01-05");
  }
}

test("the bridge shares quote and open_slots with every site and book_groom with the lodge only", BridgeActionsTest.testWhatIsShared);
test("the shared reads match the page's actions on a fresh page", BridgeActionsTest.testReadsMatchAFreshPage);
test("book_groom through the bridge refuses a bad request before any window", BridgeActionsTest.testBookingRefusesBeforeAWindow);
test("book_groom books in the groomer's window and returns no dog's name", BridgeActionsTest.testBookingBooksInTheWindow);
test("book_groom cancelled in the window books nothing", BridgeActionsTest.testBookingCancel);
test("the store's additions agree with its own checks", BridgeActionsTest.testStoreAdditions);

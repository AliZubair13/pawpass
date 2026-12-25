// Shared setup and helpers for Suds & Snips' agentified tests, from the
// skill's templates/tests/agentified.test.mjs. Each test file imports this module once
// and runs in its own process, with its own page, as in one browser tab.
// These tests use the real runtime and the real page code, with a DOM stand-in and a
// scripted model. They do not call an LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ActionRegistry } from "../runtime/actions.js";
import { AgentNetwork } from "../runtime/kernel.js";
import { buildToolTable } from "../runtime/runner.js";
import { TraceBus } from "../runtime/trace.js";
import { StubDocument } from "./stub_document.mjs";
import { StubElement } from "./stub_element.mjs";
import { StubOption } from "./stub_option.mjs";

const BASE = "http://localhost:8080";

// Page scripts touch the DOM when they load, so give them a stand-in first. It knows the
// ids in index.html, so a mistyped id fails instead of passing silently.
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
globalThis.Option = StubOption;

/**
 * A stand-in radio button the page finds by a selector, with its value.
 *
 * :param value: The radio's value.
 * :return: The element.
 */
function radio(value) {
  const input = new StubElement("input");
  input.type = "radio";
  input.value = value;
  return input;
}

// The page searches for checked radios and for ids it creates itself when it loads,
// which the stand-in cannot find. Give it the page's starting choices: a bath at the
// salon, and no time picked.
const form = document.getElementById("booking-form");
const picked = {service: radio("bath"), location: radio("salon")};
form.provide('input[name="service"]:checked', [picked.service]);
form.provide('input[name="location"]:checked', [picked.location]);
form.provide('input[name="slotId"]:checked', []);
for (const id of ["location-salon", "location-lodge", "service-bath", "service-groom", "service-nails"]) {
  document.provide(`#${id}`, [radio(id.split("-")[1])]);
}
const byId = (id) => document.getElementById(id);
form.provide(".field-error", ["service-error", "date-error", "slotId-error", "dog-name-error", "weight-error", "coat-error"].map(byId));
form.provide("[aria-invalid]", ["date", "dog-name", "weight", "coat"].map(byId));
const { App } = await import("../js/page.js");
const { SiteStore } = await import("../js/site-store.js");
// Pin today with the page's own hook, so tests with fixed dates pass on any day. The page
// rendered its calendar with the real date when it loaded, so render it again.
App.fixedNow = "2026-12-24T10:00:00";
App.page.openSlots({date: "2026-12-26", service: "bath", location: "salon"});
const { registerActions } = await import("../site-actions.js");
// site.js boots the runtime only in a browser. Here it gives the dialog's words.
const { AssistantMount } = await import("../site.js");

/**
 * The page, the runtime objects the browser would build, and helpers to drive them.
 */
export class SiteHarness {
  static BASE = BASE;
  static NETWORK_NAME = "suds_and_snips";
  static TODAY = "2026-12-24";
  static App = App;
  static SiteStore = SiteStore;
  static AssistantMount = AssistantMount;

  /**
   * The stand-in radios the page reads as the checked service and location.
   */
  static picked = picked;

  /**
   * Make a stand-in radio, for a checked start time the page's form reads.
   */
  static radio = radio;

  /**
   * Give the page's searches the stand-in cannot do by itself: the chat input that
   * review() and consent() put focus back in, which only the runtime adds.
   */
  static providePageSearches() {
    document.provide("#ns-input", [new StubElement("textarea")]);
  }

  /**
   * Accept a call and do nothing.
   */
  static ignore() {
  }

  /**
   * Read the published network and manifest.
   *
   * :return: An object with config, manifest and network.
   */
  static async load() {
    const config = JSON.parse(await readFile(new URL(`../${SiteHarness.NETWORK_NAME}.network.json`, import.meta.url), "utf8"));
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    return {
      config: config,
      manifest: manifest,
      network: new AgentNetwork(config, SiteHarness.NETWORK_NAME),
    };
  }

  /**
   * Return the scope the site's actions are registered under.
   *
   * :return: The base and network name.
   */
  static scope() {
    return {
      base: BASE,
      network: SiteHarness.NETWORK_NAME,
    };
  }

  /**
   * Create a registry with the site's actions registered.
   *
   * :return: The action registry.
   */
  static async registry() {
    const registry = new ActionRegistry();
    await registerActions({
      register: registry.register.bind(registry, SiteHarness.scope()),
    });
    return registry;
  }

  /**
   * Build the runner context the engine would pass to runAgent.
   *
   * :param loaded: The result of load().
   * :param registry: The action registry.
   * :param model: The scripted model.
   * :param confirm: The confirmation callback, or undefined to leave it out.
   * :param agent: The agent to run as, the front agent when left out.
   * :return: The runner context.
   */
  static context(loaded, registry, model, confirm, agent) {
    return {
      network: loaded.network,
      manifest: loaded.manifest,
      actions: registry,
      baseOrigin: BASE,
      displayOrigin: new URL(BASE).host,
      trace: new TraceBus(),
      isTop: true,
      frontMan: agent || loaded.network.findFrontMan(),
      history: [],
      llm: model,
      confirmWebsiteActions: confirm,
    };
  }

  /**
   * Find an agent's tool for a website action.
   *
   * :param loaded: The result of load().
   * :param ctx: The runner context from context().
   * :param name: The action name, without "website_".
   * :param agent: The agent, the front agent when left out.
   * :return: The tool entry, or undefined when the agent is not offered it.
   */
  static async tool(loaded, ctx, name, agent) {
    const spec = loaded.network.getAgentSpec(agent || loaded.network.findFrontMan());
    const table = await buildToolTable(ctx, spec, [], null);
    return table.toolByName.get(`website_${name}`);
  }

  /**
   * Run one action directly, approving any dialog, and return its result.
   *
   * :param registry: The action registry.
   * :param name: The action name.
   * :param args: Its arguments.
   * :return: The receipt's result.
   */
  static async run(registry, name, args) {
    const plan = registry.prepare({
      kind: "action",
      action: SiteHarness.ref(registry, name),
      arguments: args,
    });
    const receipts = await registry.execute(plan, SiteHarness.approve, "test-run");
    assert.equal(receipts[0].status, "succeeded", JSON.stringify(receipts[0]));
    return receipts[0].result;
  }

  /**
   * Run open_slots, the read action.
   *
   * :param registry: The action registry.
   * :return: Its result.
   */
  static readSlots(registry) {
    return SiteHarness.run(registry, "open_slots", {});
  }

  /**
   * Find an action's reference by name.
   *
   * :param registry: The action registry.
   * :param name: The action name.
   * :return: The action reference.
   * :raises Error: When no action with that name is registered.
   */
  static ref(registry, name) {
    for (const entry of registry.catalog(SiteHarness.scope())) {
      if (entry.name === name) {
        return entry.ref;
      }
    }
    throw new Error(`Action ${name} is not registered.`);
  }

  /**
   * Describe everything a call could change: the page's state, the stored bookings and
   * every element with an id.
   *
   * :return: Plain data to compare.
   */
  static snapshot() {
    return JSON.parse(JSON.stringify({
      state: App.page.state(),
      bookings: App.page.store.bookedGrooms(),
      page: document.snapshot(),
    }));
  }

  /**
   * List the free start times for a service at a location on the page now, over the
   * next 14 days, in order.
   *
   * :param service: The service id.
   * :param location: The location id.
   * :return: [{date, time, label, timeLabel, endLabel}].
   */
  static freeTimes(service = "bath", location = "salon") {
    const free = [];
    for (let offset = 1; offset <= 14; offset += 1) {
      const date = SiteStore.addDays(SiteHarness.TODAY, offset);
      const listing = App.page.slotsOnly({service, location, date});
      for (const day of listing.times.days) {
        for (const slot of day.available) {
          free.push({date: day.date, time: slot.time, label: day.label, timeLabel: slot.timeLabel, endLabel: slot.endLabel});
        }
      }
    }
    return free;
  }

  /**
   * Find two free start times on one day, for two bookings that are alike.
   *
   * :param service: The service id.
   * :param location: The location id.
   * :return: [first, second].
   */
  static twoFreeTimesOnOneDay(service = "nails", location = "salon") {
    const free = SiteHarness.freeTimes(service, location);
    for (let index = 0; index + 1 < free.length; index += 1) {
      if (free[index].date === free[index + 1].date) {
        return [free[index], free[index + 1]];
      }
    }
    throw new Error("No day has two free times.");
  }

  /**
   * Find a start time taken before the page opened.
   *
   * :param service: The service id.
   * :param location: The location id.
   * :return: {date, time}.
   */
  static takenTime(service = "bath", location = "salon") {
    for (let offset = 1; offset <= 14; offset += 1) {
      const date = SiteStore.addDays(SiteHarness.TODAY, offset);
      const listing = App.page.store.openSlots({today: SiteHarness.TODAY, date, service, location});
      for (const slot of listing.slots) {
        if (!slot.available) {
          return {date, time: slot.time};
        }
      }
    }
    throw new Error("No time is taken.");
  }

  /**
   * Valid arguments for book_groom on the page now.
   *
   * :return: The arguments.
   */
  static bookingArguments() {
    const [first] = SiteHarness.freeTimes("bath", "salon");
    return {
      service: "bath",
      location: "salon",
      date: first.date,
      time: first.time,
      weightLb: 40,
      coat: "double",
      dogName: "Biscuit",
    };
  }

  /**
   * Approve every confirmation.
   *
   * :return: True.
   */
  static async approve() {
    return true;
  }

  /**
   * Decline every confirmation, as a visitor pressing the decline button would.
   *
   * :return: False.
   */
  static async decline() {
    return false;
  }

  /**
   * Forget which page elements were focused, so a test can see what one call focuses.
   */
  static clearFocus() {
    for (const element of document.elements.values()) {
      element.focused = false;
    }
  }

  /**
   * List the page elements that page code focused since clearFocus().
   *
   * :return: Their ids.
   */
  static focusedIds() {
    const ids = [];
    for (const [id, element] of document.elements) {
      if (element.focused) {
        ids.push(id);
      }
    }
    return ids;
  }

  /**
   * Check that a result holds none of the given private strings.
   *
   * :param result: Any JSON data.
   * :param strings: The strings that must not appear.
   * :param what: What the result is, for the message.
   */
  static assertHoldsNone(result, strings, what) {
    const text = JSON.stringify(result);
    for (const value of strings) {
      assert.ok(!text.includes(value), `${what} contains "${value}".`);
    }
  }
}

SiteHarness.providePageSearches();

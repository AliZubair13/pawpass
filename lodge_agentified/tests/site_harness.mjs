// Shared setup and helpers for Hudson Paws Lodge's agentified tests, from the skill's
// templates/tests/agentified.test.mjs. Each test file imports this module once and runs
// in its own process, with its own page, as in one browser tab.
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

const BASE = "http://127.0.0.1:8080";

/**
 * Lets the stand-in find elements by the simple selectors the lodge page uses on the dog
 * fieldsets it builds itself: ".class", "tag.class", "[data-x]", '[data-x="v"]' and
 * "[aria-invalid]", each optionally with ":checked". Other selectors keep the
 * stand-in's own rules, which throw on what it cannot match.
 */
class SelectorStub {
  /**
   * A tag, an optional class, an optional attribute with an optional value, and :checked.
   */
  static SIMPLE = /^([a-z][a-z0-9-]*)?(?:\.([a-z][\w-]*))?(?:\[([a-z][\w-]*)(?:="([^"]*)")?\])?(:checked)?$/i;

  /**
   * The stand-in's own search, kept for the selectors this class leaves to it.
   */
  static original = StubElement.prototype.querySelectorAll;

  /**
   * Read an attribute the way a browser would, data-* from dataset.
   *
   * :param element: The element.
   * :param name: The attribute name, such as "data-vaccine" or "aria-invalid".
   * :return: Its value as text, or null when it is not set.
   */
  static attributeOf(element, name) {
    if (name.startsWith("data-")) {
      const key = name.slice(5).replace(/-([a-z])/g, (match, letter) => letter.toUpperCase());
      return Object.hasOwn(element.dataset, key) ? String(element.dataset[key]) : null;
    }
    return element.getAttribute(name);
  }

  /**
   * Tell whether an element matches a parsed simple selector.
   *
   * :param element: The element.
   * :param parts: The SIMPLE match.
   * :return: True when it matches.
   */
  static matches(element, parts) {
    const [, tag, className, attribute, value, checked] = parts;
    if (tag && element.tag !== tag) {
      return false;
    }
    if (className && !String(element.className ?? "").split(/\s+/).includes(className)) {
      return false;
    }
    if (attribute) {
      const found = SelectorStub.attributeOf(element, attribute);
      if (found === null || (value !== undefined && found !== value)) {
        return false;
      }
    }
    return !checked || element.checked === true;
  }

  /**
   * Find descendants by a simple selector, depth first, as querySelectorAll does.
   *
   * :param selector: The selector.
   * :return: The matches.
   */
  static querySelectorAll(selector) {
    const parts = SelectorStub.SIMPLE.exec(selector);
    if (this.provided.has(selector) || !parts || !(parts[2] || parts[3])) {
      return SelectorStub.original.call(this, selector);
    }
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child instanceof StubElement) {
          if (SelectorStub.matches(child, parts)) {
            found.push(child);
          }
          walk(child);
        }
      }
    };
    walk(this);
    return found;
  }
}

StubElement.prototype.querySelectorAll = SelectorStub.querySelectorAll;

// Page scripts touch the DOM when they load, so give them a stand-in first. It knows the
// ids in index.html, so a mistyped id fails instead of passing silently.
globalThis.document = StubDocument.fromHtml(await readFile(new URL("../index.html", import.meta.url), "utf8"), `${BASE}/`);
globalThis.Option = StubOption;

// The stand-in reads only ids from the HTML. Put the booking form's fields inside the
// form, with the classes the page searches for, as the HTML has them.
const byId = (id) => document.getElementById(id);
const form = byId("booking-form");
for (const id of ["check-in", "check-in-error", "check-out", "check-out-error", "owner-name", "owner-name-error", "dogs", "dogs-error"]) {
  form.append(byId(id));
}
for (const id of ["check-in-error", "check-out-error", "owner-name-error", "dogs-error"]) {
  byId(id).className = "field-error";
}
// The page's own hold handler resets the form: these are the fields a reset clears. The
// dog fields are rebuilt by the page after the reset.
form.elements = {checkIn: byId("check-in"), checkOut: byId("check-out"), ownerName: byId("owner-name")};
const { App } = await import("../js/page.js");
const { SiteStore } = await import("../js/site-store.js");
// Pin today with the page's own hook, so tests with fixed dates pass on any day. The page
// rendered its calendar and date limits with the real date when it loaded, so render
// them again.
App.fixedNow = "2026-12-25T10:00:00";
App.page.renderCalendar();
App.page.renderDateLimits();
const { registerActions } = await import("../site-actions.js");
// site.js boots the runtime only in a browser. Here it gives the dialog's words.
const { AssistantMount } = await import("../site.js");

/**
 * The page, the runtime objects the browser would build, and helpers to drive them.
 */
export class SiteHarness {
  static BASE = BASE;
  static NETWORK_NAME = "hudson_paws_lodge";
  static TODAY = "2026-12-25";
  static App = App;
  static SiteStore = SiteStore;
  static AssistantMount = AssistantMount;

  /**
   * Vaccines valid well past every stay in the tests.
   */
  static GOOD_VACCINES = {rabies: "2027-06-01", dhpp: "2027-06-01", bordetella: "2027-06-01"};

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
   * Describe everything a call could change: the page's state, the held stays, the dog
   * fields the page built, and every element with an id.
   *
   * :return: Plain data to compare.
   */
  static snapshot() {
    return JSON.parse(JSON.stringify({
      state: App.page.state(),
      held: App.page.store.heldBookings(),
      dogFields: document.getElementById("dogs").querySelectorAll("input").map((input) => [input.id, input.value, input.checked === true]),
      page: document.snapshot(),
    }));
  }

  /**
   * A dog for the draft, with valid vaccines unless given others.
   *
   * :param name: The dog's name.
   * :param weightLb: Its weight.
   * :param extra: Other fields, such as vaccines or pendingBoosters.
   * :return: The dog.
   */
  static dog(name, weightLb, extra = {}) {
    return {name: name, weightLb: weightLb, vaccines: {...SiteHarness.GOOD_VACCINES}, ...extra};
  }

  /**
   * Fill in a complete draft through the page's own updateDraft: Max, 40 lb (medium),
   * Feb 12 to 16, 2027, with the vaccines given. Large is full that weekend, and medium
   * has one room left each night.
   *
   * :param vaccines: Max's vaccines, valid ones when left out.
   * :return: The updateDraft result.
   */
  static fillDraft(vaccines = SiteHarness.GOOD_VACCINES) {
    const result = App.page.updateDraft({
      checkIn: "2027-02-12",
      checkOut: "2027-02-16",
      ownerName: "Test Owner",
      dogs: [SiteHarness.dog("Max", 40, {vaccines: {...vaccines}})],
    });
    assert.equal(result.ok, true, result.reason);
    return result;
  }

  /**
   * Arguments for hold_booking on the page now: the draft's current version.
   *
   * :return: {expectedVersion}.
   */
  static holdArguments() {
    return {expectedVersion: App.page.store.version};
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
}

SiteHarness.providePageSearches();

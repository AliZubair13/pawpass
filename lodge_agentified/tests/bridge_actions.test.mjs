// Checks what Hudson Paws Lodge shares with other agent sites through its action bridge
// (bridge/bridge-actions.js): check_availability and quote_stay for every site, from a
// fresh store, and no write. Nothing from the page's draft or held stays reaches them.
// These tests use the real site code with DOM stand-ins. They call no LLM provider.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { SiteHarness } from "./site_harness.mjs";

const { registerActions } = await import("../bridge/bridge-actions.js");
const { SiteStore, App } = SiteHarness;

/**
 * Drives the bridge's actions.
 */
class BridgeActionsTest {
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
   * Today as the bridge sees it: the real clock.
   *
   * :return: "YYYY-MM-DD".
   */
  static today() {
    return SiteStore.dateOf(new Date());
  }

  /**
   * The bridge shares the two public reads with every site and nothing else, each in
   * agentTools, and imports no page code.
   */
  static async testWhatIsShared() {
    const manifest = JSON.parse(await readFile(new URL("../agent-manifest.json", import.meta.url), "utf8"));
    const bridge = JSON.parse(await readFile(new URL("../bridge/agent-manifest.json", import.meta.url), "utf8"));
    assert.equal(bridge.actions.module, "./bridge-actions.js");
    const shared = await BridgeActionsTest.shared();
    assert.deepEqual([...shared.keys()], ["check_availability", "quote_stay"]);
    for (const [name, read] of shared) {
      assert.deepEqual([read.effect, read.availability, read.callerOrigins], ["read", "bridge", ["*"]], name);
      assert.ok(manifest.actions.agentTools.includes(name), name);
    }
    const source = await readFile(new URL("../bridge/bridge-actions.js", import.meta.url), "utf8");
    const imports = source.split("\n").filter((line) => line.startsWith("import "));
    assert.ok(imports.length > 0 && !imports.some((line) => line.includes("page.js")), "bridge/bridge-actions.js imports the page script.");
  }

  /**
   * The shared reads have the page's descriptions and inputs, and give what a fresh page
   * gives today, with nothing from this page's draft or held stays.
   */
  static async testReadsMatchAFreshPage() {
    const registry = await SiteHarness.registry();
    const page = new Map(registry.catalog(SiteHarness.scope()).map((entry) => [entry.name, entry]));
    const shared = await BridgeActionsTest.shared();
    for (const name of ["check_availability", "quote_stay"]) {
      assert.equal(shared.get(name).description, page.get(name).description, name);
      assert.deepEqual(shared.get(name).inputSchema, page.get(name).inputSchema, name);
    }
    const today = BridgeActionsTest.today();
    const checkIn = SiteStore.addDays(today, 20);
    const checkOut = SiteStore.addDays(today, 23);
    // A held stay on this page must not show to other sites, which see a fresh store.
    App.fixedNow = null;
    try {
      App.page.updateDraft({checkIn, checkOut, ownerName: "Private Person", dogs: [SiteHarness.dog("Secret", 72)]});
      const held = App.page.hold({expectedVersion: App.page.store.version});
      assert.equal(held.ok, true, held.reason);
      const fresh = new SiteStore();
      const rooms = shared.get("check_availability").execute({checkIn, checkOut, size: "large"});
      assert.equal(rooms.ok, true, rooms.reason);
      assert.deepEqual(rooms, fresh.publicAvailability({today, checkIn, checkOut, size: "large"}));
      assert.deepEqual(rooms.today, SiteStore.dated(today));
      const pageRooms = App.page.availabilityOnly({checkIn, checkOut, size: "large"});
      assert.deepEqual(pageRooms.nights.map((night) => night.roomsLeft), rooms.nights.map((night) => night.roomsLeft - 1));
      const args = {checkIn, checkOut, dogs: [{weightLb: 72}, {weightLb: 20, suite: true, addOns: ["walk"]}]};
      const quote = shared.get("quote_stay").execute(args);
      assert.equal(quote.ok, true, quote.reason);
      assert.deepEqual(quote, App.page.quoteOnly(args));
      for (const result of [rooms, quote]) {
        const text = JSON.stringify(result);
        assert.ok(!text.includes("Private Person") && !text.includes("Secret") && !text.includes("HPL-"), text.slice(0, 200));
      }
    } finally {
      App.fixedNow = "2026-12-25T10:00:00";
    }
  }

  /**
   * The shared reads refuse bad input with the store's own reasons.
   */
  static async testReadsRefuseBadInput() {
    const shared = await BridgeActionsTest.shared();
    const today = BridgeActionsTest.today();
    const past = shared.get("check_availability").execute({checkIn: today, checkOut: SiteStore.addDays(today, 2), size: "small"});
    assert.deepEqual([past.ok, past.field], [false, "checkIn"]);
    const heavy = shared.get("quote_stay").execute({checkIn: SiteStore.addDays(today, 5), checkOut: SiteStore.addDays(today, 7), dogs: [{weightLb: 251}]});
    assert.deepEqual([heavy.ok, heavy.field], [false, "dogs[0].weightLb"]);
  }
}

test("the bridge shares check_availability and quote_stay with every site, and no write", BridgeActionsTest.testWhatIsShared);
test("the shared reads match a fresh page and hold nothing from this page's stays", BridgeActionsTest.testReadsMatchAFreshPage);
test("the shared reads refuse bad input with the store's reasons", BridgeActionsTest.testReadsRefuseBadInput);

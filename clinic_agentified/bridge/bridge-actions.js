// The actions Riverside Animal Clinic shares with other agent sites, through its action
// bridge. The build names this file in bridge/agent-manifest.json. When another site's
// assistant calls the clinic, the bridge loads it in a hidden frame on this site's origin,
// which has no page. Only the names in the manifest's "actions.agentTools" reach a
// partner's agents.
//
// It imports only the clinic's data and rules (js/site-store.js) and the two write
// windows, never js/page.js.
import { SiteStore } from "../js/site-store.js";
import { BoosterWindow } from "./booster-window.js";
import { VaccineStatusWindow } from "./vaccine-status-window.js";

/**
 * Shares one read with every site, and two writes with Hudson Paws Lodge.
 *
 * - open_slots: free booster times and the clinic's public facts, from a fresh store.
 *   The clinic's owner confirmed it returns only public times and prices, so it is
 *   shared with every site ("*").
 * - share_vaccine_status and reserve_booster: writes made in the clinic's own window, where
 *   the owner types the pet ID and last name (vaccine-status-window.js, booster-window.js).
 */
class BridgeActions {
  /**
   * Every site on the web, for the read that returns only what the public page shows.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the shared read and the two writes.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.openSlotsAction());
    actions.register(VaccineStatusWindow.definition());
    actions.register(BoosterWindow.definition());
  }

  /**
   * Describe the shared read. The page's own open_slots has the same name, description
   * and input (tests check it), so the network's instructions fit both.
   *
   * :return: The action definition.
   */
  static openSlotsAction() {
    return {
      name: "open_slots",
      description: "Read today's date with its weekday, the bookable dates, the earliest 6 free booster appointment times (slotId and time) by day, and the clinic's facts: vaccines with prices, hours, closed dates, address and walk-ins. With limit or before, it returns only the earliest free slots (slotId, date and time) and today's date, small enough to offer as choices. Changes nothing. Call it first in each turn that needs today's date, such as to turn \"Feb 15\" or \"next Friday\" into YYYY-MM-DD, and before answering about times, prices, hours or dates.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          fromDate: {
            type: "string",
            format: "date",
            description: "First day to list, YYYY-MM-DD, tomorrow or later. Leave out for tomorrow.",
          },
          days: {
            type: "integer",
            minimum: 1,
            maximum: 14,
            description: "How many days to list, 7 when left out.",
          },
          before: {
            type: "string",
            format: "date",
            description: "Last day to look at, YYYY-MM-DD, that day included. With it or limit, the result is only the earliest free slots: slotId, date and time each.",
          },
          limit: {
            type: "integer",
            minimum: 1,
            maximum: 12,
            description: "How many free slots at most, earliest first, 6 when left out; never more than 6 come back. With it or before, the result is only those slots: slotId, date and time each.",
          },
        },
      },
      execute: BridgeActions.openSlots,
    };
  }

  /**
   * List free times from a fresh store, as a fresh page would, with today's date.
   *
   * :param args: {fromDate?, days?, before?, limit?}.
   * :return: The store's publicSlots result, or a refusal.
   */
  static openSlots(args) {
    const { fromDate, days, before, limit } = args ?? {};
    return new SiteStore().publicSlots({ today: SiteStore.dateOf(new Date()), fromDate: fromDate, days: days, before: before, limit: limit });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;

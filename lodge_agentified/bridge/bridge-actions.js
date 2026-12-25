// The actions Hudson Paws Lodge shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls the lodge, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// It imports only the lodge's data and rules (js/site-store.js), never the page script.
import { SiteStore } from "../js/site-store.js";

/**
 * Shares two reads with every site: rooms left and prices, from the store's rules and a
 * fresh store. The lodge's owner confirmed they return only what the public page shows,
 * never a draft or a held stay, so they are shared with every site ("*"). The lodge
 * shares no write.
 */
class BridgeActions {
  /**
   * Every site on the web, for the reads that return only what the public page shows.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the two shared reads.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.checkAvailabilityAction());
    actions.register(BridgeActions.quoteStayAction());
  }

  /**
   * Today as this frame sees it, read from the clock on every call.
   *
   * :return: "YYYY-MM-DD".
   */
  static today() {
    return SiteStore.dateOf(new Date());
  }

  /**
   * A stay date's schema, as the page's actions give it.
   *
   * :param what: What the date is, for the description.
   * :return: The schema.
   */
  static dateSchema(what) {
    return {
      type: "string",
      format: "date",
      description: `${what}, YYYY-MM-DD, worked out from today's date in website_get_lodge_info.`,
    };
  }

  /**
   * Describe the shared availability read. The page's check_availability has the same
   * name, description and input (tests check it).
   *
   * :return: The action definition.
   */
  static checkAvailabilityAction() {
    return {
      name: "check_availability",
      description: "Check whether rooms of one size are free on every night of a stay, with the rooms left each night and today's date. Changes nothing. When a night is full it refuses and names that night.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "checkOut", "size"],
        properties: {
          checkIn: BridgeActions.dateSchema("Check-in date"),
          checkOut: BridgeActions.dateSchema("Check-out date"),
          size: {
            type: "string",
            enum: SiteStore.SIZES.map((size) => size.id),
            description: "Room size: small (under 25 lb), medium (25 to 60 lb) or large (over 60 lb).",
          },
          rooms: {
            type: "integer",
            minimum: 1,
            maximum: SiteStore.MAX_DOGS,
            description: "Rooms of that size needed, one per dog, 1 when left out.",
          },
        },
      },
      execute: BridgeActions.checkAvailability,
    };
  }

  /**
   * Check rooms on a fresh store, as a fresh page would, with today's date.
   *
   * :param args: {checkIn, checkOut, size, rooms?}.
   * :return: The availability, or a refusal.
   */
  static checkAvailability(args) {
    const { checkIn, checkOut, size, rooms } = args ?? {};
    return new SiteStore().publicAvailability({ today: BridgeActions.today(), checkIn, checkOut, size, rooms });
  }

  /**
   * Describe the shared price read. The page's quote_stay has the same name, description
   * and input (tests check it).
   *
   * :return: The action definition.
   */
  static quoteStayAction() {
    return {
      name: "quote_stay",
      description: "Price a stay for 1 to 3 dogs without changing the draft: each dog's room size, nightly rate with peak surcharges, suite and add-ons, the multi-dog discount, the total and the deposit, with today's date. Changes nothing. Call it for any price question.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "checkOut", "dogs"],
        properties: {
          checkIn: BridgeActions.dateSchema("Check-in date"),
          checkOut: BridgeActions.dateSchema("Check-out date"),
          dogs: {
            type: "array",
            minItems: 1,
            maxItems: SiteStore.MAX_DOGS,
            description: "The dogs, in order: the multi-dog discount applies from the second.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["weightLb"],
              properties: {
                weightLb: {
                  type: "number",
                  minimum: 0,
                  maximum: 300,
                  description: "The dog's weight in pounds, as the visitor gave it. It sets the room size.",
                },
                suite: {
                  type: "boolean",
                  description: "True for the suite upgrade.",
                },
                addOns: {
                  type: "array",
                  maxItems: SiteStore.ADD_ONS.length,
                  items: {type: "string", enum: SiteStore.ADD_ONS.map((addOn) => addOn.id)},
                  description: "Add-ons per night: walk (extra walk), playgroup.",
                },
              },
            },
          },
        },
      },
      execute: BridgeActions.quoteStay,
    };
  }

  /**
   * Price a stay on a fresh store with today's date.
   *
   * :param args: {checkIn, checkOut, dogs}.
   * :return: The quote, or a refusal.
   */
  static quoteStay(args) {
    const { checkIn, checkOut, dogs } = args ?? {};
    return new SiteStore().publicQuote({ today: BridgeActions.today(), checkIn, checkOut, dogs });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;

// The actions Suds & Snips shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls the groomer, the bridge loads it in a hidden frame on this site's origin, which
// has no page. Only the names in the manifest's "actions.agentTools" reach a partner's
// agents.
//
// It imports only the groomer's data and rules (js/site-store.js) and the booking window,
// never the page script.
import { SiteStore } from "../js/site-store.js";
import { BookingWindow } from "./booking-window.js";

/**
 * Shares two reads with every site, and the booking with Hudson Paws Lodge.
 *
 * - quote and open_slots: public prices and times, from the store's rules and a fresh
 *   store. The groomer's owner confirmed they return only public prices and times, so
 *   they are shared with every site ("*").
 * - book_groom: a write made in the groomer's own window, where the owner types the dog's
 *   name (booking-window.js).
 */
class BridgeActions {
  /**
   * Every site on the web, for the reads that return only what the public page shows.
   */
  static EVERY_SITE = ["*"];

  /**
   * Register the two shared reads and the booking.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(BridgeActions.quoteAction());
    actions.register(BridgeActions.openSlotsAction());
    actions.register(BookingWindow.definition());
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
   * Describe the shared price read. The page's quote has the same name, description and
   * input (tests check it).
   *
   * :return: The action definition.
   */
  static quoteAction() {
    return {
      name: "quote",
      description: "Price a groom from the dog's weight and coat, the service and the location: the size, each price line (service, coat surcharge, lodge visit fee) and the total, with today's date and weekday. Changes nothing. Call it for any price question.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["weightLb", "coat", "service", "location"],
        properties: {
          weightLb: {
            type: "number",
            minimum: 0,
            maximum: 300,
            description: "The dog's weight in pounds, as the visitor gave it.",
          },
          coat: {
            type: "string",
            enum: SiteStore.COATS.map((coat) => coat.id),
            description: "Coat: short, double (double coat) or long (long or curly).",
          },
          service: {
            type: "string",
            enum: SiteStore.SERVICES.map((service) => service.id),
            description: "bath (bath and brush), groom (full groom) or nails (nail trim).",
          },
          location: {
            type: "string",
            enum: SiteStore.LOCATIONS.map((place) => place.id),
            description: "salon, or lodge for a visit at Hudson Paws Lodge.",
          },
        },
      },
      execute: BridgeActions.quote,
    };
  }

  /**
   * Price a groom with the store's rule and today's date.
   *
   * :param args: {weightLb, coat, service, location}.
   * :return: The quote, or a refusal.
   */
  static quote(args) {
    const { weightLb, coat, service, location } = args ?? {};
    return SiteStore.publicQuote({ today: BridgeActions.today(), weightLb, coat, service, location });
  }

  /**
   * Describe the shared read of today, the catalog and free start times. The page's
   * open_slots has the same name, description and input (tests check it).
   *
   * :return: The action definition.
   */
  static openSlotsAction() {
    return {
      name: "open_slots",
      description: "Read today's date with its weekday, the bookable dates and the groomer's catalog: services, prices by size and coat, locations with hours and fees, closed days and dates. With a service and location, also the earliest 6 free start times on a day, or on several days from it; when those days have none, nextAvailable is the first later day that has some. Changes nothing. Call it first in each turn that needs today's date, such as to turn \"Feb 15\" or \"next Friday\" into YYYY-MM-DD, and before answering about times, hours, dates or what the groomer offers.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          service: {
            type: "string",
            enum: SiteStore.SERVICES.map((service) => service.id),
            description: "bath, groom or nails. Leave out, with location, to list no times.",
          },
          location: {
            type: "string",
            enum: SiteStore.LOCATIONS.map((place) => place.id),
            description: "salon or lodge. Leave out, with service, to list no times.",
          },
          date: {
            type: "string",
            format: "date",
            description: "First day to list, YYYY-MM-DD. Leave out for the location's next open day.",
          },
          days: {
            type: "integer",
            minimum: 1,
            maximum: 7,
            description: "How many days to list from date, 1 when left out.",
          },
        },
      },
      execute: BridgeActions.openSlots,
    };
  }

  /**
   * List free times from a fresh store, as a fresh page would, with today's date.
   *
   * :param args: {service?, location?, date?, days?}.
   * :return: The store's publicSlots result, or a refusal.
   */
  static openSlots(args) {
    const { service, location, date, days } = args ?? {};
    return new SiteStore().publicSlots({ today: BridgeActions.today(), service, location, date, days });
  }
}

// The bridge calls the module's registerActions export.
export const registerActions = BridgeActions.registerActions;

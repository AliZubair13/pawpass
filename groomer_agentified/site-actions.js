// Registers Suds & Snips' operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of App.page, the page object the page's own form uses, so
// the assistant and the page follow one set of rules (js/site-store.js). Operations return
// {ok: false, reason, field} when they refuse input, before changing anything, and throw
// only on unexpected failures, which the runtime reports as "unknown".
// The page loads js/page.js by this same URL, so both share one App.page.
import { App } from "./js/page.js";
import { SiteStore } from "./js/site-store.js";

/**
 * Describes the groomer's operations as actions the agents can call.
 *
 * The runtime validates arguments against inputSchema before execute runs, and asks the
 * visitor to confirm "irreversible" actions first (site.js shows that dialog).
 * bridge/bridge-actions.js shares quote and open_slots with the same descriptions and
 * input (tests check it).
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.quoteAction());
    actions.register(SiteActions.openSlotsAction());
    actions.register(SiteActions.bookGroomAction());
  }

  /**
   * Describe the price read.
   *
   * :return: The action definition.
   */
  static quoteAction() {
    return {
      name: "quote",
      description: "Price a groom from the dog's weight and coat, the service and the location: the size, each price line (service, coat surcharge, lodge visit fee) and the total, with today's date and weekday. Changes nothing. Call it for any price question.",
      effect: "read",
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
      execute: SiteActions.quote,
    };
  }

  /**
   * Price a groom without changing the page.
   *
   * :param args: {weightLb, coat, service, location}.
   * :return: The quote with today's date, or a refusal.
   */
  static quote(args) {
    return App.page.quoteOnly(args);
  }

  /**
   * Describe the read of today, the catalog and free start times.
   *
   * :return: The action definition.
   */
  static openSlotsAction() {
    return {
      name: "open_slots",
      description: "Read today's date with its weekday, the bookable dates and the groomer's catalog: services, prices by size and coat, locations with hours and fees, closed days and dates. With a service and location, also the earliest 6 free start times on a day, or on several days from it; when those days have none, nextAvailable is the first later day that has some. Changes nothing. Call it first in each turn that needs today's date, such as to turn \"Feb 15\" or \"next Friday\" into YYYY-MM-DD, and before answering about times, hours, dates or what the groomer offers.",
      effect: "read",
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
      execute: SiteActions.openSlots,
    };
  }

  /**
   * List free times without touching the page's picker.
   *
   * :param args: {service?, location?, date?, days?}.
   * :return: The listing, or a refusal.
   */
  static openSlots(args) {
    return App.page.slotsOnly(args);
  }

  /**
   * Describe the groom booking, which the visitor confirms first.
   *
   * :return: The action definition.
   */
  static bookGroomAction() {
    return {
      name: "book_groom",
      description: "Book a groom for one dog. First get the service, location, date and start time, the dog's weight and coat, and its name. In the turn you call it, first call website_open_slots for that service, location and date, and use a free time from its result: results from earlier turns are not kept. The browser asks the visitor to confirm. Returns the receipt with its reference, or ok false with the site's reason. It cannot be cancelled here.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service", "location", "date", "time", "weightLb", "coat", "dogName"],
        properties: {
          service: {
            type: "string",
            enum: SiteStore.SERVICES.map((service) => service.id),
            description: "bath, groom or nails.",
          },
          location: {
            type: "string",
            enum: SiteStore.LOCATIONS.map((place) => place.id),
            description: "salon or lodge.",
          },
          date: {
            type: "string",
            format: "date",
            description: "The day, YYYY-MM-DD, worked out from today's date in website_open_slots.",
          },
          time: {
            type: "string",
            maxLength: 5,
            description: "A free start time, HH:MM on a 24-hour clock, from website_open_slots.",
          },
          weightLb: {
            type: "number",
            minimum: 0,
            maximum: 300,
            description: "The dog's weight in pounds, as the visitor gave it.",
          },
          coat: {
            type: "string",
            enum: SiteStore.COATS.map((coat) => coat.id),
            description: "short, double or long.",
          },
          dogName: {
            type: "string",
            maxLength: 60,
            description: "The dog's name, as the visitor gave it.",
          },
        },
      },
      execute: SiteActions.bookGroom,
    };
  }

  /**
   * Book through the same method the page's Book groom button uses.
   *
   * :param args: The validated, visitor-confirmed arguments.
   * :return: {ok: true, receipt, ...state}, or {ok: false, reason, field}.
   */
  static bookGroom(args) {
    return App.page.bookAt(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;

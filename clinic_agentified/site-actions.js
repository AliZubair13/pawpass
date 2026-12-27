// Registers Riverside Animal Clinic's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
//
// Each action wraps a method of App.page, the page object the page's own forms use, so
// the assistant and the page follow one set of rules (js/site-store.js). Operations return
// {ok: false, reason, field} when they refuse input, before changing anything, and throw
// only on unexpected failures, which the runtime reports as "unknown".
// The page loads js/page.js by this same URL, so both share one App.page.
import { App } from "./js/page.js";
import { SiteStore } from "./js/site-store.js";

/**
 * Describes the clinic's operations as actions the agents can call.
 *
 * The runtime validates arguments against inputSchema before execute runs, and asks the
 * visitor to confirm "irreversible" actions first (site.js shows that dialog).
 */
class SiteActions {
  /**
   * The vaccine ids the clinic gives, so the model cannot invent one.
   */
  static VACCINE_IDS = SiteStore.VACCINES.map((vaccine) => vaccine.id);

  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.openSlotsAction());
    actions.register(SiteActions.checkVaccinesAction());
    actions.register(SiteActions.bookBoosterAction());
  }

  /**
   * The input of open_slots. The bridge's open_slots takes the same (tests check it).
   *
   * :return: The input schema.
   */
  static openSlotsSchema() {
    return {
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
    };
  }

  /**
   * The description of open_slots. The bridge's open_slots uses it too.
   */
  static OPEN_SLOTS_DESCRIPTION = "Read today's date with its weekday, the bookable dates, the earliest 6 free booster appointment times (slotId and time) by day, and the clinic's facts: vaccines with prices, hours, closed dates, address and walk-ins. With limit or before, it returns only the earliest free slots (slotId, date and time) and today's date, small enough to offer as choices. Changes nothing. Call it first in each turn that needs today's date, such as to turn \"Feb 15\" or \"next Friday\" into YYYY-MM-DD, and before answering about times, prices, hours or dates.";

  /**
   * Describe the read of free times and the clinic's public facts.
   *
   * :return: The action definition.
   */
  static openSlotsAction() {
    return {
      name: "open_slots",
      description: SiteActions.OPEN_SLOTS_DESCRIPTION,
      effect: "read",
      inputSchema: SiteActions.openSlotsSchema(),
      execute: SiteActions.openSlots,
    };
  }

  /**
   * List free times from the page's own store, with today's date.
   *
   * :param args: {fromDate?, days?, before?, limit?}.
   * :return: The listing, or a refusal.
   */
  static openSlots(args) {
    return App.page.openSlots(args);
  }

  /**
   * Describe the private vaccine check on the clinic's own page.
   *
   * :return: The action definition.
   */
  static checkVaccinesAction() {
    return {
      name: "check_vaccines",
      description: "Check whether a pet's vaccines are valid through a date, such as the last day of a boarding stay. Needs the pet ID and the owner's last name from the visitor. Returns only, per vaccine, valid true or false and the expiry date, or ok false with the site's reason. Changes nothing.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["petId", "ownerLastName", "vaccines", "validThrough"],
        properties: {
          petId: {
            type: "string",
            maxLength: 60,
            description: "Pet ID from the clinic card, as the visitor gave it, such as MAX-4821.",
          },
          ownerLastName: {
            type: "string",
            maxLength: 60,
            description: "The owner's last name, as the visitor gave it.",
          },
          vaccines: {
            type: "array",
            minItems: 1,
            maxItems: 3,
            items: {
              type: "string",
              enum: SiteActions.VACCINE_IDS,
            },
            description: "Vaccines to check.",
          },
          validThrough: {
            type: "string",
            format: "date",
            description: "Date each vaccine must be valid through, YYYY-MM-DD, today or later, worked out from today's date in website_open_slots. A date before today is refused. Never ask the visitor to type this format.",
          },
        },
      },
      execute: SiteActions.checkVaccines,
    };
  }

  /**
   * Check vaccine status without changing the page.
   *
   * :param args: {petId, ownerLastName, vaccines, validThrough}.
   * :return: {ok: true, validThrough, vaccines: [{name, valid, expires}]}, or a refusal.
   */
  static checkVaccines(args) {
    return App.page.vaccineStatus(args);
  }

  /**
   * Describe the booster booking, which the visitor confirms first.
   *
   * :return: The action definition.
   */
  static bookBoosterAction() {
    return {
      name: "book_booster",
      description: "Book a booster appointment for one pet. First get the time, the vaccines, the pet ID and the owner's last name. In the turn you call it, first call website_open_slots and use a slotId from its result: results from earlier turns are not kept. The browser asks the visitor to confirm. Returns the receipt with its reference, or ok false with the site's reason. It cannot be cancelled here.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slotId", "petId", "ownerLastName", "vaccines"],
        properties: {
          slotId: {
            type: "string",
            maxLength: 20,
            description: "A free slotId from website_open_slots, such as 2026-12-28T10:00.",
          },
          petId: {
            type: "string",
            maxLength: 60,
            description: "Pet ID from the clinic card, as the visitor gave it.",
          },
          ownerLastName: {
            type: "string",
            maxLength: 60,
            description: "The owner's last name, as the visitor gave it.",
          },
          vaccines: {
            type: "array",
            minItems: 1,
            maxItems: 3,
            items: {
              type: "string",
              enum: SiteActions.VACCINE_IDS,
            },
            description: "Vaccines to give.",
          },
        },
      },
      execute: SiteActions.bookBooster,
    };
  }

  /**
   * Book through the same method the page's Book appointment button uses.
   *
   * :param args: The validated, visitor-confirmed arguments.
   * :return: {ok: true, receipt, ...state}, or {ok: false, reason, field}.
   */
  static bookBooster(args) {
    return App.page.book(args);
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;

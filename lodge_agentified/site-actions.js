// Registers Hudson Paws Lodge's operations with the agent runtime.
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
 * Describes the lodge's operations as actions the agents can call.
 *
 * The runtime validates arguments against inputSchema before execute runs, and asks the
 * visitor to confirm "irreversible" actions first (site.js shows that dialog).
 * bridge/bridge-actions.js shares check_availability and quote_stay with the same
 * descriptions and input (tests check it).
 */
class SiteActions {
  /**
   * Register every site action with the runtime.
   *
   * :param actions: The runtime registry facade with a register(definition) method.
   */
  static registerActions(actions) {
    actions.register(SiteActions.getLodgeInfoAction());
    actions.register(SiteActions.checkAvailabilityAction());
    actions.register(SiteActions.quoteStayAction());
    actions.register(SiteActions.updateDraftAction());
    actions.register(SiteActions.holdBookingAction());
  }

  /**
   * A stay date's schema.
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
   * The schema of a dog's weight, suite and add-ons, shared by quote_stay and update_draft.
   *
   * :return: The properties.
   */
  static dogStayProperties() {
    return {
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
    };
  }

  /**
   * Describe the read of today, the catalog, availability and the draft.
   *
   * :return: The action definition.
   */
  static getLodgeInfoAction() {
    return {
      name: "get_lodge_info",
      description: "Read today's date with its weekday, the lodge's catalog (room sizes by weight and nightly rates, suite, peak periods, add-ons, multi-dog discount, deposit, stay limits), the vaccine policy, the bookable check-in dates, rooms left per size for the next 30 nights, stayDates (the stay's exact dates and the partner requests to send, with a note on using them), the draft booking with its version, the stays held in this page, and the partner sites with their links. Changes nothing. Call it first in each turn that needs today's date, such as to turn \"Feb 12\" or \"next Friday\" into YYYY-MM-DD, and before you change the draft or hold it.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {},
      },
      execute: SiteActions.getLodgeInfo,
    };
  }

  /**
   * Read through the page's read-only infoOnly.
   *
   * :return: The lodge's information.
   */
  static getLodgeInfo() {
    return App.page.infoOnly();
  }

  /**
   * Describe the availability read. bridge/bridge-actions.js shares the same definition.
   *
   * :return: The action definition.
   */
  static checkAvailabilityAction() {
    return {
      name: "check_availability",
      description: "Check whether rooms of one size are free on every night of a stay, with the rooms left each night and today's date. Changes nothing. When a night is full it refuses and names that night.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "checkOut", "size"],
        properties: {
          checkIn: SiteActions.dateSchema("Check-in date"),
          checkOut: SiteActions.dateSchema("Check-out date"),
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
      execute: SiteActions.checkAvailability,
    };
  }

  /**
   * Check rooms through the page's read-only availabilityOnly.
   *
   * :param args: {checkIn, checkOut, size, rooms?}.
   * :return: The availability, or a refusal.
   */
  static checkAvailability(args) {
    return App.page.availabilityOnly(args);
  }

  /**
   * Describe the price read. bridge/bridge-actions.js shares the same definition.
   *
   * :return: The action definition.
   */
  static quoteStayAction() {
    return {
      name: "quote_stay",
      description: "Price a stay for 1 to 3 dogs without changing the draft: each dog's room size, nightly rate with peak surcharges, suite and add-ons, the multi-dog discount, the total and the deposit, with today's date. Changes nothing. Call it for any price question.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["checkIn", "checkOut", "dogs"],
        properties: {
          checkIn: SiteActions.dateSchema("Check-in date"),
          checkOut: SiteActions.dateSchema("Check-out date"),
          dogs: {
            type: "array",
            minItems: 1,
            maxItems: SiteStore.MAX_DOGS,
            description: "The dogs, in order: the multi-dog discount applies from the second.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["weightLb"],
              properties: SiteActions.dogStayProperties(),
            },
          },
        },
      },
      execute: SiteActions.quoteStay,
    };
  }

  /**
   * Price through the page's read-only quoteOnly.
   *
   * :param args: {checkIn, checkOut, dogs}.
   * :return: The quote, or a refusal.
   */
  static quoteStay(args) {
    return App.page.quoteOnly(args);
  }

  /**
   * Describe the draft change.
   *
   * :return: The action definition.
   */
  static updateDraftAction() {
    const vaccineIds = SiteStore.VACCINES.map((vaccine) => vaccine.id);
    const date = {type: "string", format: "date"};
    return {
      name: "update_draft",
      description: "Fill in or change the draft booking on the page: stay dates, hold name, dogs. Call it only when the visitor asks to book or change the booking, or to record what the clinic reported for them. Before writing dates or dogs, check rooms with website_check_availability; if a night is full, write nothing until the visitor picks. Dogs replace the whole list: send every dog with all its details, from the draft in website_get_lodge_info plus the change. Vaccine expiry dates come from the certificate or a clinic result (clinicCheck only if it gave one); a pending booster only from a clinic booking the owner confirmed. Returns the draft with its new version.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          checkIn: SiteActions.dateSchema("Check-in date"),
          checkOut: SiteActions.dateSchema("Check-out date"),
          ownerName: {
            type: "string",
            maxLength: 60,
            description: "The name the stay is held under, as the visitor gave it.",
          },
          dogs: {
            type: "array",
            minItems: 1,
            maxItems: SiteStore.MAX_DOGS,
            description: "Every dog in the booking, in order.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "weightLb"],
              properties: {
                name: {
                  type: "string",
                  maxLength: SiteStore.MAX_NAME_LENGTH,
                  description: "The dog's name, as the visitor gave it.",
                },
                ...SiteActions.dogStayProperties(),
                vaccines: {
                  type: "object",
                  additionalProperties: false,
                  description: "Expiry dates, YYYY-MM-DD, from the certificate or the clinic. Leave out unknown ones.",
                  properties: Object.fromEntries(vaccineIds.map((id) => [id, date])),
                },
                clinicCheck: {
                  type: "object",
                  additionalProperties: false,
                  required: ["reference", "validThrough"],
                  description: "Optional: the RAC-CHK- reference and date checked through, as a clinic result gave them, never asked of the visitor; on or after check-out.",
                  properties: {reference: {type: "string", maxLength: 14}, validThrough: date},
                },
                pendingBoosters: {
                  type: "array",
                  maxItems: SiteStore.VACCINES.length,
                  description: "Boosters booked at the clinic for a vaccine that would lapse: the vaccine, the RAC- reference and the appointment date, from the clinic's booking result.",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["vaccine", "reference", "appointmentDate"],
                    properties: {
                      vaccine: {type: "string", enum: vaccineIds},
                      reference: {type: "string", maxLength: 10},
                      appointmentDate: date,
                    },
                  },
                },
              },
            },
          },
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The draft version you last saw. Leave out to change whatever the draft is now.",
          },
        },
      },
      execute: SiteActions.updateDraft,
    };
  }

  /**
   * Change the draft through the page's updateDraft.
   *
   * :param args: Any of {checkIn, checkOut, ownerName, dogs, expectedVersion}.
   * :return: {ok: true, version, draft}, or a refusal.
   */
  static updateDraft(args) {
    return App.page.updateDraft(args);
  }

  /**
   * Describe the hold, which cannot be undone in this page.
   *
   * :return: The action definition.
   */
  static holdBookingAction() {
    return {
      name: "hold_booking",
      description: "Hold the draft booking for 24 hours with the deposit due. In the turn you call it, first call website_get_lodge_info and pass its draft version as expectedVersion. The visitor confirms in a dialog first. The page refuses until every dog meets the vaccine policy or has a pending clinic booster. Returns the reference, the status (held, or held_pending_booster), the dates, total, deposit and any pending boosters.",
      effect: "irreversible",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["expectedVersion"],
        properties: {
          expectedVersion: {
            type: "integer",
            minimum: 0,
            description: "The draft version the visitor saw.",
          },
        },
      },
      execute: SiteActions.holdBooking,
    };
  }

  /**
   * Hold through the same method the page's Hold my booking button uses.
   *
   * :param args: The validated, visitor-confirmed {expectedVersion}.
   * :return: {ok: true, receipt, version}, or {ok: false, reason, field}.
   */
  static holdBooking(args) {
    const result = App.page.hold(args);
    if (!result.ok) {
      return result;
    }
    return {ok: true, receipt: result.receipt, version: result.version};
  }
}

// The runtime calls the module's registerActions export.
export const registerActions = SiteActions.registerActions;

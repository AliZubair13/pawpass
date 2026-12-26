// share_vaccine_status: a write Riverside Animal Clinic shares with Hudson Paws Lodge.
// bridge-actions.js registers it. The lodge's assistant passes only the vaccines and a
// valid-through date. The owner types the pet ID and last name in the clinic's window
// (clinic-window.js), and the lodge's chat gets back only, per vaccine, valid true or
// false and the expiry date, with a reference such as "RAC-CHK-7QK2MD".
import { SiteStore } from "../js/site-store.js";
import { ClinicWindow } from "./clinic-window.js";

/**
 * Shares a vaccine status check, made with the store's own rule (vaccineStatus).
 *
 * The window starts a fresh store, like a fresh page, so a booster booked on the clinic's
 * page or in another window does not count here.
 */
export class VaccineStatusWindow {
  /**
   * Describe the shared write.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "share_vaccine_status",
      description: "Ask the clinic whether a pet's vaccines are valid through a date, such as the last day of a stay. When another site asks for a vaccine check, call this first, with the vaccines and date its request gives and nothing read before it, then answer straight from its result. Pass only the vaccines and the date. A window opens on the clinic's site, where the owner types the pet ID and last name, so never ask for them or repeat them. It returns once the owner confirms or cancels there: per vaccine, valid true or false and the expiry date, with a reference, or ok false with the site's reason.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: ClinicWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["vaccines", "validThrough"],
        properties: {
          vaccines: {
            type: "array",
            minItems: 1,
            maxItems: 3,
            items: {
              type: "string",
              enum: SiteStore.VACCINES.map((vaccine) => vaccine.id),
            },
            description: "Vaccines to check.",
          },
          validThrough: {
            type: "string",
            format: "date",
            description: "Date each vaccine must be valid through, YYYY-MM-DD, today or later: the date the request gives. A date before today is refused. Only when it gives none, work it out from today's date in website_open_slots. Never ask the visitor to type this format.",
          },
        },
      },
      execute: VaccineStatusWindow.start,
    };
  }

  /**
   * Check the request with the store's rules, then ask the owner in the window.
   *
   * :param args: {vaccines, validThrough}.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the owner's cancel.
   */
  static start(args, context) {
    const store = new SiteStore({ seed: Date.now() % 2147483647 });
    const today = ClinicWindow.today();
    const check = SiteStore.checkStatusRequest({ ...args, today: today });
    if (!check.ok) {
      return check;
    }
    return ClinicWindow.open(VaccineStatusWindow.spec(store, args, check, today), context);
  }

  /**
   * The window's words and functions for this request.
   *
   * :param store: A fresh store.
   * :param args: {vaccines, validThrough}.
   * :param check: The passed checkStatusRequest result.
   * :param today: The date the request was checked on.
   * :return: The spec for ClinicWindow.open.
   */
  static spec(store, args, check, today) {
    return {
      heading: "Share your pet's vaccine status",
      sentence: "We will check the vaccines below against your pet's record and share only whether each is valid through the date, and when it expires.",
      summary: [
        ["Vaccines", check.ids.map(VaccineStatusWindow.vaccineName).join(", ")],
        ["Valid through", check.validThrough.label],
        ["Shared with the chat", "Valid or not, and the expiry date, for each vaccine, with a reference"],
      ],
      confirmLabel: "Share vaccine status",
      submit: VaccineStatusWindow.submit.bind(null, store, args, today),
      done: VaccineStatusWindow.doneLines,
      result: VaccineStatusWindow.result,
    };
  }

  /**
   * Run the store's check with the owner's details.
   *
   * :param store: The window's store.
   * :param args: {vaccines, validThrough}.
   * :param today: The date the request was checked on.
   * :param details: {petId, ownerLastName} from the form.
   * :return: The store's shareVaccineStatus result, or a refusal.
   */
  static submit(store, args, today, details) {
    return store.shareVaccineStatus({
      petId: details.petId,
      ownerLastName: details.ownerLastName,
      vaccines: args.vaccines,
      validThrough: args.validThrough,
      today: today,
    });
  }

  /**
   * The lines this window shows once the status is shared.
   *
   * :param result: The store's result.
   * :return: [label, value] lines.
   */
  static doneLines(result) {
    return [
      ["Reference", result.reference],
      ["Valid through", result.validThrough.label],
      ...result.vaccines.map((entry) => [
        VaccineStatusWindow.vaccineName(entry.name),
        `${entry.valid ? "Valid" : "Not valid"}, expires ${entry.expires.label}`,
      ]),
    ];
  }

  /**
   * What the calling assistant gets: the reference and, per vaccine, valid and expires.
   * Never the pet ID, the pet's name, breed or weight, or the owner's details.
   *
   * :param result: The store's result.
   * :return: The result for the chat.
   */
  static result(result) {
    return {
      ok: true,
      reference: result.reference,
      validThrough: result.validThrough,
      vaccines: result.vaccines.map((entry) => ({ name: entry.name, valid: entry.valid, expires: entry.expires })),
      note: "The owner typed the pet's details in the clinic's window, which has now closed.",
    };
  }

  /**
   * Find a vaccine's display name.
   *
   * :param id: The vaccine id.
   * :return: The name, such as "DHPP".
   */
  static vaccineName(id) {
    return SiteStore.findVaccine(id)?.name ?? id;
  }
}

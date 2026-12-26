// reserve_booster through the bridge: a write Riverside Animal Clinic shares with Hudson
// Paws Lodge. bridge-actions.js registers it. Its name differs from the page's own
// book_booster, so the desk can list it and make a partner's booking with no hop to
// appointments, while on the clinic's page only appointments can book. The lodge's
// assistant passes only the slot (its date and time, its slotId, or both) and the
// vaccine. The owner types the pet ID and last name in the clinic's window
// (clinic-window.js), and the lodge's chat gets back the reference, the slot's date and
// time, and the vaccine.
import { SiteStore } from "../js/site-store.js";
import { ClinicWindow } from "./clinic-window.js";

/**
 * Shares a booster booking, made with the store's own rules (checkBoosterRequest, then
 * bookAppointment, which runs checkBooking first).
 *
 * The window starts a fresh store, like a fresh page: it knows the clinic's fixed taken
 * slots, not ones booked on the clinic's page or in another window.
 */
export class BoosterWindow {
  /**
   * Describe the shared write. It has the page's action name, with only what another
   * site's assistant may pass.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "reserve_booster",
      description: "Book one booster appointment at the clinic for another site's visitor. Pass the date and time the request gives (the time as HH:MM or as listed, such as 9:00 AM), or its slotId, or both: they must name the same slot. If it gives no time, first call website_open_slots in the same turn and use a free one from its result. Pass only the slot and the vaccine. A window opens on the clinic's site, where the owner checks it and types the pet ID and last name, so never ask for them or repeat them. It returns once the owner confirms or cancels there: the reference, date and time, and vaccine, or ok false with the site's reason.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: ClinicWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["vaccine"],
        properties: {
          date: {
            type: "string",
            format: "date",
            description: "The day of the picked time, YYYY-MM-DD.",
          },
          time: {
            type: "string",
            maxLength: 8,
            description: "The picked start time, HH:MM on a 24-hour clock or as listed, such as 9:00 AM.",
          },
          slotId: {
            type: "string",
            maxLength: 20,
            description: "Optional: the picked slotId, such as 2026-12-28T09:00, if the request gives one.",
          },
          vaccine: {
            type: "string",
            enum: SiteStore.VACCINES.map((vaccine) => vaccine.id),
            description: "The vaccine to give.",
          },
        },
      },
      execute: BoosterWindow.start,
    };
  }

  /**
   * Check the slot and vaccine with the store's rules, then ask the owner in the window.
   *
   * :param args: {date, time, slotId, vaccine}: a date and time, a slotId, or both.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the owner's cancel.
   */
  static start(args, context) {
    // A date and time, a slotId, or both, turned into one slotId by the store's own rule.
    const named = SiteStore.slotIdFor(args);
    if (!named.ok) {
      return named;
    }
    const request = { slotId: named.slotId, vaccine: args.vaccine };
    const store = new SiteStore({ seed: Date.now() % 2147483647 });
    const today = ClinicWindow.today();
    const check = store.checkBoosterRequest({ today: today, slotId: request.slotId, vaccines: [request.vaccine] });
    if (!check.ok) {
      return check;
    }
    return ClinicWindow.open(BoosterWindow.spec(store, request, check, today), context);
  }

  /**
   * The window's words and functions for this request.
   *
   * :param store: A fresh store.
   * :param args: {slotId, vaccine}.
   * :param check: The passed checkBoosterRequest result.
   * :param today: The date the request was checked on.
   * :return: The spec for ClinicWindow.open.
   */
  static spec(store, args, check, today) {
    const item = check.vaccines[0];
    return {
      heading: "Book a booster",
      sentence: "We will book this booster appointment for your pet.",
      summary: [
        ["When", `${check.slot.dateLabel} at ${check.slot.timeLabel} (${check.slot.durationMinutes} minutes)`],
        ["Vaccine", `${item.displayName} ${item.price}`],
        ["Payment", `${check.total}, paid at the visit`],
        ["Renews through", check.renewsThrough.label],
        ["Cancelling", "Bookings cannot be cancelled online."],
      ],
      confirmLabel: "Book appointment",
      submit: BoosterWindow.submit.bind(null, store, args, today),
      done: BoosterWindow.doneLines,
      result: BoosterWindow.result,
    };
  }

  /**
   * Book with the owner's details, through the store's own booking.
   *
   * :param store: The window's store.
   * :param args: {slotId, vaccine}.
   * :param today: The date the request was checked on.
   * :param details: {petId, ownerLastName} from the form.
   * :return: The store's receipt, or a refusal.
   */
  static submit(store, args, today, details) {
    return store.bookAppointment({
      today: today,
      slotId: args.slotId,
      petId: details.petId,
      ownerLastName: details.ownerLastName,
      vaccines: [args.vaccine],
    });
  }

  /**
   * The lines this window shows once the booster is booked. The owner sees the pet's
   * name here; the chat does not.
   *
   * :param receipt: The store's receipt.
   * :return: [label, value] lines.
   */
  static doneLines(receipt) {
    const item = receipt.vaccines[0];
    return [
      ["Reference", receipt.reference],
      ["When", `${receipt.slot.dateLabel} at ${receipt.slot.timeLabel}`],
      ["Pet", receipt.pet.name],
      ["Vaccine", `${item.displayName} ${item.price}, renewed through ${item.renewedThrough.label}`],
      ["Payment", `${receipt.total}, paid at the visit`],
    ];
  }

  /**
   * What the calling assistant gets: the reference, the slot's date and time, and the
   * vaccine. Never the pet ID, the pet's name or the owner's details.
   *
   * :param receipt: The store's receipt.
   * :return: The result for the chat.
   */
  static result(receipt) {
    const item = receipt.vaccines[0];
    return {
      ok: true,
      reference: receipt.reference,
      status: receipt.status,
      date: { date: receipt.slot.date, label: receipt.slot.dateLabel },
      time: { time: receipt.slot.time, label: receipt.slot.timeLabel },
      vaccine: { name: item.name, displayName: item.displayName },
      note: "Booked. The owner typed the pet's details in the clinic's window, which has now closed.",
    };
  }
}

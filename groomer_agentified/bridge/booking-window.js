// book_groom through the bridge: a write Suds & Snips shares with Hudson Paws Lodge.
// bridge-actions.js registers it. The lodge's assistant passes only the service,
// location, date and time, and the dog's weight and coat. The owner types the dog's name
// in the groomer's window (groom-window.js), and the lodge's chat gets back the
// reference, the date and time, the location and the price.
import { SiteStore } from "../js/site-store.js";
import { GroomWindow } from "./groom-window.js";

/**
 * Shares a groom booking, made with the store's own rules (checkGroomRequest, then
 * bookGroom, which runs checkBooking first).
 *
 * The window starts a fresh store, like a fresh page: it knows the groomer's fixed taken
 * times, not ones booked on the groomer's page or in another window.
 */
export class BookingWindow {
  /**
   * Describe the shared write. It has the page's action name, with only what another
   * site's assistant may pass.
   *
   * :return: The action definition.
   */
  static definition() {
    return {
      name: "book_groom",
      description: "Book a groom for one dog. In the turn you call it, first call website_open_slots for that service, location and date, and use a free time from its result. Pass only the service, location, date, time, weight and coat. A window opens on the groomer's site, where the owner checks it and types the dog's name, so never ask for it or repeat it. It returns once the owner confirms or cancels there: the reference, date, time, location and price, or ok false with the site's reason.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: GroomWindow.CALLERS,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["service", "location", "date", "time", "weightLb", "coat"],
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
            description: "The dog's weight in pounds.",
          },
          coat: {
            type: "string",
            enum: SiteStore.COATS.map((coat) => coat.id),
            description: "short, double or long.",
          },
        },
      },
      execute: BookingWindow.start,
    };
  }

  /**
   * Turn the request into the store's input, without the dog's name.
   *
   * :param args: The validated request.
   * :param today: Today's date.
   * :return: The store's booking input.
   */
  static input(args, today) {
    const slotId = typeof args.date === "string" && typeof args.time === "string" ? `${args.date}T${args.time}` : "";
    return {
      today: today,
      slotId: slotId,
      service: args.service,
      weightLb: args.weightLb,
      coat: args.coat,
      location: args.location,
    };
  }

  /**
   * Check the request with the store's rules, then ask the owner in the window.
   *
   * :param args: {service, location, date, time, weightLb, coat}.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A refusal now, or a promise of the result or the owner's cancel.
   */
  static start(args, context) {
    const store = new SiteStore({ seed: Date.now() % 2147483647 });
    const input = BookingWindow.input(args, GroomWindow.today());
    const check = store.checkGroomRequest(input);
    if (!check.ok) {
      return check;
    }
    return GroomWindow.open(BookingWindow.spec(store, input, check), context);
  }

  /**
   * The window's words and functions for this request.
   *
   * :param store: A fresh store.
   * :param input: The store's booking input, without the dog's name.
   * :param check: The passed checkGroomRequest result.
   * :return: The spec for GroomWindow.open.
   */
  static spec(store, input, check) {
    const quote = check.quote;
    return {
      heading: "Book a groom",
      sentence: "We will book this groom for your dog.",
      summary: [
        ["Service", `${quote.service.name}, ${quote.minutes} minutes`],
        ["Where", `${quote.location.name}, ${quote.location.address}`],
        ["When", `${check.slot.label}, ${check.slot.timeLabel} to ${check.slot.endLabel}`],
        ["Dog", `${SiteStore.SIZES.find((size) => size.id === quote.size).name} (${input.weightLb} lb), ${quote.coat.name.toLowerCase()}`],
        ...quote.lines.map((line) => [line.label, line.amount]),
        ["Total", `${quote.total}, paid at the groom`],
        ["Cancelling", "Bookings cannot be cancelled online."],
      ],
      confirmLabel: "Book the groom",
      submit: BookingWindow.submit.bind(null, store, input),
      done: BookingWindow.doneLines,
      result: BookingWindow.result,
    };
  }

  /**
   * Book with the dog's name, through the store's own booking.
   *
   * :param store: The window's store.
   * :param input: The store's booking input, without the dog's name.
   * :param details: {dogName} from the form.
   * :return: The store's receipt, or a refusal.
   */
  static submit(store, input, details) {
    return store.bookGroom({ ...input, dogName: details.dogName });
  }

  /**
   * The lines this window shows once the groom is booked. The owner sees the dog's name
   * here; the chat does not.
   *
   * :param receipt: The store's receipt.
   * :return: [label, value] lines.
   */
  static doneLines(receipt) {
    return [
      ["Reference", receipt.reference],
      ["Dog", receipt.dogName],
      ["Service", receipt.service.name],
      ["Where", `${receipt.location.name}, ${receipt.location.address}`],
      ["When", `${receipt.slot.label}, ${receipt.slot.timeLabel} to ${receipt.slot.endLabel}`],
      ["Total", `${receipt.total}, paid at the groom`],
    ];
  }

  /**
   * What the calling assistant gets: the reference, the date and time, the location and
   * the price. Never the dog's name.
   *
   * :param receipt: The store's receipt.
   * :return: The result for the chat.
   */
  static result(receipt) {
    return {
      ok: true,
      reference: receipt.reference,
      status: receipt.status,
      service: { id: receipt.service.id, name: receipt.service.name },
      date: { date: receipt.slot.date, label: receipt.slot.label },
      time: { time: receipt.slot.time, label: receipt.slot.timeLabel, endLabel: receipt.slot.endLabel },
      location: { id: receipt.location.id, name: receipt.location.name, address: receipt.location.address },
      price: { totalCents: receipt.totalCents, total: receipt.total, payment: receipt.payment },
      note: "Booked. The owner typed the dog's name in the groomer's window, which has now closed.",
    };
  }
}

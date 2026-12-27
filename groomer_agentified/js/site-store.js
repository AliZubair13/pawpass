// Suds & Snips: the business data and every rule for prices, slots and grooming
// bookings, at the salon and on visits to Hudson Paws Lodge. A pure ES module: no DOM, no
// network and no clock. Every rule that depends on the date takes `today`
// ("YYYY-MM-DD") from the caller, so it imports and runs the same way in Node and in a
// browser.

/**
 * Holds the groomer's data and rules, and the bookings made in one page.
 *
 * The business data are static fields. An instance keeps the grooms booked in this page.
 * Every operation checks its whole input first, refuses by returning
 * {ok: false, reason, field} and changes nothing then. Money is integer cents; results
 * also carry display strings such as "$55.00". Dates are "YYYY-MM-DD" strings with labels
 * such as "Tue, Dec 22, 2026".
 *
 * Each location has one groomer, so a booking takes its whole time span there: a bath at
 * 9:00 blocks a nail trim at 9:15. Some 30-minute blocks are pre-booked, picked from a
 * hash of the location, date and time, so the slots look the same on every load.
 */
export class SiteStore {
  /**
   * The business itself.
   */
  static BUSINESS = {
    name: "Suds & Snips",
    kind: "Dog grooming",
    referencePrefix: "SNS-",
    demoNotice: "Demo business. Bookings are simulated and no payment is taken.",
  };

  /**
   * Size classes by weight in pounds, the same as Hudson Paws Lodge: small under 25,
   * medium 25 to 60, large over 60.
   */
  static SIZES = [
    { id: "small", name: "Small", description: "under 25 lb" },
    { id: "medium", name: "Medium", description: "25 to 60 lb" },
    { id: "large", name: "Large", description: "over 60 lb" },
  ];
  static MEDIUM_MIN_LB = 25;
  static MEDIUM_MAX_LB = 60;
  static MAX_WEIGHT_LB = 250;

  /**
   * Services. Prices in cents by size, or one flat price. The coat surcharge applies to
   * the services that wash or cut the coat, not to a nail trim.
   */
  static SERVICES = [
    {
      id: "bath",
      name: "Bath and brush",
      minutes: 60,
      prices: { small: 4000, medium: 5500, large: 7000 },
      coatSurcharge: true,
      description: "Warm bath, blow-dry, brush-out and ear clean.",
    },
    {
      id: "groom",
      name: "Full groom",
      minutes: 90,
      prices: { small: 6000, medium: 8000, large: 10000 },
      coatSurcharge: true,
      description: "Everything in the bath, plus a haircut and tidy-up to your style.",
    },
    {
      id: "nails",
      name: "Nail trim",
      minutes: 15,
      prices: { small: 1500, medium: 1500, large: 1500 },
      coatSurcharge: false,
      description: "Clip and file, any size.",
    },
  ];

  /**
   * Coat types and their surcharge in cents.
   */
  static COATS = [
    { id: "short", name: "Short", surchargeCents: 0 },
    { id: "double", name: "Double coat", surchargeCents: 1500 },
    { id: "long", name: "Long or curly", surchargeCents: 2000 },
  ];

  /**
   * Where grooms happen. Hours by weekday (0 is Sunday), "HH:MM" on a 24-hour clock, or
   * null when closed. Visits at Hudson Paws Lodge add a fee, so dogs leave the lodge clean
   * on checkout morning.
   */
  static LOCATIONS = [
    {
      id: "salon",
      name: "Suds & Snips salon",
      where: "at the salon",
      address: "22 Mill Street, Riverbend",
      visitFeeCents: 0,
      hours: { open: "09:00", close: "17:00" },
      days: [2, 3, 4, 5, 6],
      preBookedOneIn: 4,
    },
    {
      id: "lodge",
      name: "Visit at Hudson Paws Lodge",
      where: "at Hudson Paws Lodge",
      address: "14 Towpath Lane, Riverbend",
      visitFeeCents: 1000,
      hours: { open: "08:00", close: "11:00" },
      days: [2, 3, 4, 5, 6],
      preBookedOneIn: 3,
    },
  ];

  /**
   * Holidays both locations are closed on, besides Sundays and Mondays.
   */
  static CLOSED_DATES = [
    { date: "2026-12-25", name: "Christmas Day" },
    { date: "2027-01-01", name: "New Year's Day" },
  ];

  /**
   * How far ahead grooms can be booked, counted from today.
   */
  static MAX_ADVANCE_DAYS = 60;

  /**
   * The most free start times any list gives, earliest first, so the assistant can
   * offer them all as choices.
   */
  static SLOT_LIST_MAX = 6;

  /**
   * The length of the pre-booked blocks, in minutes.
   */
  static BLOCK_MINUTES = 30;

  static WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  static WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  static MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  static REFERENCE_CHARACTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  static DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  static SLOT_ID = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
  static DAY_MS = 86400000;
  static MAX_NAME_LENGTH = 40;

  /**
   * Start with no grooms booked in this page.
   *
   * :param options.seed: A whole number that fixes the sequence of new references, so
   *   tests are repeatable. Any value works for the page.
   */
  constructor(input) {
    const { seed = 20261220 } = input ?? {};
    this.bookings = [];
    this.seed = Number.isInteger(seed) ? seed >>> 0 : 20261220;
  }

  // ---- Helpers: copies, refusals, money, dates and times ------------------------

  /**
   * Copy plain data, so callers never hold a live object.
   *
   * :param value: Plain JSON data.
   * :return: A deep copy.
   */
  static copy(value) {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  /**
   * Build a refusal: nothing changed, and the reason says what to fix.
   *
   * :param reason: The message for the visitor.
   * :param field: The input the message is about.
   * :param extra: More facts to return with it, or undefined.
   * :return: The refusal.
   */
  static refusal(reason, field, extra) {
    return { ok: false, reason: reason, field: field, ...(extra || {}) };
  }

  /**
   * Format integer cents as the page shows them, such as "$55.00".
   *
   * :param cents: The amount in cents.
   * :return: The amount in US dollars.
   */
  static money(cents) {
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    const dollars = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${sign}$${dollars}.${String(abs % 100).padStart(2, "0")}`;
  }

  /**
   * Tell whether a value is a real calendar date written as "YYYY-MM-DD".
   *
   * :param value: Any value.
   * :return: True for a valid date string.
   */
  static isDate(value) {
    if (typeof value !== "string") {
      return false;
    }
    const match = SiteStore.DATE.exec(value);
    if (!match) {
      return false;
    }
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return date.toISOString().slice(0, 10) === value;
  }

  /**
   * Count days since 1970-01-01 for a valid date string, in UTC so no time zone shifts it.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: The day number.
   */
  static dayNumber(date) {
    const [year, month, day] = date.split("-").map(Number);
    return Math.round(Date.UTC(year, month - 1, day) / SiteStore.DAY_MS);
  }

  /**
   * Move a date by whole days.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :param days: Days to add, negative to go back.
   * :return: The new "YYYY-MM-DD" date.
   */
  static addDays(date, days) {
    return new Date((SiteStore.dayNumber(date) + days) * SiteStore.DAY_MS).toISOString().slice(0, 10);
  }

  /**
   * Find the weekday of a date, 0 for Sunday.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: The weekday number.
   */
  static weekday(date) {
    return new Date(SiteStore.dayNumber(date) * SiteStore.DAY_MS).getUTCDay();
  }

  /**
   * Label a date as the page shows it, such as "Tue, Dec 22, 2026".
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: The label.
   */
  static dateLabel(date) {
    const day = new Date(SiteStore.dayNumber(date) * SiteStore.DAY_MS);
    return `${SiteStore.WEEKDAYS[day.getUTCDay()]}, ${SiteStore.MONTHS[day.getUTCMonth()]} ` +
      `${day.getUTCDate()}, ${day.getUTCFullYear()}`;
  }

  /**
   * Pair a date with its label.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: {date, label}.
   */
  static dated(date) {
    return { date: date, label: SiteStore.dateLabel(date) };
  }
  /**
   * Write a moment's local calendar date as "YYYY-MM-DD". The caller passes the moment,
   * so no rule here reads the clock.
   *
   * :param moment: A Date.
   * :return: The local date.
   */
  static dateOf(moment) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
  }


  /**
   * Turn "HH:MM" into minutes after midnight.
   *
   * :param time: "HH:MM".
   * :return: Minutes.
   */
  static minutes(time) {
    const [hours, minutes] = time.split(":").map(Number);
    return hours * 60 + minutes;
  }

  /**
   * Turn minutes after midnight into "HH:MM".
   *
   * :param total: Minutes.
   * :return: "HH:MM".
   */
  static clock(total) {
    return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  }

  /**
   * Label a 24-hour time as "9:30 AM".
   *
   * :param time: "HH:MM".
   * :return: The label.
   */
  static timeLabel(time) {
    const [hours, minutes] = time.split(":").map(Number);
    const suffix = hours < 12 ? "AM" : "PM";
    return `${hours % 12 === 0 ? 12 : hours % 12}:${String(minutes).padStart(2, "0")} ${suffix}`;
  }

  /**
   * Hash a text to a 32-bit number (FNV-1a), for the fixed pre-booked blocks.
   *
   * :param text: The text.
   * :return: The hash.
   */
  static hash(text) {
    let value = 0x811c9dc5;
    for (let index = 0; index < text.length; index += 1) {
      value ^= text.charCodeAt(index);
      value = Math.imul(value, 0x01000193) >>> 0;
    }
    return value;
  }

  /**
   * Find a service, coat or location by id.
   *
   * :param id: The id.
   * :return: The entry, or null.
   */
  static findService(id) {
    return SiteStore.SERVICES.find((entry) => entry.id === id) || null;
  }

  static findCoat(id) {
    return SiteStore.COATS.find((entry) => entry.id === id) || null;
  }

  static findLocation(id) {
    return SiteStore.LOCATIONS.find((entry) => entry.id === id) || null;
  }

  // ---- Input checks -------------------------------------------------------------

  /**
   * Find the size class for a weight: small under 25 lb, medium 25 to 60 lb, large over 60.
   *
   * :param weightLb: The weight in pounds.
   * :return: {ok: true, size, name, description}, or a refusal.
   */
  static sizeFor(weightLb) {
    if (typeof weightLb !== "number" || !Number.isFinite(weightLb) || weightLb <= 0) {
      return SiteStore.refusal("Enter the dog's weight in pounds, as a number above 0.", "weightLb");
    }
    if (weightLb > SiteStore.MAX_WEIGHT_LB) {
      return SiteStore.refusal(`Enter a weight of at most ${SiteStore.MAX_WEIGHT_LB} lb.`, "weightLb");
    }
    let id = "medium";
    if (weightLb < SiteStore.MEDIUM_MIN_LB) {
      id = "small";
    } else if (weightLb > SiteStore.MEDIUM_MAX_LB) {
      id = "large";
    }
    const size = SiteStore.SIZES.find((entry) => entry.id === id);
    return { ok: true, size: id, name: size.name, description: size.description };
  }

  /**
   * Check a service id.
   *
   * :param service: The id.
   * :return: A refusal, or null.
   */
  static checkService(service) {
    if (SiteStore.findService(service) === null) {
      const ids = SiteStore.SERVICES.map((entry) => entry.id).join(", ");
      return SiteStore.refusal(`Choose a service: ${ids}.`, "service");
    }
    return null;
  }

  /**
   * Check a location id.
   *
   * :param location: The id.
   * :return: A refusal, or null.
   */
  static checkLocation(location) {
    if (SiteStore.findLocation(location) === null) {
      return SiteStore.refusal('Choose a location: "salon" or "lodge".', "location");
    }
    return null;
  }

  /**
   * Work out the dates open for booking: from tomorrow up to MAX_ADVANCE_DAYS ahead.
   *
   * :param today: Today's date, already checked.
   * :return: {earliest, latest} as "YYYY-MM-DD" dates.
   */
  static bookableRange(today) {
    return { earliest: SiteStore.addDays(today, 1), latest: SiteStore.addDays(today, SiteStore.MAX_ADVANCE_DAYS) };
  }

  /**
   * Check a date against today's bookable range. A date before today is refused with
   * today's date and the year to check, since it is most often a mistyped year.
   *
   * :param date: The date.
   * :param today: Today's date, already checked.
   * :param field: The field name for a refusal.
   * :return: A refusal, or null.
   */
  static checkBookableDate(date, today, field) {
    const { earliest, latest } = SiteStore.bookableRange(today);
    if (date < today) {
      return SiteStore.refusal(
        `${date} (${SiteStore.dateLabel(date)}) is in the past: today is ${today} (${SiteStore.dateLabel(today)}). ` +
        `Check the year, and choose a day from ${SiteStore.dateLabel(earliest)} on.`, field);
    }
    if (date < earliest) {
      return SiteStore.refusal(`Grooms can be booked from ${SiteStore.dateLabel(earliest)}.`, field);
    }
    if (date > latest) {
      return SiteStore.refusal(
        `Grooms can be booked up to ${SiteStore.MAX_ADVANCE_DAYS} days ahead, by ${SiteStore.dateLabel(latest)}.`, field);
    }
    return null;
  }

  // ---- Prices -------------------------------------------------------------------

  /**
   * Price a groom: the service for the dog's size, the coat surcharge where it applies,
   * and the visit fee at the lodge.
   *
   * :param input.weightLb: The dog's weight in pounds.
   * :param input.coat: "short", "double" or "long".
   * :param input.service: "bath", "groom" or "nails".
   * :param input.location: "salon" or "lodge".
   * :return: {ok: true, size, service, coat, location, minutes, lines, totalCents, total},
   *   or a refusal.
   */
  static quote(input) {
    const { weightLb, coat, service, location } = input ?? {};
    const size = SiteStore.sizeFor(weightLb);
    if (!size.ok) {
      return size;
    }
    if (SiteStore.findCoat(coat) === null) {
      return SiteStore.refusal('Choose a coat: "short", "double" or "long".', "coat");
    }
    const serviceProblem = SiteStore.checkService(service);
    if (serviceProblem) {
      return serviceProblem;
    }
    const locationProblem = SiteStore.checkLocation(location);
    if (locationProblem) {
      return locationProblem;
    }
    const chosen = SiteStore.findService(service);
    const coatType = SiteStore.findCoat(coat);
    const place = SiteStore.findLocation(location);
    const line = (label, cents) => ({ label: label, cents: cents, amount: SiteStore.money(cents) });
    const lines = [line(`${chosen.name}, ${size.name.toLowerCase()} dog`, chosen.prices[size.size])];
    const coatCents = chosen.coatSurcharge ? coatType.surchargeCents : 0;
    if (coatCents > 0) {
      lines.push(line(`${coatType.name} surcharge`, coatCents));
    }
    if (place.visitFeeCents > 0) {
      lines.push(line("Lodge visit fee", place.visitFeeCents));
    }
    const totalCents = lines.reduce((total, entry) => total + entry.cents, 0);
    return {
      ok: true,
      size: size.size,
      service: { id: chosen.id, name: chosen.name },
      coat: { id: coatType.id, name: coatType.name },
      location: { id: place.id, name: place.name, where: place.where, address: place.address },
      minutes: chosen.minutes,
      serviceCents: chosen.prices[size.size],
      servicePrice: SiteStore.money(chosen.prices[size.size]),
      coatSurchargeCents: coatCents,
      coatSurcharge: SiteStore.money(coatCents),
      visitFeeCents: place.visitFeeCents,
      visitFee: SiteStore.money(place.visitFeeCents),
      lines: lines,
      totalCents: totalCents,
      total: SiteStore.money(totalCents),
    };
  }

  /**
   * The same as SiteStore.quote, on an instance.
   *
   * :param input: {weightLb, coat, service, location}.
   * :return: The quote, or a refusal.
   */
  quote(input) {
    return SiteStore.quote(input);
  }

  // ---- Hours and slots ----------------------------------------------------------

  /**
   * Find a location's hours on a date.
   *
   * :param location: The location id, already checked.
   * :param date: A "YYYY-MM-DD" date.
   * :return: {open, close}, or {closed: reason}.
   */
  static hoursOn(location, date) {
    const holiday = SiteStore.CLOSED_DATES.find((entry) => entry.date === date);
    if (holiday) {
      return { closed: `Closed for ${holiday.name}` };
    }
    const place = SiteStore.findLocation(location);
    const weekday = SiteStore.weekday(date);
    if (!place.days.includes(weekday)) {
      return { closed: `Closed on ${SiteStore.WEEKDAY_NAMES[weekday]}s` };
    }
    return { ...place.hours };
  }

  /**
   * Find the next date from tomorrow a location is open.
   *
   * :param today: Today's date.
   * :param location: The location id.
   * :return: The date, or null when none is open in the booking window.
   */
  static nextOpenDate(today, location) {
    for (let offset = 1; offset <= SiteStore.MAX_ADVANCE_DAYS; offset += 1) {
      const date = SiteStore.addDays(today, offset);
      if (!SiteStore.hoursOn(location, date).closed) {
        return date;
      }
    }
    return null;
  }

  /**
   * List a service's start times at a location on a date: back to back from opening,
   * each lasting the service's length and ending by closing time.
   *
   * :param location: The location id, already checked.
   * :param date: A "YYYY-MM-DD" date.
   * :param service: The service id, already checked.
   * :return: The "HH:MM" start times, empty on a closed day.
   */
  static slotTimes(location, date, service) {
    const hours = SiteStore.hoursOn(location, date);
    if (hours.closed) {
      return [];
    }
    const length = SiteStore.findService(service).minutes;
    const times = [];
    for (let start = SiteStore.minutes(hours.open); start + length <= SiteStore.minutes(hours.close); start += length) {
      times.push(SiteStore.clock(start));
    }
    return times;
  }

  /**
   * Tell whether a 30-minute block was booked before this page opened.
   *
   * :param location: The location id.
   * :param date: The date.
   * :param blockStart: The block's start in minutes after midnight.
   * :return: True when pre-booked.
   */
  static isPreBookedBlock(location, date, blockStart) {
    const place = SiteStore.findLocation(location);
    return SiteStore.hash(`${location}|${date}T${SiteStore.clock(blockStart)}`) % place.preBookedOneIn === 0;
  }

  /**
   * Tell whether a time span at a location is free: it overlaps no pre-booked block and
   * no groom booked in this page.
   *
   * :param location: The location id.
   * :param date: The date.
   * :param start: The start in minutes after midnight.
   * :param end: The end in minutes after midnight.
   * :return: True when free.
   */
  isFree(location, date, start, end) {
    const block = SiteStore.BLOCK_MINUTES;
    for (let blockStart = Math.floor(start / block) * block; blockStart < end; blockStart += block) {
      if (SiteStore.isPreBookedBlock(location, date, blockStart)) {
        return false;
      }
    }
    return !this.bookings.some((booking) => booking.location === location && booking.date === date &&
      booking.start < end && start < booking.end);
  }

  /**
   * List the start times for a service at a location on one date, each marked free or
   * taken.
   *
   * :param input.today: Today's date.
   * :param input.date: The date, from tomorrow up to 60 days ahead.
   * :param input.service: The service id.
   * :param input.location: The location id.
   * :return: {ok: true, date, label, open, closedReason, hours, service, location, slots},
   *   or a refusal. A closed day has no slots.
   */
  openSlots(input) {
    const { today, date, service, location } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    if (!SiteStore.isDate(date)) {
      return SiteStore.refusal("Choose a date, written as YYYY-MM-DD.", "date");
    }
    const problem = SiteStore.checkBookableDate(date, today, "date") ??
      SiteStore.checkService(service) ?? SiteStore.checkLocation(location);
    if (problem) {
      return problem;
    }
    const hours = SiteStore.hoursOn(location, date);
    const chosen = SiteStore.findService(service);
    const place = SiteStore.findLocation(location);
    const slots = SiteStore.slotTimes(location, date, service).map((time) => {
      const start = SiteStore.minutes(time);
      const end = SiteStore.clock(start + chosen.minutes);
      return {
        slotId: `${date}T${time}`,
        time: time,
        timeLabel: SiteStore.timeLabel(time),
        end: end,
        endLabel: SiteStore.timeLabel(end),
        available: this.isFree(location, date, start, start + chosen.minutes),
      };
    });
    return {
      ok: true,
      ...SiteStore.dated(date),
      open: !hours.closed,
      closedReason: hours.closed ?? null,
      hours: hours.closed ? null : {
        open: hours.open,
        close: hours.close,
        label: `${SiteStore.timeLabel(hours.open)} to ${SiteStore.timeLabel(hours.close)}`,
      },
      service: { id: chosen.id, name: chosen.name, minutes: chosen.minutes },
      location: { id: place.id, name: place.name },
      slots: slots,
      availableCount: slots.filter((slot) => slot.available).length,
    };
  }

  // ---- Public reads for the assistant and other sites ---------------------------

  /**
   * Price a groom, with today's date so a caller can work out dates from it.
   *
   * :param input.today: Today's date.
   * :param input.weightLb: The dog's weight in pounds.
   * :param input.coat: The coat id.
   * :param input.service: The service id.
   * :param input.location: The location id.
   * :return: {ok: true, today, ...the quote}, or a refusal.
   */
  static publicQuote(input) {
    const { today, weightLb, coat, service, location } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const quote = SiteStore.quote({ weightLb, coat, service, location });
    if (!quote.ok) {
      return quote;
    }
    const { ok, ...rest } = quote;
    return { ok: true, today: SiteStore.dated(today), ...rest };
  }

  /**
   * Give today's date, the bookable range and the groomer's catalog, and, when a service
   * and location are given, their free start times on one or more days. It holds no
   * bookings' details, so another site may read it.
   *
   * :param input.today: Today's date.
   * :param input.service: The service id, or left out to list no times.
   * :param input.location: The location id, or left out to list no times.
   * :param input.date: The first day to list; the location's next open day when left out.
   * :param input.days: How many days to list from date, 1 by default, at most 7.
   * :return: {ok: true, today, bookable, catalog, times} with times null or
   *   {service, location, days: [{date, label, open, closedReason, hours, available}],
   *   availableCount, more, nextAvailable}, or a refusal. The days list the earliest
   *   SLOT_LIST_MAX free times in all; more is true when others were left out, and
   *   availableCount counts them all.
   */
  publicSlots(input) {
    const { today, service, location, date, days = 1 } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const { earliest, latest } = SiteStore.bookableRange(today);
    const result = {
      ok: true,
      today: SiteStore.dated(today),
      bookable: { earliest: SiteStore.dated(earliest), latest: SiteStore.dated(latest) },
      catalog: SiteStore.catalog(),
      times: null,
    };
    if (service === undefined && location === undefined && date === undefined) {
      return result;
    }
    const problem = SiteStore.checkService(service) ?? SiteStore.checkLocation(location);
    if (problem) {
      return problem;
    }
    if (!Number.isInteger(days) || days < 1 || days > 7) {
      return SiteStore.refusal("Days must be a whole number from 1 to 7.", "days");
    }
    const first = date ?? SiteStore.nextOpenDate(today, location);
    if (first === null) {
      return SiteStore.refusal("No day is open for booking in the next 60 days.", "date");
    }
    const list = [];
    let availableCount = 0;
    let shown = 0;
    for (let offset = 0; offset < days; offset += 1) {
      const day = SiteStore.isDate(first) ? SiteStore.addDays(first, offset) : first;
      if (offset > 0 && day > latest) {
        break;
      }
      const slots = this.openSlots({ today: today, date: day, service: service, location: location });
      if (!slots.ok) {
        return slots;
      }
      const free = slots.slots.filter((slot) => slot.available);
      const available = free.slice(0, Math.max(0, SiteStore.SLOT_LIST_MAX - shown)).map((slot) => ({
        time: slot.time,
        timeLabel: slot.timeLabel,
        endLabel: slot.endLabel,
      }));
      availableCount += free.length;
      shown += available.length;
      list.push({
        date: slots.date,
        label: slots.label,
        open: slots.open,
        closedReason: slots.closedReason,
        hours: slots.hours?.label ?? null,
        available: available,
      });
    }
    const place = SiteStore.findLocation(location);
    const chosen = SiteStore.findService(service);
    result.times = {
      service: { id: chosen.id, name: chosen.name, minutes: chosen.minutes },
      location: { id: place.id, name: place.name, address: place.address },
      days: list,
      availableCount: availableCount,
      more: availableCount > shown,
      nextAvailable: availableCount === 0 ? this.nextAvailableDay(today, list.at(-1).date, service, location) : null,
    };
    return result;
  }

  /**
   * Find the first bookable day after a date with a free start time for a service at a
   * location, for when the days asked for have none.
   *
   * :param today: Today's date.
   * :param after: The last day already listed.
   * :param service: The service id.
   * :param location: The location id.
   * :return: {date, label, hours, available: [{time, timeLabel, endLabel}]}, or null when
   *   no day up to the end of the bookable range has one.
   */
  nextAvailableDay(today, after, service, location) {
    const { earliest, latest } = SiteStore.bookableRange(today);
    let day = after < earliest ? earliest : SiteStore.addDays(after, 1);
    for (; day <= latest; day = SiteStore.addDays(day, 1)) {
      const slots = this.openSlots({ today: today, date: day, service: service, location: location });
      const available = slots.ok ? slots.slots.filter((slot) => slot.available) : [];
      if (available.length) {
        return {
          date: slots.date,
          label: slots.label,
          hours: slots.hours?.label ?? null,
          available: available.slice(0, SiteStore.SLOT_LIST_MAX).map((slot) => ({ time: slot.time, timeLabel: slot.timeLabel, endLabel: slot.endLabel })),
        };
      }
    }
    return null;
  }

  // ---- Booking a groom (irreversible) -------------------------------------------

  /**
   * Check, without changing anything, that a groom can be booked: the dog's details, the
   * price, and a free start time that fits the location's hours for the service.
   *
   * :param input.today: Today's date.
   * :param input.slotId: The start, such as "2026-12-22T09:00".
   * :param input.service: The service id.
   * :param input.weightLb: The dog's weight.
   * :param input.coat: The coat id.
   * :param input.location: The location id.
   * :param input.dogName: The dog's name.
   * :return: {ok: true, dogName, slot, quote}, or a refusal.
   */
  checkBooking(input) {
    const { today, dogName } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    if (typeof dogName !== "string" || dogName.trim() === "") {
      return SiteStore.refusal("Enter your dog's name.", "dogName");
    }
    if (dogName.trim().length > SiteStore.MAX_NAME_LENGTH) {
      return SiteStore.refusal(`A dog's name can be at most ${SiteStore.MAX_NAME_LENGTH} characters.`, "dogName");
    }
    const request = this.checkGroomRequest(input);
    if (!request.ok) {
      return request;
    }
    return { ok: true, dogName: dogName.trim(), slot: request.slot, quote: request.quote, payment: request.payment };
  }

  /**
   * Check every part of a booking except the dog's name: today, the price and a free
   * start time that fits the location's hours. Changes nothing. checkBooking runs it
   * after checking the name; the groomer's window runs it before the owner types one.
   *
   * :param input: The same as checkBooking; dogName is not read.
   * :return: {ok: true, slot, quote, payment}, or a refusal.
   */
  checkGroomRequest(input) {
    const { today, slotId, service, weightLb, coat, location } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const quote = SiteStore.quote({ weightLb, coat, service, location });
    if (!quote.ok) {
      return quote;
    }
    const match = SiteStore.SLOT_ID.exec(typeof slotId === "string" ? slotId : "");
    if (!match || !SiteStore.isDate(match[1])) {
      return SiteStore.refusal("Choose a start time.", "slotId");
    }
    const date = match[1];
    const time = `${match[2]}:${match[3]}`;
    const dateProblem = SiteStore.checkBookableDate(date, today, "slotId");
    if (dateProblem) {
      return dateProblem;
    }
    const hours = SiteStore.hoursOn(location, date);
    if (hours.closed) {
      return SiteStore.refusal(`${hours.closed}: ${SiteStore.dateLabel(date)}.`, "slotId");
    }
    const start = SiteStore.minutes(time);
    const end = start + quote.minutes;
    if (!SiteStore.slotTimes(location, date, service).includes(time)) {
      const where = quote.location.where[0].toUpperCase() + quote.location.where.slice(1);
      const lastStart = SiteStore.minutes(hours.close) - quote.minutes;
      const outside = start < SiteStore.minutes(hours.open) || end > SiteStore.minutes(hours.close);
      return SiteStore.refusal(outside
        ? `${where}, ${quote.service.name.toLowerCase()} appointments run from ${SiteStore.timeLabel(hours.open)} ` +
          `and must finish by ${SiteStore.timeLabel(hours.close)}, so the last start is ${SiteStore.timeLabel(SiteStore.clock(lastStart))}.`
        : `${SiteStore.timeLabel(time)} is not a start time for a ${quote.service.name.toLowerCase()}. ` +
          `Starts are every ${quote.minutes} minutes from ${SiteStore.timeLabel(hours.open)}.`, "slotId");
    }
    if (!this.isFree(location, date, start, end)) {
      return SiteStore.refusal(
        `${SiteStore.dateLabel(date)} at ${SiteStore.timeLabel(time)} is already taken ${quote.location.where}. ` +
        "Choose another time.", "slotId");
    }
    return {
      ok: true,
      slot: {
        slotId: slotId,
        ...SiteStore.dated(date),
        time: time,
        timeLabel: SiteStore.timeLabel(time),
        end: SiteStore.clock(end),
        endLabel: SiteStore.timeLabel(SiteStore.clock(end)),
        minutes: quote.minutes,
      },
      quote: quote,
      payment: "Paid at the groom",
    };
  }

  /**
   * Make the next reference, such as "SNS-7QK2MD", from this store's seeded sequence.
   *
   * :return: A reference no groom in this page uses yet.
   */
  nextReference() {
    const characters = SiteStore.REFERENCE_CHARACTERS;
    for (;;) {
      let reference = SiteStore.BUSINESS.referencePrefix;
      for (let index = 0; index < 6; index += 1) {
        // Mulberry32: a small, repeatable sequence; the reference only needs to look unique.
        this.seed = (this.seed + 0x6d2b79f5) >>> 0;
        let value = this.seed;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        value = ((value ^ (value >>> 14)) >>> 0) % characters.length;
        reference += characters[value];
      }
      if (!this.bookings.some((booking) => booking.reference === reference)) {
        return reference;
      }
    }
  }

  /**
   * Book a groom. Calls checkBooking first and changes nothing when it refuses. The time
   * span is then taken at that location.
   *
   * :param input: The same as checkBooking.
   * :return: The receipt, or a refusal.
   */
  bookGroom(input) {
    input = input ?? {};
    const check = this.checkBooking(input);
    if (!check.ok) {
      return check;
    }
    const reference = this.nextReference();
    const start = SiteStore.minutes(check.slot.time);
    const receipt = {
      ok: true,
      reference: reference,
      status: "booked",
      business: SiteStore.BUSINESS.name,
      dogName: check.dogName,
      slot: check.slot,
      service: check.quote.service,
      coat: check.quote.coat,
      size: check.quote.size,
      location: check.quote.location,
      lines: check.quote.lines,
      totalCents: check.quote.totalCents,
      total: check.quote.total,
      payment: check.payment,
      notice: SiteStore.BUSINESS.demoNotice,
    };
    this.bookings.push({
      reference: reference,
      location: check.quote.location.id,
      date: check.slot.date,
      start: start,
      end: start + check.slot.minutes,
      receipt: receipt,
    });
    return SiteStore.copy(receipt);
  }

  /**
   * Read the grooms booked in this page.
   *
   * :return: Copies of the receipts, oldest first.
   */
  bookedGrooms() {
    return SiteStore.copy(this.bookings.map((booking) => booking.receipt));
  }

  /**
   * Describe services, prices by size and coat, locations and hours.
   *
   * :return: Plain JSON.
   */
  static catalog() {
    const rate = (cents) => ({ cents: cents, display: SiteStore.money(cents) });
    return {
      business: SiteStore.BUSINESS.name,
      sizes: SiteStore.SIZES.map((size) => ({ ...size })),
      coats: SiteStore.COATS.map((coat) => ({ id: coat.id, name: coat.name, surcharge: rate(coat.surchargeCents) })),
      services: SiteStore.SERVICES.map((service) => ({
        id: service.id,
        name: service.name,
        minutes: service.minutes,
        description: service.description,
        coatSurcharge: service.coatSurcharge,
        flatPrice: service.coatSurcharge ? null : rate(service.prices.small),
        // Price by size, then coat, before any visit fee.
        prices: Object.fromEntries(SiteStore.SIZES.map((size) => [size.id, Object.fromEntries(
          SiteStore.COATS.map((coat) => [coat.id,
            rate(service.prices[size.id] + (service.coatSurcharge ? coat.surchargeCents : 0))]))])),
      })),
      locations: SiteStore.LOCATIONS.map((place) => ({
        id: place.id,
        name: place.name,
        address: place.address,
        visitFee: rate(place.visitFeeCents),
        days: place.days.map((day) => SiteStore.WEEKDAY_NAMES[day]),
        hours: `${SiteStore.timeLabel(place.hours.open)} to ${SiteStore.timeLabel(place.hours.close)}`,
      })),
      // Weekdays no location opens on, such as ["Sunday", "Monday"].
      closedWeekdays: SiteStore.WEEKDAY_NAMES.filter((name, day) =>
        !SiteStore.LOCATIONS.some((place) => place.days.includes(day))),
      closedDates: SiteStore.CLOSED_DATES.map((entry) => ({ ...SiteStore.dated(entry.date), name: entry.name })),
      maxAdvanceDays: SiteStore.MAX_ADVANCE_DAYS,
    };
  }
}

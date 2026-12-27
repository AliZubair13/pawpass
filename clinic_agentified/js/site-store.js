// Riverside Animal Clinic: the business data and every rule for slots, vaccine records
// and booster appointments. A pure ES module: no DOM, no network and no clock. Every rule
// that depends on the date takes `today` ("YYYY-MM-DD") from the caller, so it imports
// and runs the same way in Node and in a browser.

/**
 * Holds the clinic's data and rules, and the bookings and renewals made in one page.
 *
 * The business data are static fields. An instance keeps the mutable state: slots booked
 * in this page and vaccines renewed by those bookings. Every operation checks its whole
 * input first, refuses by returning {ok: false, reason, field} and changes nothing then.
 * Money is integer cents; results also carry display strings such as "$30.00". Dates
 * are "YYYY-MM-DD" strings with labels such as "Mon, Dec 21, 2026".
 *
 * Privacy: a pet's record is found only when the pet ID and the owner's last name both
 * match, and a miss gives one generic reason, so a guess cannot confirm that an ID
 * exists. vaccineStatus answers only, for each vaccine asked about, its name, whether it
 * is valid through the date given, and when it expires.
 */
export class SiteStore {
  /**
   * The business itself.
   */
  static BUSINESS = {
    name: "Riverside Animal Clinic",
    kind: "Veterinary clinic",
    referencePrefix: "RAC-",
    checkReferencePrefix: "RAC-CHK-",
    address: "3 Ferry Street, Riverbend",
    walkIns: "Walk-ins welcome for nail trims",
    demoNotice: "Demo business. Bookings are simulated and no payment is taken.",
  };

  /**
   * Vaccines given as boosters, with prices in cents.
   */
  static VACCINES = [
    { id: "rabies", name: "Rabies", priceCents: 3000, protects: "Rabies; required by law" },
    { id: "dhpp", name: "DHPP", priceCents: 4000, protects: "Distemper, hepatitis, parainfluenza and parvovirus" },
    { id: "bordetella", name: "Bordetella", priceCents: 3500, protects: "Kennel cough; needed for boarding and grooming" },
  ];

  /**
   * Every booster appointment takes one slot of this length.
   */
  static APPOINTMENT_MINUTES = 30;

  /**
   * A booster renews the vaccine for this many years from the appointment date.
   */
  static RENEWAL_YEARS = 1;

  /**
   * Opening hours by weekday (0 is Sunday), "HH:MM" on a 24-hour clock, or null when
   * closed. The last slot starts one appointment length before closing.
   */
  static HOURS = {
    0: null,
    1: { open: "09:00", close: "16:30" },
    2: { open: "09:00", close: "16:30" },
    3: { open: "09:00", close: "16:30" },
    4: { open: "09:00", close: "16:30" },
    5: { open: "09:00", close: "16:30" },
    6: { open: "09:00", close: "12:00" },
  };

  /**
   * Holidays the clinic is closed on.
   */
  static CLOSED_DATES = [
    { date: "2026-12-25", name: "Christmas Day" },
    { date: "2027-01-01", name: "New Year's Day" },
  ];

  /**
   * How far ahead appointments can be booked, counted from today.
   */
  static MAX_ADVANCE_DAYS = 60;

  /**
   * The short list of free slots (open_slots with limit or before): how many by default,
   * and the most any list of free times gives, so the assistant can offer them all as
   * choices. A larger limit, up to SLOT_LIST_ASK_MAX, still gives SLOT_LIST_MAX.
   */
  static SLOT_LIST_DEFAULT = 6;
  static SLOT_LIST_MAX = 6;
  static SLOT_LIST_ASK_MAX = 12;

  /**
   * About one slot in PRE_BOOKED_ONE_IN is already taken, picked from a hash of the
   * slot id, so the calendar looks the same on every load.
   */
  static PRE_BOOKED_ONE_IN = 3;

  /**
   * Demo pet records. Fictional. Vaccine dates are "YYYY-MM-DD".
   */
  static PETS = [
    {
      petId: "MAX-4821",
      ownerLastName: "Rivera",
      name: "Max",
      breed: "Golden retriever",
      weightLb: 72,
      vaccines: {
        rabies: { given: "2025-05-10", expires: "2028-05-10" },
        dhpp: { given: "2026-08-01", expires: "2027-08-01" },
        bordetella: { given: "2025-11-30", expires: "2026-11-30" },
      },
    },
    {
      petId: "LUNA-1107",
      ownerLastName: "Chen",
      name: "Luna",
      breed: "Miniature schnauzer",
      weightLb: 18,
      vaccines: {
        rabies: { given: "2025-10-15", expires: "2028-10-15" },
        dhpp: { given: "2026-10-01", expires: "2027-10-01" },
        bordetella: { given: "2026-10-20", expires: "2027-10-20" },
      },
    },
    {
      petId: "COOPER-3390",
      ownerLastName: "Patel",
      name: "Cooper",
      breed: "Border collie mix",
      weightLb: 45,
      vaccines: {
        rabies: { given: "2025-03-02", expires: "2028-03-02" },
        dhpp: { given: "2026-06-12", expires: "2027-06-12" },
        bordetella: { given: "2026-01-20", expires: "2027-01-20" },
      },
    },
  ];

  /**
   * The one reason given whenever a pet ID and last name do not match a record.
   */
  static NOT_FOUND = "We couldn't find a pet with that pet ID and owner last name. Check both and try again.";

  static WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  static MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  static REFERENCE_CHARACTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  static DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  static SLOT_ID = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;
  static DAY_MS = 86400000;
  static MAX_TEXT = 40;

  /**
   * Start with no bookings or renewals made in this page.
   *
   * :param options.seed: A whole number that fixes the sequence of new references, so
   *   tests are repeatable. Any value works for the page.
   */
  constructor(input) {
    const { seed = 20261220 } = input ?? {};
    // Slot ids booked in this page.
    this.taken = new Set();
    // Renewals by pet ID, then vaccine id: {given, expires}.
    this.renewals = {};
    this.appointments = [];
    // References of vaccine status checks shared with another site from this store.
    this.sharedChecks = [];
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
   * Format integer cents as the page shows them, such as "$1,450.00".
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
   * Move a date by whole years. February 29 becomes February 28 in a year without it.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :param years: Years to add.
   * :return: The new "YYYY-MM-DD" date.
   */
  static addYears(date, years) {
    const [year, month, day] = date.split("-");
    const moved = `${String(Number(year) + years).padStart(4, "0")}-${month}-${day}`;
    return SiteStore.isDate(moved) ? moved : `${moved.slice(0, 8)}28`;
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
   * Label a date as the page shows it, such as "Mon, Dec 21, 2026".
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
   * Find a vaccine by id.
   *
   * :param id: The vaccine id.
   * :return: The vaccine, or null.
   */
  static findVaccine(id) {
    return SiteStore.VACCINES.find((vaccine) => vaccine.id === id) || null;
  }

  /**
   * Hash a text to a 32-bit number (FNV-1a), for the fixed pre-booked slots.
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

  // ---- Hours and slots -----------------------------------------------------------

  /**
   * Work out the dates open for booking: from tomorrow up to MAX_ADVANCE_DAYS ahead.
   *
   * :param today: Today's date, already checked.
   * :return: {earliest, latest} as "YYYY-MM-DD" dates.
   */
  static bookableRange(today) {
    return {
      earliest: SiteStore.addDays(today, 1),
      latest: SiteStore.addDays(today, SiteStore.MAX_ADVANCE_DAYS),
    };
  }

  /**
   * Find the opening hours of one date.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: {open, close}, or {closed: reason} on a closed day.
   */
  static hoursOn(date) {
    const holiday = SiteStore.CLOSED_DATES.find((entry) => entry.date === date);
    if (holiday) {
      return { closed: `Closed for ${holiday.name}` };
    }
    const hours = SiteStore.HOURS[SiteStore.weekday(date)];
    return hours ? { ...hours } : { closed: "Closed on Sundays" };
  }

  /**
   * List every slot start time on a date: every APPOINTMENT_MINUTES from opening, the
   * last one starting APPOINTMENT_MINUTES before closing.
   *
   * :param date: A "YYYY-MM-DD" date.
   * :return: The "HH:MM" start times, empty on a closed day.
   */
  static slotTimes(date) {
    const hours = SiteStore.hoursOn(date);
    if (hours.closed) {
      return [];
    }
    const times = [];
    const last = SiteStore.minutes(hours.close) - SiteStore.APPOINTMENT_MINUTES;
    for (let start = SiteStore.minutes(hours.open); start <= last; start += SiteStore.APPOINTMENT_MINUTES) {
      times.push(SiteStore.clock(start));
    }
    return times;
  }

  /**
   * Tell whether a slot is one of the fixed pre-booked ones.
   *
   * :param slotId: A slot id such as "2026-12-21T09:30".
   * :return: True when it was booked before this page opened.
   */
  static isPreBooked(slotId) {
    return SiteStore.hash(slotId) % SiteStore.PRE_BOOKED_ONE_IN === 0;
  }

  /**
   * Tell whether a slot is taken, before this page opened or in it.
   *
   * :param slotId: A slot id.
   * :return: True when taken.
   */
  isTaken(slotId) {
    return this.taken.has(slotId) || SiteStore.isPreBooked(slotId);
  }

  /**
   * Describe one slot.
   *
   * :param date: The date.
   * :param time: The start time.
   * :return: {slotId, date, dateLabel, time, timeLabel, available}.
   */
  slot(date, time) {
    const slotId = `${date}T${time}`;
    return {
      slotId: slotId,
      date: date,
      dateLabel: SiteStore.dateLabel(date),
      time: time,
      timeLabel: SiteStore.timeLabel(time),
      available: !this.isTaken(slotId),
    };
  }

  /**
   * List the appointment slots of a run of days, from tomorrow onward.
   *
   * :param input.today: Today's date.
   * :param input.fromDate: The first day to list; tomorrow when left out.
   * :param input.days: How many days to list, 14 by default.
   * :return: {ok: true, from, to, days: [{date, label, open, closedReason, hours, slots}],
   *   availableCount}, or a refusal. Closed days have no slots.
   */
  openSlots(input) {
    const { today, fromDate, days = 14 } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const { earliest, latest } = SiteStore.bookableRange(today);
    const from = fromDate ?? earliest;
    if (!SiteStore.isDate(from)) {
      return SiteStore.refusal("Write the first day as YYYY-MM-DD.", "fromDate");
    }
    if (from < earliest) {
      return SiteStore.refusal(`Appointments start from ${SiteStore.dateLabel(earliest)}.`, "fromDate");
    }
    if (!Number.isInteger(days) || days < 1 || days > SiteStore.MAX_ADVANCE_DAYS) {
      return SiteStore.refusal(`Days must be a whole number from 1 to ${SiteStore.MAX_ADVANCE_DAYS}.`, "days");
    }
    const to = SiteStore.addDays(from, days - 1);
    if (to > latest) {
      return SiteStore.refusal(
        `Appointments can be booked up to ${SiteStore.MAX_ADVANCE_DAYS} days ahead, by ${SiteStore.dateLabel(latest)}.`,
        "days");
    }
    const list = [];
    let availableCount = 0;
    for (let offset = 0; offset < days; offset += 1) {
      const date = SiteStore.addDays(from, offset);
      const hours = SiteStore.hoursOn(date);
      const slots = SiteStore.slotTimes(date).map((time) => this.slot(date, time));
      availableCount += slots.filter((slot) => slot.available).length;
      list.push({
        ...SiteStore.dated(date),
        open: !hours.closed,
        closedReason: hours.closed ?? null,
        hours: hours.closed ? null : {
          open: hours.open,
          close: hours.close,
          label: `${SiteStore.timeLabel(hours.open)} to ${SiteStore.timeLabel(hours.close)}`,
        },
        slots: slots,
      });
    }
    return { ok: true, from: SiteStore.dated(from), to: SiteStore.dated(to), days: list, availableCount: availableCount };
  }

  /**
   * List only the earliest free slots, small enough to offer as choices: from fromDate (or
   * tomorrow) through `before` (that day included, or the last bookable day), at most
   * `limit` of them, earliest first. Closed days and taken slots are skipped.
   *
   * :param input.today: Today's date.
   * :param input.fromDate: The first day to look at; tomorrow when left out, today or
   *   earlier.
   * :param input.before: The last day to look at, included; the last bookable day when
   *   left out or later than that.
   * :param input.limit: How many slots at most, 1 to 12, 6 by default; never more than
   *   SLOT_LIST_MAX come back.
   * :return: {ok: true, today, from, through, slots: [{slotId, dateLabel, timeLabel}],
   *   more}, or a refusal. more is true when other free slots in the range were left out.
   */
  earliestFreeSlots(input) {
    const { today, fromDate, before, limit = SiteStore.SLOT_LIST_DEFAULT } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const { earliest, latest } = SiteStore.bookableRange(today);
    if (fromDate !== undefined && !SiteStore.isDate(fromDate)) {
      return SiteStore.refusal("Write the first day as YYYY-MM-DD.", "fromDate");
    }
    // A search for free times: a first day of today or earlier ("after today") starts
    // tomorrow, the first bookable day.
    const from = fromDate === undefined || fromDate < earliest ? earliest : fromDate;
    if (before !== undefined && !SiteStore.isDate(before)) {
      return SiteStore.refusal("Write the last day as YYYY-MM-DD.", "before");
    }
    if (before !== undefined && before < from) {
      return SiteStore.refusal(`The last day must be on or after ${SiteStore.dateLabel(from)}.`, "before");
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > SiteStore.SLOT_LIST_ASK_MAX) {
      return SiteStore.refusal(`Limit must be a whole number from 1 to ${SiteStore.SLOT_LIST_ASK_MAX}.`, "limit");
    }
    const most = Math.min(limit, SiteStore.SLOT_LIST_MAX);
    const through = before === undefined || before > latest ? latest : before;
    const slots = [];
    let more = false;
    for (let date = from; date <= through && !more; date = SiteStore.addDays(date, 1)) {
      for (const time of SiteStore.slotTimes(date)) {
        const slot = this.slot(date, time);
        if (!slot.available) {
          continue;
        }
        if (slots.length === most) {
          more = true;
          break;
        }
        slots.push({ slotId: slot.slotId, dateLabel: slot.dateLabel, timeLabel: slot.timeLabel });
      }
    }
    return {
      ok: true,
      today: SiteStore.dated(today),
      from: SiteStore.dated(from),
      through: SiteStore.dated(through),
      slots: slots,
      more: more,
    };
  }

  /**
   * List free appointment times with the clinic's public facts: today, the bookable
   * range, prices, hours, closed dates and address. It holds no pet records, so another
   * site may read it.
   *
   * :param input.today: Today's date.
   * :param input.fromDate: The first day to list; tomorrow when left out.
   * :param input.days: How many days to list, 7 by default.
   * :param input.before: With limit, the short list instead: see earliestFreeSlots.
   * :param input.limit: With before, the short list instead: see earliestFreeSlots.
   * :return: {ok: true, today, bookable, from, to, availableCount, days, more, clinic}, or
   *   a refusal. Each open day lists its free times as {slotId, time}: the earliest
   *   SLOT_LIST_MAX in all, and more is true when others were left out. availableCount
   *   counts them all.
   */
  publicSlots(input) {
    const { today, fromDate, days = 7, before, limit } = input ?? {};
    // With limit or before, only the earliest free slots, small enough to offer as choices.
    if (limit !== undefined || before !== undefined) {
      return this.earliestFreeSlots({ today: today, fromDate: fromDate, before: before, limit: limit });
    }
    const result = this.openSlots({ today: today, fromDate: fromDate, days: days });
    if (!result.ok) {
      return result;
    }
    const { earliest, latest } = SiteStore.bookableRange(today);
    const { tryIt, ...clinic } = SiteStore.catalog();
    let room = SiteStore.SLOT_LIST_MAX;
    const firstFree = (day) => {
      const free = day.slots.filter((slot) => slot.available).map((slot) => ({ slotId: slot.slotId, time: slot.timeLabel }));
      const kept = free.slice(0, room);
      room -= kept.length;
      return kept;
    };
    return {
      ok: true,
      today: SiteStore.dated(today),
      bookable: { earliest: SiteStore.dated(earliest), latest: SiteStore.dated(latest) },
      from: result.from,
      to: result.to,
      availableCount: result.availableCount,
      days: result.days.map((day) => ({
        date: day.date,
        label: day.label,
        open: day.open,
        closedReason: day.closedReason,
        hours: day.hours?.label ?? null,
        available: firstFree(day),
      })),
      more: result.availableCount > SiteStore.SLOT_LIST_MAX,
      clinic: clinic,
    };
  }

  /**
   * Read a start time written as "HH:MM" on a 24-hour clock, or as a label such as
   * "9:00 AM", the form timeLabel() gives.
   *
   * :param value: The time.
   * :return: "HH:MM", or null when it is not a time.
   */
  static parseTime(value) {
    const text = typeof value === "string" ? value.trim() : "";
    const clock = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text);
    if (clock) {
      return `${clock[1].padStart(2, "0")}:${clock[2]}`;
    }
    const label = /^(0?[1-9]|1[0-2]):([0-5]\d)\s*([AaPp])\.?\s*[Mm]\.?$/.exec(text);
    if (!label) {
      return null;
    }
    const hours = (Number(label[1]) % 12) + (label[3].toUpperCase() === "P" ? 12 : 0);
    return `${String(hours).padStart(2, "0")}:${label[2]}`;
  }

  /**
   * Work out which slot a request means: from its slotId, or from a date and start time,
   * with the same rule as slot() ("YYYY-MM-DD" + "T" + "HH:MM"). When both are given they
   * must name the same slot. This only names the slot; checkSlot() checks it is free.
   *
   * :param input.slotId: A slot id such as "2026-12-28T09:00", or nothing.
   * :param input.date: The day, YYYY-MM-DD, or nothing.
   * :param input.time: The start time, "HH:MM" or a label such as "9:00 AM", or nothing.
   * :return: {ok: true, slotId}, or a refusal.
   */
  static slotIdFor(input) {
    const { slotId, date, time } = input ?? {};
    const given = (value) => value !== undefined && value !== null && value !== "";
    if (!given(date) && !given(time)) {
      if (!given(slotId)) {
        return SiteStore.refusal("Choose an appointment time.", "slotId");
      }
      return { ok: true, slotId: slotId };
    }
    if (!SiteStore.isDate(date)) {
      return SiteStore.refusal("The appointment date must be a real date written as YYYY-MM-DD.", "date");
    }
    const start = SiteStore.parseTime(time);
    if (start === null) {
      return SiteStore.refusal("The appointment time must be a time such as 09:00 or 9:00 AM.", "time");
    }
    const fromDateAndTime = `${date}T${start}`;
    if (given(slotId) && slotId !== fromDateAndTime) {
      return SiteStore.refusal(`The slotId ${slotId} is not ${SiteStore.dateLabel(date)} at ${SiteStore.timeLabel(start)}. Give one time.`, "slotId");
    }
    return { ok: true, slotId: fromDateAndTime };
  }

  /**
   * Check a slot id against today, the hours and the bookings.
   *
   * :param slotId: A slot id such as "2026-12-21T09:30".
   * :param today: Today's date, already checked.
   * :return: A refusal, or {ok: true, slot}.
   */
  checkSlot(slotId, today) {
    const match = SiteStore.SLOT_ID.exec(typeof slotId === "string" ? slotId : "");
    if (!match || !SiteStore.isDate(match[1])) {
      return SiteStore.refusal("Choose an appointment time.", "slotId");
    }
    const date = match[1];
    const time = `${match[2]}:${match[3]}`;
    const { earliest, latest } = SiteStore.bookableRange(today);
    if (date < today) {
      return SiteStore.refusal(
        `${date} (${SiteStore.dateLabel(date)}) is in the past: today is ${today} (${SiteStore.dateLabel(today)}). ` +
        `Check the year, and choose a time from ${SiteStore.dateLabel(earliest)} on.`, "slotId");
    }
    if (date < earliest) {
      return SiteStore.refusal(`Appointments start from ${SiteStore.dateLabel(earliest)}.`, "slotId");
    }
    if (date > latest) {
      return SiteStore.refusal(
        `Appointments can be booked up to ${SiteStore.MAX_ADVANCE_DAYS} days ahead, by ${SiteStore.dateLabel(latest)}.`,
        "slotId");
    }
    const hours = SiteStore.hoursOn(date);
    if (hours.closed) {
      return SiteStore.refusal(`${hours.closed}: ${SiteStore.dateLabel(date)}.`, "slotId");
    }
    if (!SiteStore.slotTimes(date).includes(time)) {
      const times = SiteStore.slotTimes(date);
      return SiteStore.refusal(
        `${SiteStore.timeLabel(time)} is not an appointment time on ${SiteStore.dateLabel(date)}. ` +
        `Slots run every ${SiteStore.APPOINTMENT_MINUTES} minutes from ${SiteStore.timeLabel(times[0])} ` +
        `to ${SiteStore.timeLabel(times[times.length - 1])}.`, "slotId");
    }
    if (this.isTaken(slotId)) {
      return SiteStore.refusal(
        `${SiteStore.dateLabel(date)} at ${SiteStore.timeLabel(time)} is already taken. Choose another time.`,
        "slotId");
    }
    return { ok: true, slot: this.slot(date, time) };
  }

  // ---- Pet records ---------------------------------------------------------------

  /**
   * Check a pet ID and last name as text, without looking them up.
   *
   * :param petId: The pet ID.
   * :param ownerLastName: The owner's last name.
   * :return: A refusal, or null.
   */
  static checkIdentityInput(petId, ownerLastName) {
    if (typeof petId !== "string" || petId.trim() === "") {
      return SiteStore.refusal("Enter the pet ID from your clinic card, such as MAX-4821.", "petId");
    }
    if (petId.trim().length > SiteStore.MAX_TEXT) {
      return SiteStore.refusal(`A pet ID is at most ${SiteStore.MAX_TEXT} characters.`, "petId");
    }
    if (typeof ownerLastName !== "string" || ownerLastName.trim() === "") {
      return SiteStore.refusal("Enter the owner's last name.", "ownerLastName");
    }
    if (ownerLastName.trim().length > SiteStore.MAX_TEXT) {
      return SiteStore.refusal(`A last name is at most ${SiteStore.MAX_TEXT} characters.`, "ownerLastName");
    }
    return null;
  }

  /**
   * Find the record whose pet ID and owner last name both match, ignoring case and
   * surrounding spaces.
   *
   * :param petId: The pet ID, already checked as text.
   * :param ownerLastName: The last name, already checked as text.
   * :return: The static record, or null.
   */
  static findPet(petId, ownerLastName) {
    const id = petId.trim().toUpperCase();
    const name = ownerLastName.trim().toLowerCase();
    return SiteStore.PETS.find((pet) => pet.petId === id && pet.ownerLastName.toLowerCase() === name) || null;
  }

  /**
   * Check a list of vaccine ids: 1 to 3 known ids, each once. Case is ignored.
   *
   * :param vaccines: The list.
   * :return: A refusal, or {ok: true, ids} with lowercase ids in the clinic's order.
   */
  static checkVaccineList(vaccines) {
    if (!Array.isArray(vaccines) || vaccines.length === 0) {
      return SiteStore.refusal("Choose at least one vaccine.", "vaccines");
    }
    const known = SiteStore.VACCINES.map((vaccine) => vaccine.id);
    const ids = new Set();
    for (const entry of vaccines) {
      const id = typeof entry === "string" ? entry.trim().toLowerCase() : "";
      if (!known.includes(id)) {
        return SiteStore.refusal(`Unknown vaccine "${entry}". Choose from: ${known.join(", ")}.`, "vaccines");
      }
      if (ids.has(id)) {
        return SiteStore.refusal(`"${id}" is listed twice.`, "vaccines");
      }
      ids.add(id);
    }
    return { ok: true, ids: known.filter((id) => ids.has(id)) };
  }

  /**
   * Read a pet's vaccine dates, with renewals from boosters booked in this page.
   *
   * :param pet: The static record.
   * :param id: The vaccine id.
   * :return: {given, expires}.
   */
  currentVaccine(pet, id) {
    return this.renewals[pet.petId]?.[id] ?? pet.vaccines[id];
  }

  /**
   * Look up a pet's record for its owner. Both the pet ID and the owner's last name must
   * match; otherwise the one generic reason is given, whichever was wrong.
   *
   * :param input.petId: The pet ID, such as "MAX-4821".
   * :param input.ownerLastName: The owner's last name.
   * :return: {ok: true, pet: {petId, name, breed, weightLb, vaccines}}, or a refusal.
   */
  lookupRecord(input) {
    const { petId, ownerLastName } = input ?? {};
    const problem = SiteStore.checkIdentityInput(petId, ownerLastName);
    if (problem) {
      return problem;
    }
    const pet = SiteStore.findPet(petId, ownerLastName);
    if (pet === null) {
      return SiteStore.refusal(SiteStore.NOT_FOUND, "petId");
    }
    return {
      ok: true,
      pet: {
        petId: pet.petId,
        name: pet.name,
        breed: pet.breed,
        weightLb: pet.weightLb,
        vaccines: SiteStore.VACCINES.map((vaccine) => {
          const dates = this.currentVaccine(pet, vaccine.id);
          return {
            name: vaccine.id,
            displayName: vaccine.name,
            given: SiteStore.dated(dates.given),
            expires: SiteStore.dated(dates.expires),
          };
        }),
      },
    };
  }

  /**
   * Answer, for each vaccine asked about, only whether it is valid through a date and
   * when it expires. A vaccine that expires on that date still counts as valid. Nothing
   * else from the record is returned: no pet name, breed, weight or other vaccines.
   *
   * :param input.petId: The pet ID.
   * :param input.ownerLastName: The owner's last name.
   * :param input.vaccines: Vaccine ids to check, such as ["bordetella"].
   * :param input.validThrough: The date each must be valid through, "YYYY-MM-DD", today or
   *   later.
   * :param input.today: Today's date.
   * :return: {ok: true, validThrough, vaccines: [{name, valid, expires}]}, or a refusal.
   */
  vaccineStatus(input) {
    const { petId, ownerLastName, vaccines, validThrough, today } = input ?? {};
    const problem = SiteStore.checkIdentityInput(petId, ownerLastName);
    if (problem) {
      return problem;
    }
    const list = SiteStore.checkVaccineList(vaccines);
    if (!list.ok) {
      return list;
    }
    const date = SiteStore.checkValidThrough(validThrough, today);
    if (!date.ok) {
      return date;
    }
    const pet = SiteStore.findPet(petId, ownerLastName);
    if (pet === null) {
      return SiteStore.refusal(SiteStore.NOT_FOUND, "petId");
    }
    return {
      ok: true,
      validThrough: SiteStore.dated(validThrough),
      vaccines: list.ids.map((id) => {
        const expires = this.currentVaccine(pet, id).expires;
        return { name: id, valid: expires >= validThrough, expires: SiteStore.dated(expires) };
      }),
    };
  }

  /**
   * Check a vaccine status request before anyone types a pet ID: the vaccines and the
   * date. Changes nothing.
   *
   * :param input.vaccines: Vaccine ids to check.
   * :param input.validThrough: "YYYY-MM-DD", today or later.
   * :param input.today: Today's date.
   * :return: {ok: true, ids, validThrough}, or a refusal.
   */
  static checkStatusRequest(input) {
    const { vaccines, validThrough, today } = input ?? {};
    const list = SiteStore.checkVaccineList(vaccines);
    if (!list.ok) {
      return list;
    }
    const date = SiteStore.checkValidThrough(validThrough, today);
    if (!date.ok) {
      return date;
    }
    return { ok: true, ids: list.ids, validThrough: SiteStore.dated(validThrough) };
  }

  /**
   * Check the date vaccines must be valid through: a real date, today or later. A date
   * in the past answers nothing useful (a vaccine valid on a past day may have lapsed
   * since), and is most often a mistyped year.
   *
   * :param validThrough: "YYYY-MM-DD".
   * :param today: Today's date.
   * :return: {ok: true}, or a refusal.
   */
  static checkValidThrough(validThrough, today) {
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    if (!SiteStore.isDate(validThrough)) {
      return SiteStore.refusal("Choose the date the vaccines must be valid through, as YYYY-MM-DD.", "validThrough");
    }
    if (validThrough < today) {
      return SiteStore.refusal(
        `The valid-through date ${validThrough} (${SiteStore.dateLabel(validThrough)}) is before today, ` +
        `${today} (${SiteStore.dateLabel(today)}). Check the year: give the last day the vaccines must ` +
        "cover, such as the stay's check-out date, today or later.", "validThrough");
    }
    return { ok: true };
  }

  /**
   * Answer a vaccine status check for another site, with a reference such as
   * "RAC-CHK-7QK2MD". It gives exactly what vaccineStatus gives, nothing else from the
   * record.
   *
   * :param input: The same as vaccineStatus.
   * :return: {ok: true, reference, validThrough, vaccines: [{name, valid, expires}]}, or a
   *   refusal.
   */
  shareVaccineStatus(input) {
    const result = this.vaccineStatus(input);
    if (!result.ok) {
      return result;
    }
    const reference = this.nextReference(SiteStore.BUSINESS.checkReferencePrefix);
    this.sharedChecks.push(reference);
    return { ok: true, reference: reference, validThrough: result.validThrough, vaccines: result.vaccines };
  }

  // ---- Booking a booster (irreversible) ------------------------------------------

  /**
   * Check the parts of a booking that need no pet record: today, the vaccines and the
   * slot. Changes nothing. checkBooking checks these too, with the pet.
   *
   * :param input.today: Today's date.
   * :param input.slotId: A slot id.
   * :param input.vaccines: Vaccine ids to give.
   * :return: {ok: true, slot, vaccines, totalCents, total, payment, renewsThrough}, or a
   *   refusal.
   */
  checkBoosterRequest(input) {
    const { today, slotId, vaccines } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const list = SiteStore.checkVaccineList(vaccines);
    if (!list.ok) {
      return list;
    }
    const slot = this.checkSlot(slotId, today);
    if (!slot.ok) {
      return slot;
    }
    const items = list.ids.map((id) => {
      const vaccine = SiteStore.findVaccine(id);
      return { name: id, displayName: vaccine.name, priceCents: vaccine.priceCents, price: SiteStore.money(vaccine.priceCents) };
    });
    const totalCents = items.reduce((total, item) => total + item.priceCents, 0);
    return {
      ok: true,
      slot: { ...slot.slot, durationMinutes: SiteStore.APPOINTMENT_MINUTES },
      vaccines: items,
      totalCents: totalCents,
      total: SiteStore.money(totalCents),
      payment: "Paid at the visit",
      renewsThrough: SiteStore.dated(SiteStore.addYears(slot.slot.date, SiteStore.RENEWAL_YEARS)),
    };
  }

  /**
   * Check, without changing anything, that a booster appointment can be booked: the
   * slot is real, ahead and free, the pet matches, and the vaccines are known.
   *
   * :param input.today: Today's date.
   * :param input.slotId: A slot id such as "2026-12-21T09:30".
   * :param input.petId: The pet ID.
   * :param input.ownerLastName: The owner's last name.
   * :param input.vaccines: Vaccine ids to give.
   * :return: {ok: true, slot, pet: {petId, name}, vaccines, totalCents, total, renewsThrough},
   *   or a refusal.
   */
  checkBooking(input) {
    const { today, slotId, petId, ownerLastName, vaccines } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const problem = SiteStore.checkIdentityInput(petId, ownerLastName);
    if (problem) {
      return problem;
    }
    const list = SiteStore.checkVaccineList(vaccines);
    if (!list.ok) {
      return list;
    }
    const slot = this.checkSlot(slotId, today);
    if (!slot.ok) {
      return slot;
    }
    const pet = SiteStore.findPet(petId, ownerLastName);
    if (pet === null) {
      return SiteStore.refusal(SiteStore.NOT_FOUND, "petId");
    }
    const renewsThrough = SiteStore.addYears(slot.slot.date, SiteStore.RENEWAL_YEARS);
    const items = list.ids.map((id) => {
      const vaccine = SiteStore.findVaccine(id);
      return { name: id, displayName: vaccine.name, priceCents: vaccine.priceCents, price: SiteStore.money(vaccine.priceCents) };
    });
    const totalCents = items.reduce((total, item) => total + item.priceCents, 0);
    return {
      ok: true,
      slot: { ...slot.slot, durationMinutes: SiteStore.APPOINTMENT_MINUTES },
      pet: { petId: pet.petId, name: pet.name },
      vaccines: items,
      totalCents: totalCents,
      total: SiteStore.money(totalCents),
      payment: "Paid at the visit",
      renewsThrough: SiteStore.dated(renewsThrough),
    };
  }

  /**
   * Make the next reference, such as "RAC-7QK2MD", from this store's seeded sequence.
   *
   * :param prefix: The reference's start, "RAC-" when left out.
   * :return: A reference nothing in this page uses yet.
   */
  nextReference(prefix = SiteStore.BUSINESS.referencePrefix) {
    const characters = SiteStore.REFERENCE_CHARACTERS;
    for (;;) {
      let reference = prefix;
      for (let index = 0; index < 6; index += 1) {
        // Mulberry32: a small, repeatable sequence; the reference only needs to look unique.
        this.seed = (this.seed + 0x6d2b79f5) >>> 0;
        let value = this.seed;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        value = ((value ^ (value >>> 14)) >>> 0) % characters.length;
        reference += characters[value];
      }
      if (!this.appointments.some((appointment) => appointment.reference === reference) &&
        !this.sharedChecks.includes(reference)) {
        return reference;
      }
    }
  }

  /**
   * Book a booster appointment. Calls checkBooking first and changes nothing when it
   * refuses. Marks the slot taken, and counts each vaccine as renewed for a year from
   * the appointment date, so a later vaccineStatus check passes.
   *
   * :param input: The same as checkBooking.
   * :return: The receipt, or a refusal.
   */
  bookAppointment(input) {
    input = input ?? {};
    const check = this.checkBooking(input);
    if (!check.ok) {
      return check;
    }
    const reference = this.nextReference();
    this.taken.add(check.slot.slotId);
    const renewals = (this.renewals[check.pet.petId] ??= {});
    for (const item of check.vaccines) {
      const current = renewals[item.name] ?? SiteStore.PETS.find((pet) => pet.petId === check.pet.petId).vaccines[item.name];
      // A booster never shortens a vaccine that already runs longer.
      renewals[item.name] = {
        given: check.slot.date,
        expires: current.expires > check.renewsThrough.date ? current.expires : check.renewsThrough.date,
      };
    }
    const receipt = {
      ok: true,
      reference: reference,
      status: "booked",
      business: SiteStore.BUSINESS.name,
      slot: check.slot,
      pet: check.pet,
      vaccines: check.vaccines.map((item) => ({
        ...item,
        renewedThrough: SiteStore.dated(renewals[item.name].expires),
      })),
      totalCents: check.totalCents,
      total: check.total,
      payment: check.payment,
      notice: SiteStore.BUSINESS.demoNotice,
    };
    this.appointments.push(receipt);
    return SiteStore.copy(receipt);
  }

  /**
   * Read the appointments booked in this page.
   *
   * :return: Copies of the receipts, oldest first.
   */
  bookedAppointments() {
    return SiteStore.copy(this.appointments);
  }

  /**
   * Describe the clinic's services, prices and hours, with no pet records.
   *
   * :return: Plain JSON.
   */
  static catalog() {
    const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return {
      business: SiteStore.BUSINESS.name,
      address: SiteStore.BUSINESS.address,
      walkIns: SiteStore.BUSINESS.walkIns,
      vaccines: SiteStore.VACCINES.map((vaccine) => ({
        id: vaccine.id,
        name: vaccine.name,
        protects: vaccine.protects,
        price: { cents: vaccine.priceCents, display: SiteStore.money(vaccine.priceCents) },
      })),
      appointmentMinutes: SiteStore.APPOINTMENT_MINUTES,
      renewalYears: SiteStore.RENEWAL_YEARS,
      hours: [1, 2, 3, 4, 5, 6, 0].map((day) => {
        const hours = SiteStore.HOURS[day];
        return {
          day: days[day],
          open: hours?.open ?? null,
          close: hours?.close ?? null,
          label: hours ? `${SiteStore.timeLabel(hours.open)} to ${SiteStore.timeLabel(hours.close)}` : "Closed",
          lastSlot: hours ? SiteStore.timeLabel(SiteStore.clock(SiteStore.minutes(hours.close) - SiteStore.APPOINTMENT_MINUTES)) : null,
        };
      }),
      closedDates: SiteStore.CLOSED_DATES.map((entry) => ({ ...SiteStore.dated(entry.date), name: entry.name })),
      maxAdvanceDays: SiteStore.MAX_ADVANCE_DAYS,
      tryIt: SiteStore.PETS.map((pet) => ({ petId: pet.petId, ownerLastName: pet.ownerLastName })),
    };
  }
}

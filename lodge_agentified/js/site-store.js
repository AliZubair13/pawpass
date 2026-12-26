// Hudson Paws Lodge: the business data and every booking rule.
// A pure ES module: no DOM, no network and no clock. Every rule that depends on the
// date takes `today` ("YYYY-MM-DD") from the caller, so it imports and runs the same
// way in Node and in a browser.

/**
 * Holds the lodge's data and rules, and the bookings and draft of one page.
 *
 * The business data are static fields. An instance keeps the mutable state: the
 * existing bookings (seeded, plus any held in this page) and the one draft booking with
 * its version counter. Every operation checks its whole input first, refuses by
 * returning {ok: false, reason, field} and changes nothing then. Money is integer cents;
 * results also carry display strings such as "$145.00". Dates are "YYYY-MM-DD" strings
 * with labels such as "Thu, Dec 24, 2026".
 */
export class SiteStore {
  /**
   * The business itself.
   */
  static BUSINESS = {
    name: "Hudson Paws Lodge",
    kind: "Dog boarding",
    referencePrefix: "HPL-",
    demoNotice: "Demo business. Bookings are simulated and no payment is taken.",
  };

  /**
   * Size classes by weight in pounds: small under 25, medium 25 to 60, large over 60.
   */
  static SIZES = [
    { id: "small", name: "Small", description: "under 25 lb" },
    { id: "medium", name: "Medium", description: "25 to 60 lb" },
    { id: "large", name: "Large", description: "over 60 lb" },
  ];

  /**
   * The lightest weight that counts as medium, and the heaviest that still does.
   */
  static MEDIUM_MIN_LB = 25;
  static MEDIUM_MAX_LB = 60;

  /**
   * The heaviest weight the lodge accepts, to catch typing mistakes.
   */
  static MAX_WEIGHT_LB = 250;

  /**
   * Nightly rate in cents by size.
   */
  static NIGHTLY_RATES = { small: 4500, medium: 5500, large: 6500 };

  /**
   * Suite upgrade in cents per night, added to the nightly rate.
   */
  static SUITE_CENTS = 1500;

  /**
   * Rooms per size per night.
   */
  static ROOMS = { small: 6, medium: 6, large: 4 };

  /**
   * Peak periods, inclusive, counted per night (the night that starts on each date).
   * Peak nights add a surcharge to the nightly rate, suite included.
   */
  static PEAK_PERIODS = [
    { start: "2026-12-24", end: "2027-01-03", name: "Winter holidays" },
    { start: "2027-02-12", end: "2027-02-15", name: "Presidents' Day weekend" },
  ];
  static PEAK_SURCHARGE_PERCENT = 20;

  /**
   * Add-ons, each charged per dog per night.
   */
  static ADD_ONS = [
    { id: "walk", name: "Extra walk", centsPerNight: 800 },
    { id: "playgroup", name: "Playgroup", centsPerNight: 1200 },
  ];

  /**
   * Each dog after the first (in the order given) gets this much off its stay total,
   * before add-ons.
   */
  static MULTI_DOG_DISCOUNT_PERCENT = 10;

  /**
   * Deposit due when a booking is held, as a share of the grand total, rounded half up
   * to the cent.
   */
  static DEPOSIT_PERCENT = 25;

  /**
   * Stay limits. Check-in runs from tomorrow up to MAX_ADVANCE_DAYS after today.
   */
  static MIN_NIGHTS = 1;
  static MAX_NIGHTS = 21;
  static MAX_ADVANCE_DAYS = 90;
  static MAX_DOGS = 3;
  static MAX_NAME_LENGTH = 40;

  /**
   * How long a held booking is kept before it lapses.
   */
  static HOLD_HOURS = 24;

  /**
   * Vaccines that must each be valid through the check-out date. One that expires on
   * the check-out date still counts as valid.
   */
  static VACCINES = [
    { id: "rabies", name: "Rabies" },
    { id: "dhpp", name: "DHPP" },
    { id: "bordetella", name: "Bordetella" },
  ];

  /**
   * Partner businesses whose assistants the lodge's assistant can ask, with the page
   * each one links to.
   */
  static PARTNERS = [
    {
      id: "clinic",
      name: "Riverside Animal Clinic",
      url: "https://pawpass-clinic-wlcs.pages.dev/",
      offers: "Vaccine checks and booster appointments before your dog's stay",
    },
    {
      id: "groomer",
      name: "Suds & Snips Grooming",
      url: "https://pawpass-groomer-fxgt.pages.dev/",
      offers: "A bath or groom at the lodge on your dog's check-out morning",
    },
  ];

  /**
   * A booster booked at Riverside Animal Clinic, such as "RAC-7QK2MD", lets a dog whose
   * vaccine fails the policy be held as "held_pending_booster".
   */
  static BOOSTER_REFERENCE = /^RAC-[A-Z0-9]{6}$/;

  /**
   * A vaccine check shared by Riverside Animal Clinic, such as "RAC-CHK-7QK2MD". A dog's
   * clinicCheck keeps it with the date the clinic checked through, which must cover the
   * stay's check-out date.
   */
  static CHECK_REFERENCE = /^RAC-CHK-[A-Z0-9]{6}$/;

  /**
   * The booster appointment must be at least this many days before check-in.
   */
  static BOOSTER_LEAD_DAYS = 1;

  /**
   * Existing bookings with fixed dates, one room each, so availability looks real.
   * Large is full on the nights of 2026-12-31 and 2027-01-01; medium has 5 of 6 rooms
   * taken on the nights of 2026-12-24 to 2026-12-27. Over Presidents' Day weekend, large
   * is full on the nights of 2027-02-13 and 2027-02-14, and medium has 5 of 6 rooms taken
   * on the nights of 2027-02-12 to 2027-02-15.
   */
  static SEEDED_BOOKINGS = [
    { reference: "HPL-7QK2MD", size: "large", checkIn: "2026-12-30", checkOut: "2027-01-02" },
    { reference: "HPL-3NWX8R", size: "large", checkIn: "2026-12-31", checkOut: "2027-01-02" },
    { reference: "HPL-B5HT4E", size: "large", checkIn: "2026-12-28", checkOut: "2027-01-03" },
    { reference: "HPL-M9CJ6P", size: "large", checkIn: "2026-12-31", checkOut: "2027-01-04" },
    { reference: "HPL-R2VD7S", size: "medium", checkIn: "2026-12-23", checkOut: "2026-12-28" },
    { reference: "HPL-K8FG3A", size: "medium", checkIn: "2026-12-24", checkOut: "2026-12-28" },
    { reference: "HPL-W4YP9N", size: "medium", checkIn: "2026-12-24", checkOut: "2026-12-29" },
    { reference: "HPL-E6ZM2H", size: "medium", checkIn: "2026-12-22", checkOut: "2026-12-28" },
    { reference: "HPL-T3QA5K", size: "medium", checkIn: "2026-12-24", checkOut: "2026-12-30" },
    { reference: "HPL-J7NS4C", size: "small", checkIn: "2026-12-22", checkOut: "2026-12-26" },
    { reference: "HPL-D5RB8W", size: "small", checkIn: "2026-12-26", checkOut: "2027-01-02" },
    { reference: "HPL-H2XE6V", size: "small", checkIn: "2027-01-15", checkOut: "2027-01-18" },
    { reference: "HPL-P9GK3T", size: "medium", checkIn: "2027-02-12", checkOut: "2027-02-16" },
    { reference: "HPL-N4WC7Y", size: "large", checkIn: "2027-02-13", checkOut: "2027-02-15" },
    { reference: "HPL-F3KD8Q", size: "large", checkIn: "2027-02-12", checkOut: "2027-02-15" },
    { reference: "HPL-V7MR2X", size: "large", checkIn: "2027-02-13", checkOut: "2027-02-16" },
    { reference: "HPL-Z5HW9B", size: "large", checkIn: "2027-02-11", checkOut: "2027-02-15" },
    { reference: "HPL-C8TN4G", size: "medium", checkIn: "2027-02-12", checkOut: "2027-02-16" },
    { reference: "HPL-Q2YJ6E", size: "medium", checkIn: "2027-02-11", checkOut: "2027-02-16" },
    { reference: "HPL-U9PB3K", size: "medium", checkIn: "2027-02-12", checkOut: "2027-02-17" },
    { reference: "HPL-G4XS7R", size: "medium", checkIn: "2027-02-10", checkOut: "2027-02-16" },
  ];

  static WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  static MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  static REFERENCE_CHARACTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  static DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
  static TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
  static DAY_MS = 86400000;

  /**
   * Start with the seeded bookings and no draft.
   *
   * :param options.seed: A whole number that fixes the sequence of new references, so
   *   tests are repeatable. Any value works for the page.
   */
  constructor(input) {
    const { seed = 20261220 } = input ?? {};
    this.bookings = SiteStore.copy(SiteStore.SEEDED_BOOKINGS);
    this.holds = [];
    this.draft = null;
    // Goes up on every draft change and never goes back, so an old version never matches.
    this.version = 0;
    this.seed = Number.isInteger(seed) ? seed >>> 0 : 20261220;
  }

  // ---- Helpers: copies, refusals, money and dates -------------------------------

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
   * Take a percentage of an amount, rounded half up to the cent.
   *
   * :param cents: A non-negative amount in cents.
   * :param percent: A whole-number percentage.
   * :return: The share in cents.
   */
  static percentOf(cents, percent) {
    return Math.floor((cents * percent + 50) / 100);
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
   * Count the days from one date to another.
   *
   * :param from: The earlier "YYYY-MM-DD" date.
   * :param to: The later "YYYY-MM-DD" date.
   * :return: The number of days, negative when `to` comes first.
   */
  static daysBetween(from, to) {
    return SiteStore.dayNumber(to) - SiteStore.dayNumber(from);
  }

  /**
   * Label a date as the page shows it, such as "Thu, Dec 24, 2026".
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
   * Find the local calendar date of a moment, for the bridge and its windows, which
   * read the clock themselves.
   *
   * :param moment: A Date.
   * :return: "YYYY-MM-DD".
   */
  static dateOf(moment) {
    const pad = (value) => String(value).padStart(2, "0");
    return `${moment.getFullYear()}-${pad(moment.getMonth() + 1)}-${pad(moment.getDate())}`;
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
   * Label a 24-hour time as "3:05 PM".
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
   * List the nights of a stay: each date from check-in up to the day before check-out.
   *
   * :param checkIn: The check-in date.
   * :param checkOut: The check-out date, after check-in.
   * :return: The night dates in order.
   */
  static nightsOf(checkIn, checkOut) {
    const nights = [];
    for (let date = checkIn; date < checkOut; date = SiteStore.addDays(date, 1)) {
      nights.push(date);
    }
    return nights;
  }

  /**
   * Find the peak period a night falls in.
   *
   * :param date: The night's date.
   * :return: The peak period, or null on an ordinary night.
   */
  static peakPeriodFor(date) {
    for (const period of SiteStore.PEAK_PERIODS) {
      if (date >= period.start && date <= period.end) {
        return period;
      }
    }
    return null;
  }

  /**
   * Find an add-on by id.
   *
   * :param id: The add-on id.
   * :return: The add-on, or null.
   */
  static findAddOn(id) {
    return SiteStore.ADD_ONS.find((addOn) => addOn.id === id) || null;
  }

  /**
   * Work out the check-in dates open for booking: from tomorrow up to MAX_ADVANCE_DAYS
   * after today.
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
   * Describe the vaccine policy in plain language, for the page and the assistant.
   *
   * :return: The policy text.
   */
  static vaccinePolicyText() {
    const names = SiteStore.VACCINES.map((vaccine) => vaccine.name);
    const list = `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    return `Every dog needs current ${list} vaccines, each valid through the check-out date. ` +
      "A vaccine that expires on the check-out day itself is fine; one that expires the day before is not. " +
      "Enter each expiry date from your dog's vaccine certificate when you book. " +
      "If one would lapse, you can still hold the stay with a booster booked at Riverside Animal Clinic " +
      "after today and at least 1 day before check-in: record its clinic reference and date.";
  }

  /**
   * Describe what the lodge sells and its rules, with prices as the page shows them.
   *
   * :return: Plain JSON: sizes with rates, suite, peak periods, add-ons, discounts,
   *   deposit, stay limits and the vaccine policy.
   */
  static catalog() {
    const rate = (cents) => ({ cents: cents, display: SiteStore.money(cents) });
    const peak = (cents) => cents + SiteStore.percentOf(cents, SiteStore.PEAK_SURCHARGE_PERCENT);
    return {
      business: SiteStore.BUSINESS.name,
      sizes: SiteStore.SIZES.map((size) => ({
        id: size.id,
        name: size.name,
        weight: size.description,
        rooms: SiteStore.ROOMS[size.id],
        nightly: rate(SiteStore.NIGHTLY_RATES[size.id]),
        peakNightly: rate(peak(SiteStore.NIGHTLY_RATES[size.id])),
        suiteNightly: rate(SiteStore.NIGHTLY_RATES[size.id] + SiteStore.SUITE_CENTS),
        peakSuiteNightly: rate(peak(SiteStore.NIGHTLY_RATES[size.id] + SiteStore.SUITE_CENTS)),
      })),
      suite: { perNight: rate(SiteStore.SUITE_CENTS) },
      peak: {
        surchargePercent: SiteStore.PEAK_SURCHARGE_PERCENT,
        periods: SiteStore.PEAK_PERIODS.map((period) => ({
          name: period.name,
          start: SiteStore.dated(period.start),
          end: SiteStore.dated(period.end),
        })),
      },
      addOns: SiteStore.ADD_ONS.map((addOn) => ({
        id: addOn.id, name: addOn.name, perNight: rate(addOn.centsPerNight),
      })),
      multiDogDiscountPercent: SiteStore.MULTI_DOG_DISCOUNT_PERCENT,
      depositPercent: SiteStore.DEPOSIT_PERCENT,
      holdHours: SiteStore.HOLD_HOURS,
      stay: {
        minNights: SiteStore.MIN_NIGHTS,
        maxNights: SiteStore.MAX_NIGHTS,
        maxAdvanceDays: SiteStore.MAX_ADVANCE_DAYS,
        maxDogs: SiteStore.MAX_DOGS,
      },
      partners: SiteStore.PARTNERS.map((partner) => ({ ...partner })),
      vaccinePolicy: {
        vaccines: SiteStore.VACCINES.map((vaccine) => ({ ...vaccine })),
        text: SiteStore.vaccinePolicyText(),
        pendingBooster: {
          clinic: "Riverside Animal Clinic",
          referenceExample: "RAC-7QK2MD",
          minDaysBeforeCheckIn: SiteStore.BOOSTER_LEAD_DAYS,
        },
      },
    };
  }

  // ---- Input checks shared by the operations ------------------------------------

  /**
   * Check the stay dates against today: check-in from tomorrow up to 90 days ahead, and
   * 1 to 21 nights.
   *
   * :param input: {today, checkIn, checkOut}.
   * :return: A refusal, or {ok: true, nights} with the night dates.
   */
  static checkStayDates(input) {
    const { today, checkIn, checkOut } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    if (!SiteStore.isDate(checkIn)) {
      return SiteStore.refusal("Choose a check-in date, written as YYYY-MM-DD.", "checkIn");
    }
    if (!SiteStore.isDate(checkOut)) {
      return SiteStore.refusal("Choose a check-out date, written as YYYY-MM-DD.", "checkOut");
    }
    const { earliest, latest } = SiteStore.bookableRange(today);
    if (checkIn < earliest) {
      return SiteStore.refusal(
        `Check-in must be ${SiteStore.dateLabel(earliest)} or later.`, "checkIn",
        { earliest: SiteStore.dated(earliest), latest: SiteStore.dated(latest) });
    }
    if (checkIn > latest) {
      return SiteStore.refusal(
        `Check-in can be at most ${SiteStore.MAX_ADVANCE_DAYS} days ahead, by ${SiteStore.dateLabel(latest)}.`,
        "checkIn", { earliest: SiteStore.dated(earliest), latest: SiteStore.dated(latest) });
    }
    if (checkOut <= checkIn) {
      return SiteStore.refusal("Check-out must be after check-in.", "checkOut");
    }
    const nights = SiteStore.daysBetween(checkIn, checkOut);
    if (nights > SiteStore.MAX_NIGHTS) {
      return SiteStore.refusal(
        `A stay can be at most ${SiteStore.MAX_NIGHTS} nights; this one is ${nights}.`, "checkOut");
    }
    return { ok: true, nights: SiteStore.nightsOf(checkIn, checkOut) };
  }

  /**
   * Check a weight in pounds.
   *
   * :param weightLb: The weight.
   * :param field: The field name for a refusal.
   * :return: A refusal, or null when the weight is fine.
   */
  static checkWeight(weightLb, field) {
    if (typeof weightLb !== "number" || !Number.isFinite(weightLb) || weightLb <= 0) {
      return SiteStore.refusal("Enter the dog's weight in pounds, as a number above 0.", field);
    }
    if (weightLb > SiteStore.MAX_WEIGHT_LB) {
      return SiteStore.refusal(`Enter a weight of at most ${SiteStore.MAX_WEIGHT_LB} lb.`, field);
    }
    return null;
  }

  /**
   * Check one dog's details: name, weight, suite and add-ons, and vaccines when given.
   *
   * :param dog: The dog.
   * :param index: Its place in the list, for field names such as "dogs[1].weightLb".
   * :return: A refusal, or null when the dog is fine.
   */
  static checkDog(dog, index) {
    const at = `dogs[${index}]`;
    if (dog === null || typeof dog !== "object" || Array.isArray(dog)) {
      return SiteStore.refusal(`Dog ${index + 1} must be an object with a name and weight.`, at);
    }
    if (typeof dog.name !== "string" || dog.name.trim() === "") {
      return SiteStore.refusal(`Enter a name for dog ${index + 1}.`, `${at}.name`);
    }
    if (dog.name.trim().length > SiteStore.MAX_NAME_LENGTH) {
      return SiteStore.refusal(
        `A dog's name can be at most ${SiteStore.MAX_NAME_LENGTH} characters.`, `${at}.name`);
    }
    const weight = SiteStore.checkWeight(dog.weightLb, `${at}.weightLb`);
    if (weight) {
      return weight;
    }
    if (dog.suite !== undefined && typeof dog.suite !== "boolean") {
      return SiteStore.refusal("Suite must be true or false.", `${at}.suite`);
    }
    if (dog.addOns !== undefined) {
      if (!Array.isArray(dog.addOns)) {
        return SiteStore.refusal("Add-ons must be a list.", `${at}.addOns`);
      }
      const seen = new Set();
      for (const id of dog.addOns) {
        if (!SiteStore.findAddOn(id)) {
          const known = SiteStore.ADD_ONS.map((addOn) => addOn.id).join(", ");
          return SiteStore.refusal(`Unknown add-on "${id}". Choose from: ${known}.`, `${at}.addOns`);
        }
        if (seen.has(id)) {
          return SiteStore.refusal(`Add-on "${id}" is listed twice.`, `${at}.addOns`);
        }
        seen.add(id);
      }
    }
    if (dog.vaccines !== undefined) {
      const vaccines = SiteStore.checkVaccineDates(dog.vaccines, `${at}.vaccines`);
      if (vaccines) {
        return vaccines;
      }
    }
    if (dog.pendingBoosters !== undefined) {
      const boosters = SiteStore.checkPendingBoosters(dog.pendingBoosters, `${at}.pendingBoosters`);
      if (boosters) {
        return boosters;
      }
    }
    if (dog.clinicCheck !== undefined && dog.clinicCheck !== null) {
      const check = SiteStore.checkClinicCheckShape(dog.clinicCheck, `${at}.clinicCheck`);
      if (check) {
        return check;
      }
    }
    return null;
  }

  /**
   * Check the shape of a dog's clinic vaccine check: {reference, validThrough}, with a
   * reference such as "RAC-CHK-7QK2MD" and the date the clinic checked through. Whether
   * that date covers the stay is checked against the draft (checkClinicChecks).
   *
   * :param check: The clinic check.
   * :param field: The field prefix for a refusal, such as "dogs[0].clinicCheck".
   * :return: A refusal, or null when it is well formed.
   */
  static checkClinicCheckShape(check, field) {
    if (typeof check !== "object" || Array.isArray(check)) {
      return SiteStore.refusal("A clinic check needs the clinic's reference and the date it checked through.", field);
    }
    const reference = typeof check.reference === "string" ? check.reference.trim().toUpperCase() : "";
    if (!SiteStore.CHECK_REFERENCE.test(reference)) {
      return SiteStore.refusal(
        "A clinic check reference looks like RAC-CHK-7QK2MD: copy it from the clinic's result.", `${field}.reference`);
    }
    if (!SiteStore.isDate(check.validThrough)) {
      return SiteStore.refusal(
        "Give the date the clinic checked the vaccines through, YYYY-MM-DD, from its result.", `${field}.validThrough`);
    }
    return null;
  }

  /**
   * Check that each clinic check being written covers the stay: the clinic must have
   * checked through the check-out date or later. A check through an earlier date, such
   * as a wrong year, says nothing about the stay, so it is refused and nothing is written.
   *
   * :param dogs: The dogs being written, already checked.
   * :param checkOut: The draft's check-out date after the change, or null.
   * :return: A refusal, or null.
   */
  static checkClinicChecks(dogs, checkOut) {
    for (let index = 0; index < (dogs ?? []).length; index += 1) {
      const check = dogs[index].clinicCheck;
      if (check === undefined || check === null) {
        continue;
      }
      const field = `dogs[${index}].clinicCheck.validThrough`;
      if (!SiteStore.isDate(checkOut)) {
        return SiteStore.refusal(
          "Write the stay's check-out date before recording a clinic check, then ask the clinic to check through it.", field);
      }
      if (check.validThrough < checkOut) {
        return SiteStore.refusal(
          `Dog ${index + 1}'s clinic check is only through ${check.validThrough} (${SiteStore.dateLabel(check.validThrough)}), ` +
          `before check-out, ${checkOut} (${SiteStore.dateLabel(checkOut)}). Nothing was written and the vaccines are not ` +
          `confirmed. Ask the clinic again to check through the check-out date, ${checkOut}, copied from ` +
          "stayDates in website_get_lodge_info.", field);
      }
    }
    return null;
  }

  /**
   * Check a list of dogs: 1 to MAX_DOGS, each one valid.
   *
   * :param dogs: The list.
   * :return: A refusal, or null when the list is fine.
   */
  static checkDogs(dogs) {
    if (!Array.isArray(dogs) || dogs.length === 0) {
      return SiteStore.refusal("Add at least one dog.", "dogs");
    }
    if (dogs.length > SiteStore.MAX_DOGS) {
      return SiteStore.refusal(`One booking can include at most ${SiteStore.MAX_DOGS} dogs.`, "dogs");
    }
    for (let index = 0; index < dogs.length; index += 1) {
      const problem = SiteStore.checkDog(dogs[index], index);
      if (problem) {
        return problem;
      }
    }
    return null;
  }

  /**
   * Check the shape of a vaccine record: an object whose known keys are each an expiry
   * date or null. Missing keys count as null.
   *
   * :param vaccines: The record.
   * :param field: The field prefix for a refusal.
   * :return: A refusal, or null when the record is well formed.
   */
  static checkVaccineDates(vaccines, field) {
    if (vaccines === null || typeof vaccines !== "object" || Array.isArray(vaccines)) {
      return SiteStore.refusal("Vaccines must be an object of expiry dates.", field);
    }
    const known = SiteStore.VACCINES.map((vaccine) => vaccine.id);
    for (const key of Object.keys(vaccines)) {
      if (!known.includes(key)) {
        return SiteStore.refusal(`Unknown vaccine "${key}". Use: ${known.join(", ")}.`, `${field}.${key}`);
      }
      const value = vaccines[key];
      if (value !== null && value !== undefined && !SiteStore.isDate(value)) {
        return SiteStore.refusal(
          `Write the ${key} expiry date as YYYY-MM-DD, or leave it empty.`, `${field}.${key}`);
      }
    }
    return null;
  }

  /**
   * Check the shape of a dog's pending clinic boosters: a list of at most one per vaccine,
   * each {vaccine, reference, appointmentDate} with a reference such as "RAC-7QK2MD" and
   * a date. Whether the date fits the stay is checked with the policy, at hold time.
   *
   * :param boosters: The list.
   * :param field: The field prefix for a refusal, such as "dogs[0].pendingBoosters".
   * :return: A refusal, or null when the list is well formed. A refusal about one
   *   booster names its field by vaccine, such as "dogs[0].pendingBoosters.rabies.reference".
   */
  static checkPendingBoosters(boosters, field) {
    if (!Array.isArray(boosters)) {
      return SiteStore.refusal("Pending boosters must be a list.", field);
    }
    const known = SiteStore.VACCINES.map((vaccine) => vaccine.id);
    const seen = new Set();
    for (let index = 0; index < boosters.length; index += 1) {
      const booster = boosters[index];
      if (booster === null || typeof booster !== "object" || Array.isArray(booster)) {
        return SiteStore.refusal("Each pending booster needs a vaccine, a clinic reference and a date.", `${field}[${index}]`);
      }
      if (!known.includes(booster.vaccine)) {
        return SiteStore.refusal(
          `Choose the booster's vaccine from: ${known.join(", ")}.`, `${field}[${index}].vaccine`);
      }
      const at = `${field}.${booster.vaccine}`;
      const name = SiteStore.VACCINES.find((vaccine) => vaccine.id === booster.vaccine).name;
      if (seen.has(booster.vaccine)) {
        return SiteStore.refusal(`A ${name} booster is listed twice.`, at);
      }
      seen.add(booster.vaccine);
      const reference = typeof booster.reference === "string" ? booster.reference.trim().toUpperCase() : "";
      if (reference === "") {
        return SiteStore.refusal(
          `Enter the clinic's reference for the ${name} booster, such as RAC-7QK2MD.`, `${at}.reference`);
      }
      if (!SiteStore.BOOSTER_REFERENCE.test(reference)) {
        return SiteStore.refusal(
          `A clinic booster reference looks like RAC-7QK2MD: RAC- and 6 letters or digits.`, `${at}.reference`);
      }
      if (!SiteStore.isDate(booster.appointmentDate)) {
        return SiteStore.refusal(
          `Enter the date of the ${name} booster appointment, written as YYYY-MM-DD.`, `${at}.appointmentDate`);
      }
    }
    return null;
  }

  // ---- Read-only rules ----------------------------------------------------------

  /**
   * Find the size class for a weight: small under 25 lb, medium 25 to 60 lb, large over 60.
   *
   * :param weightLb: The weight in pounds.
   * :return: {ok: true, size, name, description}, or a refusal.
   */
  static sizeFor(weightLb) {
    const problem = SiteStore.checkWeight(weightLb, "weightLb");
    if (problem) {
      return problem;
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
   * The same as SiteStore.sizeFor, on an instance.
   *
   * :param weightLb: The weight in pounds.
   * :return: The size result.
   */
  sizeFor(weightLb) {
    return SiteStore.sizeFor(weightLb);
  }

  /**
   * Count the rooms of one size still free on one night.
   *
   * :param size: The size id.
   * :param date: The night's date.
   * :return: Rooms left, never below 0.
   */
  roomsLeft(size, date) {
    let taken = 0;
    for (const booking of this.bookings) {
      if (booking.size === size && booking.checkIn <= date && date < booking.checkOut) {
        taken += 1;
      }
    }
    return Math.max(0, SiteStore.ROOMS[size] - taken);
  }

  /**
   * Show rooms left of one size for each night of a stay.
   *
   * :param input.checkIn: Check-in date.
   * :param input.checkOut: Check-out date.
   * :param input.size: "small", "medium" or "large".
   * :param input.today: Today's date.
   * :param input.rooms: Rooms needed each night, 1 by default.
   * :return: {ok, size, rooms, nights: [{date, label, roomsLeft, roomsTotal}]}; when a
   *   night has too few rooms, ok is false and reason, field and fullNight name the first.
   */
  availability(input) {
    const { checkIn, checkOut, size, today, rooms = 1 } = input ?? {};
    if (!Object.hasOwn(SiteStore.ROOMS, size ?? "")) {
      return SiteStore.refusal('Choose a size: "small", "medium" or "large".', "size");
    }
    if (!Number.isInteger(rooms) || rooms < 1 || rooms > SiteStore.MAX_DOGS) {
      return SiteStore.refusal(`Rooms must be a whole number from 1 to ${SiteStore.MAX_DOGS}.`, "rooms");
    }
    const stay = SiteStore.checkStayDates({ today, checkIn, checkOut });
    if (!stay.ok) {
      return stay;
    }
    const nights = stay.nights.map((date) => ({
      ...SiteStore.dated(date),
      roomsLeft: this.roomsLeft(size, date),
      roomsTotal: SiteStore.ROOMS[size],
    }));
    const result = { ok: true, size: size, rooms: rooms, nights: nights };
    const full = nights.find((night) => night.roomsLeft < rooms);
    if (full) {
      const what = rooms === 1 ? "room" : `${rooms} rooms`;
      const sizeName = SiteStore.SIZES.find((entry) => entry.id === size).name.toLowerCase();
      return {
        ...result,
        ok: false,
        reason: `No ${sizeName} ${what} free on the night of ${full.label} (${full.roomsLeft} left).`,
        field: "checkIn",
        fullNight: { date: full.date, label: full.label },
      };
    }
    return result;
  }

  /**
   * Show rooms left of every size for each night from tomorrow, for the calendar strip.
   *
   * :param input.today: Today's date.
   * :param input.days: How many nights to show, 1 to MAX_ADVANCE_DAYS; 30 by default.
   * :return: {ok: true, nights: [{date, label, peak, sizes: {small: {left, total}, ...},
   *   full: [size ids with no room left]}]}, or a refusal.
   */
  calendar(input) {
    const { today, days = 30 } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    if (!Number.isInteger(days) || days < 1 || days > SiteStore.MAX_ADVANCE_DAYS) {
      return SiteStore.refusal(`Days must be a whole number from 1 to ${SiteStore.MAX_ADVANCE_DAYS}.`, "days");
    }
    const nights = [];
    for (let offset = 1; offset <= days; offset += 1) {
      const date = SiteStore.addDays(today, offset);
      const sizes = {};
      const full = [];
      for (const size of SiteStore.SIZES) {
        const left = this.roomsLeft(size.id, date);
        sizes[size.id] = { left: left, total: SiteStore.ROOMS[size.id] };
        if (left === 0) {
          full.push(size.id);
        }
      }
      nights.push({ ...SiteStore.dated(date), peak: SiteStore.peakPeriodFor(date) !== null, sizes: sizes, full: full });
    }
    return { ok: true, nights: nights };
  }

  /**
   * Price a stay: a line for each dog and each night, the multi-dog discount, add-ons,
   * the total and the deposit.
   *
   * :param input.today: Today's date.
   * :param input.checkIn: Check-in date.
   * :param input.checkOut: Check-out date.
   * :param input.dogs: [{name, weightLb, suite, addOns}].
   * :return: The quote, or a refusal.
   */
  quoteStay(input) {
    const { today, checkIn, checkOut, dogs } = input ?? {};
    const stay = SiteStore.checkStayDates({ today, checkIn, checkOut });
    if (!stay.ok) {
      return stay;
    }
    const problem = SiteStore.checkDogs(dogs);
    if (problem) {
      return problem;
    }
    const nightCount = stay.nights.length;
    const quotedDogs = [];
    for (let index = 0; index < dogs.length; index += 1) {
      quotedDogs.push(SiteStore.quoteDog(dogs[index], index, stay.nights));
    }
    const sum = (key) => quotedDogs.reduce((total, dog) => total + dog[key], 0);
    const stayCents = sum("stayCents");
    const discountCents = sum("discountCents");
    const addOnsCents = sum("addOnsCents");
    const totalCents = sum("totalCents");
    const depositCents = SiteStore.percentOf(totalCents, SiteStore.DEPOSIT_PERCENT);
    const peakNights = stay.nights.filter((date) => SiteStore.peakPeriodFor(date) !== null);
    return {
      ok: true,
      checkIn: SiteStore.dated(checkIn),
      checkOut: SiteStore.dated(checkOut),
      nightCount: nightCount,
      nights: stay.nights.map((date) => ({ ...SiteStore.dated(date), peak: SiteStore.peakPeriodFor(date) !== null })),
      peakNights: peakNights.map(SiteStore.dated),
      dogs: quotedDogs,
      stayCents: stayCents,
      stay: SiteStore.money(stayCents),
      discountCents: discountCents,
      discount: SiteStore.money(discountCents),
      addOnsCents: addOnsCents,
      addOns: SiteStore.money(addOnsCents),
      totalCents: totalCents,
      total: SiteStore.money(totalCents),
      depositPercent: SiteStore.DEPOSIT_PERCENT,
      depositCents: depositCents,
      deposit: SiteStore.money(depositCents),
      balanceCents: totalCents - depositCents,
      balance: SiteStore.money(totalCents - depositCents),
    };
  }

  /**
   * Price one checked dog over the given nights.
   *
   * :param dog: The dog, already checked.
   * :param index: Its place in the list; every dog after the first gets the discount.
   * :param nights: The night dates.
   * :return: The dog's lines and totals.
   */
  static quoteDog(dog, index, nights) {
    const size = SiteStore.sizeFor(dog.weightLb).size;
    const suite = dog.suite === true;
    const baseCents = SiteStore.NIGHTLY_RATES[size];
    const suiteCents = suite ? SiteStore.SUITE_CENTS : 0;
    const lines = nights.map((date) => {
      const period = SiteStore.peakPeriodFor(date);
      const surchargeCents = period
        ? SiteStore.percentOf(baseCents + suiteCents, SiteStore.PEAK_SURCHARGE_PERCENT) : 0;
      const rateCents = baseCents + suiteCents + surchargeCents;
      return {
        ...SiteStore.dated(date),
        peak: period !== null,
        peakName: period ? period.name : null,
        baseCents: baseCents,
        base: SiteStore.money(baseCents),
        suiteCents: suiteCents,
        suite: SiteStore.money(suiteCents),
        peakSurchargeCents: surchargeCents,
        peakSurcharge: SiteStore.money(surchargeCents),
        rateCents: rateCents,
        rate: SiteStore.money(rateCents),
      };
    });
    const stayCents = lines.reduce((total, line) => total + line.rateCents, 0);
    const discountPercent = index > 0 ? SiteStore.MULTI_DOG_DISCOUNT_PERCENT : 0;
    const discountCents = SiteStore.percentOf(stayCents, discountPercent);
    const addOns = (dog.addOns || []).map((id) => {
      const addOn = SiteStore.findAddOn(id);
      const cents = addOn.centsPerNight * nights.length;
      return {
        id: addOn.id,
        name: addOn.name,
        centsPerNight: addOn.centsPerNight,
        perNight: SiteStore.money(addOn.centsPerNight),
        nights: nights.length,
        cents: cents,
        amount: SiteStore.money(cents),
      };
    });
    const addOnsCents = addOns.reduce((total, addOn) => total + addOn.cents, 0);
    const totalCents = stayCents - discountCents + addOnsCents;
    return {
      name: dog.name.trim(),
      weightLb: dog.weightLb,
      size: size,
      suite: suite,
      nights: lines,
      stayCents: stayCents,
      stay: SiteStore.money(stayCents),
      discountPercent: discountPercent,
      discountCents: discountCents,
      discount: SiteStore.money(discountCents),
      addOns: addOns,
      addOnsCents: addOnsCents,
      addOnsTotal: SiteStore.money(addOnsCents),
      totalCents: totalCents,
      total: SiteStore.money(totalCents),
    };
  }

  /**
   * Check one dog's vaccines against the policy: rabies, DHPP and bordetella must each
   * be valid through the check-out date. Expiring on the check-out date is fine. A
   * vaccine that fails can be covered by a pending clinic booster whose appointment is
   * after today and at least BOOSTER_LEAD_DAYS before check-in.
   *
   * :param input.checkOut: The check-out date.
   * :param input.vaccines: {rabies, dhpp, bordetella}, each an expiry date or null.
   * :param input.pendingBoosters: Optional [{vaccine, reference, appointmentDate}].
   * :param input.today: Today's date; needed when pendingBoosters is given.
   * :param input.checkIn: The check-in date; needed when pendingBoosters is given.
   * :return: {ok, missing: [ids], expiresBefore: [{vaccine, name, expires, expiresLabel}],
   *   pendingBoosters: [{vaccine, name, reference, appointmentDate: {date, label}}] (the
   *   boosters that cover a failing vaccine), checkOut}; when ok is false, reason and
   *   field say what to fix.
   */
  static checkVaccinePolicy(input) {
    const { checkOut, vaccines, pendingBoosters = [], today, checkIn } = input ?? {};
    if (!SiteStore.isDate(checkOut)) {
      return SiteStore.refusal("Choose a check-out date, written as YYYY-MM-DD.", "checkOut");
    }
    const shape = SiteStore.checkVaccineDates(vaccines, "vaccines");
    if (shape) {
      return shape;
    }
    const boosterShape = SiteStore.checkPendingBoosters(pendingBoosters, "pendingBoosters");
    if (boosterShape) {
      return boosterShape;
    }
    if (pendingBoosters.length > 0) {
      if (!SiteStore.isDate(today)) {
        return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
      }
      if (!SiteStore.isDate(checkIn)) {
        return SiteStore.refusal("Choose a check-in date, written as YYYY-MM-DD.", "checkIn");
      }
    }
    const missing = [];
    const expiresBefore = [];
    for (const vaccine of SiteStore.VACCINES) {
      const expires = vaccines[vaccine.id];
      if (expires === null || expires === undefined) {
        missing.push(vaccine.id);
      } else if (expires < checkOut) {
        expiresBefore.push({
          vaccine: vaccine.id,
          name: vaccine.name,
          expires: expires,
          expiresLabel: SiteStore.dateLabel(expires),
        });
      }
    }
    const nameOf = (id) => SiteStore.VACCINES.find((vaccine) => vaccine.id === id).name;
    const covered = [];
    const problems = [];
    const latest = pendingBoosters.length > 0 ? SiteStore.addDays(checkIn, -SiteStore.BOOSTER_LEAD_DAYS) : null;
    for (const id of [...missing, ...expiresBefore.map((entry) => entry.vaccine)]) {
      const booster = pendingBoosters.find((entry) => entry.vaccine === id);
      if (booster === undefined) {
        continue;
      }
      const date = booster.appointmentDate;
      if (date > today && date <= latest) {
        covered.push({
          vaccine: id,
          name: nameOf(id),
          reference: booster.reference.trim().toUpperCase(),
          appointmentDate: SiteStore.dated(date),
        });
      } else {
        problems.push({
          vaccine: id,
          field: `pendingBoosters.${id}.appointmentDate`,
          reason: `The ${nameOf(id)} booster must be after today and ` +
            `at least ${SiteStore.BOOSTER_LEAD_DAYS} day before check-in (${SiteStore.dateLabel(checkIn)}).`,
        });
      }
    }
    const isCovered = (id) => covered.some((entry) => entry.vaccine === id);
    const result = {
      ok: missing.every(isCovered) && expiresBefore.every((entry) => isCovered(entry.vaccine)),
      missing: missing,
      expiresBefore: expiresBefore,
      pendingBoosters: covered,
      checkOut: SiteStore.dated(checkOut),
    };
    if (result.ok) {
      return result;
    }
    // A vaccine whose booster has a wrong date gets only the booster's sentence.
    const explained = (id) => isCovered(id) || problems.some((problem) => problem.vaccine === id);
    const parts = [];
    const uncoveredMissing = missing.filter((id) => !explained(id));
    if (uncoveredMissing.length > 0) {
      parts.push(`No record for ${uncoveredMissing.map(nameOf).join(", ")}.`);
    }
    for (const entry of expiresBefore.filter((item) => !explained(item.vaccine))) {
      parts.push(`${entry.name} expires ${entry.expiresLabel}, before check-out on ${result.checkOut.label}.`);
    }
    for (const problem of problems) {
      parts.push(problem.reason);
    }
    const first = problems.length > 0
      ? problems[0].field
      : `vaccines.${uncoveredMissing.length > 0 ? uncoveredMissing[0] : expiresBefore.find((item) => !explained(item.vaccine)).vaccine}`;
    return { ...result, reason: parts.join(" "), field: first };
  }

  /**
   * The same as SiteStore.checkVaccinePolicy, on an instance.
   *
   * :param input: {checkOut, vaccines}.
   * :return: The policy result.
   */
  checkVaccinePolicy(input) {
    return SiteStore.checkVaccinePolicy(input);
  }

  // ---- Public reads, for the assistant and other sites ---------------------------

  /**
   * Check that rooms are free for a size on every night of a stay, with today's date.
   * Changes nothing.
   *
   * :param input: {today, checkIn, checkOut, size, rooms}.
   * :return: The availability result with today, or a refusal.
   */
  publicAvailability(input) {
    const { today, checkIn, checkOut, size, rooms } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const result = this.availability({ today, checkIn, checkOut, size, rooms });
    return { ...result, today: SiteStore.dated(today) };
  }

  /**
   * Price a stay for one to three dogs, with today's date, without a draft. A dog with
   * no name is called "Dog 1", "Dog 2" and so on. Changes nothing.
   *
   * :param input: {today, checkIn, checkOut, dogs: [{name?, weightLb, suite?, addOns?}]}.
   * :return: The quote with today, or a refusal.
   */
  publicQuote(input) {
    const { today, checkIn, checkOut, dogs } = input ?? {};
    if (!SiteStore.isDate(today)) {
      return SiteStore.refusal("Today's date must be a real date written as YYYY-MM-DD.", "today");
    }
    const named = Array.isArray(dogs)
      ? dogs.map((dog, index) => (dog !== null && typeof dog === "object" && !Array.isArray(dog) &&
        (typeof dog.name !== "string" || dog.name.trim() === "") ? { ...dog, name: `Dog ${index + 1}` } : dog))
      : dogs;
    const result = this.quoteStay({ today, checkIn, checkOut, dogs: named });
    return { ...result, today: SiteStore.dated(today) };
  }

  // ---- Draft booking ------------------------------------------------------------

  /**
   * Check the fields of a draft or a change to one. Dates may be null while the visitor
   * is still choosing; dogs are checked in full.
   *
   * :param fields: Any of {checkIn, checkOut, ownerName, dogs}.
   * :return: A refusal, or null when the fields are fine.
   */
  static checkDraftFields(fields) {
    if (fields === null || typeof fields !== "object" || Array.isArray(fields)) {
      return SiteStore.refusal("Give the draft's fields as an object.", "draft");
    }
    const allowed = ["checkIn", "checkOut", "ownerName", "dogs"];
    for (const key of Object.keys(fields)) {
      if (!allowed.includes(key)) {
        return SiteStore.refusal(`Unknown field "${key}". Use: ${allowed.join(", ")}.`, key);
      }
    }
    for (const key of ["checkIn", "checkOut"]) {
      const value = fields[key];
      if (value !== undefined && value !== null && !SiteStore.isDate(value)) {
        return SiteStore.refusal(`Write ${key} as YYYY-MM-DD, or leave it empty.`, key);
      }
    }
    if (fields.ownerName !== undefined) {
      if (typeof fields.ownerName !== "string") {
        return SiteStore.refusal("Your name must be text.", "ownerName");
      }
      if (fields.ownerName.trim().length > 60) {
        return SiteStore.refusal("Your name can be at most 60 characters.", "ownerName");
      }
    }
    if (fields.dogs !== undefined) {
      if (!Array.isArray(fields.dogs)) {
        return SiteStore.refusal("Dogs must be a list.", "dogs");
      }
      if (fields.dogs.length > SiteStore.MAX_DOGS) {
        return SiteStore.refusal(`One booking can include at most ${SiteStore.MAX_DOGS} dogs.`, "dogs");
      }
      for (let index = 0; index < fields.dogs.length; index += 1) {
        const problem = SiteStore.checkDog(fields.dogs[index], index);
        if (problem) {
          return problem;
        }
      }
    }
    return null;
  }

  /**
   * Put a draft in its stored form: trimmed names, defaults filled in, copies only.
   *
   * :param fields: Checked draft fields.
   * :return: The normalized fields.
   */
  static normalizeDraft(fields) {
    return {
      checkIn: fields.checkIn ?? null,
      checkOut: fields.checkOut ?? null,
      ownerName: (fields.ownerName ?? "").trim(),
      dogs: (fields.dogs ?? []).map((dog) => ({
        name: dog.name.trim(),
        weightLb: dog.weightLb,
        suite: dog.suite === true,
        addOns: [...(dog.addOns || [])],
        vaccines: {
          rabies: dog.vaccines?.rabies ?? null,
          dhpp: dog.vaccines?.dhpp ?? null,
          bordetella: dog.vaccines?.bordetella ?? null,
        },
        pendingBoosters: (dog.pendingBoosters ?? []).map((booster) => ({
          vaccine: booster.vaccine,
          reference: booster.reference.trim().toUpperCase(),
          appointmentDate: booster.appointmentDate,
        })),
        clinicCheck: dog.clinicCheck
          ? { reference: dog.clinicCheck.reference.trim().toUpperCase(), validThrough: dog.clinicCheck.validThrough }
          : null,
      })),
    };
  }

  /**
   * Start a new draft booking, replacing any current one. The version goes up.
   *
   * :param fields: Any of {checkIn, checkOut, ownerName, dogs}.
   * :return: {ok: true, draft, version}, or a refusal.
   */
  createDraft(fields) {
    fields = fields ?? {};
    const problem = SiteStore.checkDraftFields(fields);
    if (problem) {
      return problem;
    }
    const covered = SiteStore.checkClinicChecks(fields.dogs, fields.checkOut ?? null);
    if (covered) {
      return covered;
    }
    this.version += 1;
    this.draft = { ...SiteStore.normalizeDraft(fields), version: this.version };
    return { ok: true, draft: SiteStore.copy(this.draft), version: this.version };
  }

  /**
   * Change fields of the current draft. Fields left out keep their values; dogs, when
   * given, replace the whole list. The version goes up.
   *
   * :param changes: Any of {checkIn, checkOut, ownerName, dogs}, plus an optional
   *   expectedVersion that must match the current version.
   * :return: {ok: true, draft, version}, or a refusal.
   */
  updateDraft(changes) {
    changes = changes ?? {};
    if (this.draft === null) {
      return SiteStore.refusal("There is no draft booking yet. Start one first.", "draft");
    }
    const { expectedVersion, ...fields } = changes ?? {};
    if (expectedVersion !== undefined && expectedVersion !== this.version) {
      return SiteStore.refusal(
        `The draft changed since you saw it. The current version is ${this.version}.`,
        "expectedVersion", { version: this.version });
    }
    const problem = SiteStore.checkDraftFields(fields);
    if (problem) {
      return problem;
    }
    const current = this.draft;
    const checkOut = fields.checkOut !== undefined ? fields.checkOut : current.checkOut;
    const covered = SiteStore.checkClinicChecks(fields.dogs, checkOut);
    if (covered) {
      return covered;
    }
    this.version += 1;
    this.draft = {
      ...SiteStore.normalizeDraft({ ...current, ...fields }),
      version: this.version,
    };
    return { ok: true, draft: SiteStore.copy(this.draft), version: this.version };
  }

  /**
   * Read the current draft.
   *
   * :return: A copy of the draft, or null.
   */
  currentDraft() {
    return SiteStore.copy(this.draft);
  }

  /**
   * Read the bookings held in this page.
   *
   * :return: Copies of the hold receipts, oldest first.
   */
  heldBookings() {
    return SiteStore.copy(this.holds);
  }

  // ---- Holding a booking (irreversible) -----------------------------------------

  /**
   * Check, without changing anything, that a draft can be held now: the version
   * matches, the details are complete, rooms are free for every dog on every night, and
   * every dog meets the vaccine policy.
   *
   * :param input.draft: The draft to check; the current draft when left out.
   * :param input.expectedVersion: The version the visitor saw.
   * :param input.today: Today's date.
   * :return: {ok: true, version, status, quote, availability, vaccines, pendingBoosters},
   *   or a refusal. status is "held_pending_booster" when a pending clinic booster
   *   covers a failing vaccine, else "held"; pendingBoosters lists each one with its dog.
   */
  checkHold(input) {
    const { draft, expectedVersion, today } = input ?? {};
    const target = draft ?? this.draft;
    if (target === null || target === undefined) {
      return SiteStore.refusal("There is no draft booking to hold.", "draft");
    }
    if (!Number.isInteger(expectedVersion)) {
      return SiteStore.refusal("Pass expectedVersion, the draft version you saw.", "expectedVersion");
    }
    if (expectedVersion !== this.version || target.version !== this.version) {
      return SiteStore.refusal(
        `The draft changed since you saw it. Review version ${this.version} and try again.`,
        "expectedVersion", { version: this.version });
    }
    if (typeof target.ownerName !== "string" || target.ownerName.trim() === "") {
      return SiteStore.refusal("Enter your name for the booking.", "ownerName");
    }
    const quote = this.quoteStay({
      today: today, checkIn: target.checkIn, checkOut: target.checkOut, dogs: target.dogs,
    });
    if (!quote.ok) {
      return quote;
    }
    const roomsBySize = {};
    for (const dog of quote.dogs) {
      roomsBySize[dog.size] = (roomsBySize[dog.size] || 0) + 1;
    }
    const availability = {};
    for (const size of Object.keys(roomsBySize)) {
      const result = this.availability({
        checkIn: target.checkIn, checkOut: target.checkOut, size: size, today: today, rooms: roomsBySize[size],
      });
      if (!result.ok) {
        return result;
      }
      availability[size] = result;
    }
    const vaccines = [];
    const pendingBoosters = [];
    for (let index = 0; index < target.dogs.length; index += 1) {
      const dog = target.dogs[index];
      // quoteStay already checked the record's shape, so this result is a policy verdict.
      const result = SiteStore.checkVaccinePolicy({
        checkOut: target.checkOut,
        vaccines: dog.vaccines ?? {},
        pendingBoosters: dog.pendingBoosters ?? [],
        today: today,
        checkIn: target.checkIn,
      });
      vaccines.push({ name: dog.name, ...result });
      if (!result.ok) {
        return SiteStore.refusal(`${dog.name}: ${result.reason}`, `dogs[${index}].${result.field}`, {
          vaccines: vaccines,
        });
      }
      for (const booster of result.pendingBoosters) {
        pendingBoosters.push({ dog: dog.name, ...booster });
      }
    }
    return {
      ok: true,
      version: this.version,
      status: pendingBoosters.length > 0 ? "held_pending_booster" : "held",
      quote: quote,
      availability: availability,
      vaccines: vaccines,
      pendingBoosters: pendingBoosters,
    };
  }

  /**
   * Make the next reference, such as "HPL-7QK2MD", from this store's seeded sequence.
   *
   * :return: A reference no booking uses yet.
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
   * Hold the draft booking: reserve the rooms for 24 hours with the deposit due. Calls
   * checkHold first and changes nothing when it refuses. Afterwards the draft is cleared
   * and the version goes up, so the same draft cannot be held twice.
   *
   * :param input.draft: The draft to hold; the current draft when left out.
   * :param input.expectedVersion: The version the visitor saw.
   * :param input.today: Today's date.
   * :param input.time: The time now, "HH:MM" on a 24-hour clock, for the hold expiry.
   * :return: The receipt, with status "held" or "held_pending_booster" and each pending
   *   booster, or a refusal.
   */
  holdBooking(input) {
    const { draft, expectedVersion, today, time } = input ?? {};
    if (typeof time !== "string" || !SiteStore.TIME.test(time)) {
      return SiteStore.refusal("Pass the time now as HH:MM on a 24-hour clock.", "time");
    }
    const check = this.checkHold({ draft, expectedVersion, today });
    if (!check.ok) {
      return check;
    }
    const target = draft ?? this.draft;
    const quote = check.quote;
    const reference = this.nextReference();
    for (const dog of quote.dogs) {
      this.bookings.push({
        reference: reference,
        size: dog.size,
        checkIn: target.checkIn,
        checkOut: target.checkOut,
      });
    }
    const expiryDate = SiteStore.addDays(today, SiteStore.HOLD_HOURS / 24);
    const receipt = {
      ok: true,
      reference: reference,
      status: check.status,
      business: SiteStore.BUSINESS.name,
      ownerName: target.ownerName.trim(),
      checkIn: quote.checkIn,
      checkOut: quote.checkOut,
      nightCount: quote.nightCount,
      dogs: quote.dogs.map((dog) => ({
        name: dog.name,
        size: dog.size,
        suite: dog.suite,
        addOns: dog.addOns.map((addOn) => addOn.id),
        totalCents: dog.totalCents,
        total: dog.total,
      })),
      totalCents: quote.totalCents,
      total: quote.total,
      depositDueCents: quote.depositCents,
      depositDue: quote.deposit,
      pendingBoosters: check.pendingBoosters,
      balanceCents: quote.balanceCents,
      balance: quote.balance,
      heldAt: { ...SiteStore.dated(today), time: time },
      holdExpires: {
        date: expiryDate,
        time: time,
        label: `${SiteStore.dateLabel(expiryDate)} at ${SiteStore.timeLabel(time)}`,
      },
      notice: SiteStore.BUSINESS.demoNotice,
    };
    this.holds.push(receipt);
    this.draft = null;
    this.version += 1;
    return { ...SiteStore.copy(receipt), version: this.version };
  }
}

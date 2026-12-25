// Tests for Hudson Paws Lodge's business rules. Run with `node --test` from lodge/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SiteStore } from "../js/site-store.js";

const TODAY = "2026-12-20";
const GOOD_VACCINES = { rabies: "2027-06-01", dhpp: "2027-06-01", bordetella: "2027-06-01" };

function dog(name, weightLb, extra = {}) {
  return { name: name, weightLb: weightLb, suite: false, addOns: [], ...extra };
}

function assertRefusal(result, field) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.reason, "string");
  assert.ok(result.reason.length > 0);
  assert.equal(result.field, field);
}

// ---- Sizes ----------------------------------------------------------------------

test("24 lb is small", () => {
  assert.equal(new SiteStore().sizeFor(24).size, "small");
});

test("25 lb is medium", () => {
  assert.equal(new SiteStore().sizeFor(25).size, "medium");
});

test("60 lb is medium", () => {
  assert.equal(new SiteStore().sizeFor(60).size, "medium");
});

test("61 lb is large", () => {
  assert.equal(new SiteStore().sizeFor(61).size, "large");
});

test("a weight that is not a positive number is refused", () => {
  assertRefusal(SiteStore.sizeFor(0), "weightLb");
  assertRefusal(SiteStore.sizeFor("40"), "weightLb");
  assertRefusal(SiteStore.sizeFor(Number.NaN), "weightLb");
});

// ---- Quotes ---------------------------------------------------------------------

test("a quote crossing into peak dates charges the surcharge only on peak nights", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2026-12-22", checkOut: "2026-12-26", dogs: [dog("Biscuit", 20)],
  });
  assert.equal(quote.ok, true);
  assert.equal(quote.nightCount, 4);
  const nights = quote.dogs[0].nights;
  assert.deepEqual(nights.map((night) => night.peak), [false, false, true, true]);
  assert.deepEqual(nights.map((night) => night.rateCents), [4500, 4500, 5400, 5400]);
  assert.equal(nights[2].label, "Thu, Dec 24, 2026");
  assert.deepEqual(quote.peakNights.map((night) => night.date), ["2026-12-24", "2026-12-25"]);
  assert.equal(quote.totalCents, 19800);
  assert.equal(quote.total, "$198.00");
  assert.equal(quote.depositCents, 4950);
});

test("a stay that is entirely peak surcharges every night, suite included", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2026-12-28", checkOut: "2026-12-31", dogs: [dog("Moose", 40, { suite: true })],
  });
  assert.equal(quote.ok, true);
  for (const night of quote.dogs[0].nights) {
    assert.equal(night.peak, true);
    assert.equal(night.baseCents, 5500);
    assert.equal(night.suiteCents, 1500);
    assert.equal(night.peakSurchargeCents, 1400);
    assert.equal(night.rateCents, 8400);
    assert.equal(night.rate, "$84.00");
  }
  assert.equal(quote.totalCents, 25200);
  assert.equal(quote.checkIn.label, "Mon, Dec 28, 2026");
});

test("each dog after the first gets 10% off its stay", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2027-01-10", checkOut: "2027-01-12",
    dogs: [dog("Pip", 15), dog("Bear", 80)],
  });
  assert.equal(quote.ok, true);
  assert.equal(quote.dogs[0].discountCents, 0);
  assert.equal(quote.dogs[0].totalCents, 9000);
  assert.equal(quote.dogs[1].stayCents, 13000);
  assert.equal(quote.dogs[1].discountPercent, 10);
  assert.equal(quote.dogs[1].discountCents, 1300);
  assert.equal(quote.dogs[1].totalCents, 11700);
  assert.equal(quote.discountCents, 1300);
  assert.equal(quote.totalCents, 20700);
  assert.equal(quote.total, "$207.00");
});

test("add-ons are charged per dog per night", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-08",
    dogs: [dog("Juniper", 45, { addOns: ["walk", "playgroup"] })],
  });
  assert.equal(quote.ok, true);
  const addOns = quote.dogs[0].addOns;
  assert.deepEqual(addOns.map((addOn) => [addOn.id, addOn.cents]), [["walk", 2400], ["playgroup", 3600]]);
  assert.equal(quote.stayCents, 16500);
  assert.equal(quote.addOnsCents, 6000);
  assert.equal(quote.totalCents, 22500);
});

test("an unknown add-on is refused", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-08", dogs: [dog("Juniper", 45, { addOns: ["spa"] })],
  });
  assertRefusal(quote, "dogs[0].addOns");
});

test("the deposit is 25% rounded half up, and the discount skips add-ons", () => {
  const quote = new SiteStore().quoteStay({
    today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-06",
    dogs: [dog("Pip", 15), dog("Dot", 12, { addOns: ["walk"] })],
  });
  assert.equal(quote.ok, true);
  // Dot: 4500 stay - 450 discount (not on the walk) + 800 walk = 4850.
  assert.equal(quote.dogs[1].discountCents, 450);
  assert.equal(quote.dogs[1].totalCents, 4850);
  assert.equal(quote.totalCents, 9350);
  // 9350 * 25% = 2337.5 cents, rounded half up.
  assert.equal(quote.depositCents, 2338);
  assert.equal(quote.deposit, "$23.38");
  assert.equal(quote.balanceCents, 7012);
});

// ---- Stay dates -----------------------------------------------------------------

test("a full night blocks a stay and is named", () => {
  const store = new SiteStore();
  const result = store.availability({ checkIn: "2026-12-30", checkOut: "2027-01-02", size: "large", today: TODAY });
  assert.equal(result.ok, false);
  assert.equal(result.field, "checkIn");
  assert.equal(result.fullNight.date, "2026-12-31");
  assert.match(result.reason, /Thu, Dec 31, 2026/);
  assert.deepEqual(result.nights.map((night) => night.roomsLeft), [2, 0, 0]);
});

test("medium has one room left over Christmas, so one dog fits and two do not", () => {
  const store = new SiteStore();
  const one = store.availability({ checkIn: "2026-12-24", checkOut: "2026-12-28", size: "medium", today: TODAY });
  assert.equal(one.ok, true);
  assert.deepEqual(one.nights.map((night) => night.roomsLeft), [1, 1, 1, 1]);
  const two = store.availability({
    checkIn: "2026-12-24", checkOut: "2026-12-28", size: "medium", today: TODAY, rooms: 2,
  });
  assert.equal(two.ok, false);
  assert.equal(two.fullNight.date, "2026-12-24");
});

// ---- Presidents' Day weekend ------------------------------------------------------

test("large is full on Sat, Feb 13 and Sun, Feb 14, so a large stay over the weekend is refused", () => {
  const today = "2027-01-10";
  const store = new SiteStore();
  const large = store.availability({ checkIn: "2027-02-12", checkOut: "2027-02-16", size: "large", today: today });
  assertRefusal(large, "checkIn");
  assert.equal(large.fullNight.date, "2027-02-13");
  assert.equal(large.reason, "No large room free on the night of Sat, Feb 13, 2027 (0 left).");
  assert.deepEqual(large.nights.map((night) => night.roomsLeft), [2, 0, 0, 3]);
  // Holding the stay is refused for the same night.
  heldDraft(store, { checkIn: "2027-02-12", checkOut: "2027-02-16", dogs: [dog("Max", 72, { vaccines: GOOD_VACCINES })] });
  const hold = store.checkHold({ expectedVersion: 1, today: today });
  assertRefusal(hold, "checkIn");
  assert.equal(hold.fullNight.date, "2027-02-13");
  assert.match(hold.reason, /Sat, Feb 13, 2027/);
});

test("medium has one room left each night of the weekend: one dog fits, at the peak rate every night", () => {
  const today = "2027-01-10";
  const store = new SiteStore();
  const one = store.availability({ checkIn: "2027-02-12", checkOut: "2027-02-16", size: "medium", today: today });
  assert.equal(one.ok, true);
  assert.deepEqual(one.nights.map((night) => night.roomsLeft), [1, 1, 1, 1]);
  const two = store.availability({ checkIn: "2027-02-12", checkOut: "2027-02-16", size: "medium", rooms: 2, today: today });
  assertRefusal(two, "checkIn");
  assert.equal(two.fullNight.date, "2027-02-12");
  const quote = store.quoteStay({ today: today, checkIn: "2027-02-12", checkOut: "2027-02-16", dogs: [dog("Moose", 40)] });
  assert.equal(quote.ok, true, quote.reason);
  assert.equal(quote.nightCount, 4);
  for (const night of quote.dogs[0].nights) {
    // $55 plus the 20% peak surcharge of $11.
    assert.deepEqual([night.peak, night.baseCents, night.peakSurchargeCents, night.rateCents], [true, 5500, 1100, 6600]);
  }
  // 4 x $66 = $264; deposit 25% = $66.
  assert.deepEqual([quote.totalCents, quote.total, quote.depositCents, quote.deposit], [26400, "$264.00", 6600, "$66.00"]);
});

test("a stay over 21 nights is refused, and 21 nights is allowed", () => {
  const store = new SiteStore();
  const tooLong = store.quoteStay({ today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-27", dogs: [dog("Pip", 15)] });
  assertRefusal(tooLong, "checkOut");
  const longest = store.quoteStay({ today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-26", dogs: [dog("Pip", 15)] });
  assert.equal(longest.ok, true);
  assert.equal(longest.nightCount, 21);
});

test("check-in in the past or today is refused; tomorrow is allowed", () => {
  const store = new SiteStore();
  const past = store.quoteStay({ today: TODAY, checkIn: "2026-12-19", checkOut: "2026-12-22", dogs: [dog("Pip", 15)] });
  assertRefusal(past, "checkIn");
  assert.equal(past.earliest.label, "Mon, Dec 21, 2026");
  const sameDay = store.quoteStay({ today: TODAY, checkIn: TODAY, checkOut: "2026-12-22", dogs: [dog("Pip", 15)] });
  assertRefusal(sameDay, "checkIn");
  const tomorrow = store.quoteStay({ today: TODAY, checkIn: "2026-12-21", checkOut: "2026-12-22", dogs: [dog("Pip", 15)] });
  assert.equal(tomorrow.ok, true);
});

test("check-in more than 90 days out is refused; exactly 90 is allowed", () => {
  const store = new SiteStore();
  const tooFar = store.quoteStay({ today: TODAY, checkIn: "2027-03-21", checkOut: "2027-03-23", dogs: [dog("Pip", 15)] });
  assertRefusal(tooFar, "checkIn");
  const edge = store.quoteStay({ today: TODAY, checkIn: "2027-03-20", checkOut: "2027-03-23", dogs: [dog("Pip", 15)] });
  assert.equal(edge.ok, true);
});

test("check-out on or before check-in, and badly written dates, are refused", () => {
  const store = new SiteStore();
  assertRefusal(store.quoteStay({ today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-05", dogs: [dog("Pip", 15)] }), "checkOut");
  assertRefusal(store.quoteStay({ today: TODAY, checkIn: "2027-02-30", checkOut: "2027-03-02", dogs: [dog("Pip", 15)] }), "checkIn");
  assertRefusal(store.quoteStay({ today: "12/20/2026", checkIn: "2027-01-05", checkOut: "2027-01-06", dogs: [dog("Pip", 15)] }), "today");
  assertRefusal(store.quoteStay({ today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-06", dogs: [] }), "dogs");
});

// ---- Vaccine policy -------------------------------------------------------------

test("a vaccine expiring on the check-out date passes", () => {
  const result = SiteStore.checkVaccinePolicy({
    checkOut: "2027-01-08", vaccines: { ...GOOD_VACCINES, bordetella: "2027-01-08" },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.expiresBefore, []);
});

test("a vaccine expiring the day before check-out fails", () => {
  const result = SiteStore.checkVaccinePolicy({
    checkOut: "2027-01-08", vaccines: { ...GOOD_VACCINES, rabies: "2027-01-07" },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.expiresBefore, [
    { vaccine: "rabies", name: "Rabies", expires: "2027-01-07", expiresLabel: "Thu, Jan 7, 2027" },
  ]);
  assert.equal(result.field, "vaccines.rabies");
});

test("a missing vaccine fails", () => {
  const result = SiteStore.checkVaccinePolicy({
    checkOut: "2027-01-08", vaccines: { rabies: "2027-06-01", dhpp: null },
  });
  assert.equal(result.ok, false);
  assert.deepEqual(result.missing, ["dhpp", "bordetella"]);
  assert.match(result.reason, /DHPP/);
});

test("a badly written vaccine date is refused", () => {
  const result = SiteStore.checkVaccinePolicy({
    checkOut: "2027-01-08", vaccines: { ...GOOD_VACCINES, dhpp: "soon" },
  });
  assertRefusal(result, "vaccines.dhpp");
});

// ---- Draft and hold -------------------------------------------------------------

function heldDraft(store, extra = {}) {
  return store.createDraft({
    checkIn: "2027-01-10",
    checkOut: "2027-01-13",
    ownerName: "Rosa Lindqvist",
    dogs: [dog("Pip", 15, { vaccines: GOOD_VACCINES }), dog("Bear", 80, { vaccines: GOOD_VACCINES })],
    ...extra,
  });
}

test("createDraft and updateDraft each bump the version", () => {
  const store = new SiteStore();
  const created = heldDraft(store);
  assert.equal(created.ok, true);
  assert.equal(created.version, 1);
  const updated = store.updateDraft({ checkOut: "2027-01-14" });
  assert.equal(updated.version, 2);
  assert.equal(updated.draft.checkOut, "2027-01-14");
  assert.equal(updated.draft.dogs.length, 2);
  const stale = store.updateDraft({ checkOut: "2027-01-15", expectedVersion: 1 });
  assertRefusal(stale, "expectedVersion");
  assert.equal(store.currentDraft().checkOut, "2027-01-14");
  const recreated = heldDraft(store);
  assert.equal(recreated.version, 3);
});

test("holdBooking refuses a version mismatch and changes nothing", () => {
  const store = new SiteStore();
  heldDraft(store);
  store.updateDraft({ ownerName: "Rosa L." });
  const result = store.holdBooking({ expectedVersion: 1, today: TODAY, time: "14:30" });
  assertRefusal(result, "expectedVersion");
  assert.deepEqual(store.heldBookings(), []);
  assert.equal(store.currentDraft().version, 2);
  const after = store.availability({ checkIn: "2027-01-10", checkOut: "2027-01-13", size: "large", today: TODAY });
  assert.deepEqual(after.nights.map((night) => night.roomsLeft), [4, 4, 4]);
});

test("checkHold refuses a dog whose vaccine lapses during the stay", () => {
  const store = new SiteStore();
  heldDraft(store, {
    dogs: [dog("Pip", 15, { vaccines: GOOD_VACCINES }), dog("Bear", 80, { vaccines: { ...GOOD_VACCINES, dhpp: "2027-01-12" } })],
  });
  const result = store.checkHold({ expectedVersion: 1, today: TODAY });
  assertRefusal(result, "dogs[1].vaccines.dhpp");
  assert.match(result.reason, /^Bear: /);
});

test("checkHold refuses when a night is full for one of the dogs", () => {
  const store = new SiteStore();
  heldDraft(store, { checkIn: "2026-12-30", checkOut: "2027-01-02" });
  const result = store.checkHold({ expectedVersion: 1, today: TODAY });
  assertRefusal(result, "checkIn");
  assert.equal(result.fullNight.date, "2026-12-31");
});

test("holdBooking holds the rooms and returns a receipt with the deposit and expiry", () => {
  const store = new SiteStore();
  heldDraft(store);
  const check = store.checkHold({ expectedVersion: 1, today: TODAY });
  assert.equal(check.ok, true);
  assert.deepEqual(store.heldBookings(), [], "checkHold changes nothing");
  const receipt = store.holdBooking({ expectedVersion: 1, today: TODAY, time: "14:30" });
  assert.equal(receipt.ok, true);
  assert.match(receipt.reference, /^HPL-[A-Z0-9]{6}$/);
  assert.equal(receipt.status, "held");
  assert.equal(check.status, "held");
  assert.deepEqual(receipt.pendingBoosters, []);
  assert.equal(receipt.totalCents, check.quote.totalCents);
  assert.equal(receipt.depositDueCents, check.quote.depositCents);
  assert.equal(receipt.depositDue, SiteStore.money(check.quote.depositCents));
  assert.deepEqual(receipt.holdExpires, { date: "2026-12-21", time: "14:30", label: "Mon, Dec 21, 2026 at 2:30 PM" });
  const large = store.availability({ checkIn: "2027-01-10", checkOut: "2027-01-13", size: "large", today: TODAY });
  assert.deepEqual(large.nights.map((night) => night.roomsLeft), [3, 3, 3]);
  assert.equal(store.currentDraft(), null);
  const again = store.holdBooking({ expectedVersion: 1, today: TODAY, time: "14:31" });
  assert.equal(again.ok, false);
  assert.equal(store.heldBookings().length, 1);
});

// ---- Pending clinic boosters ----------------------------------------------------

// Bear's DHPP expires 2027-01-12, before check-out on 2027-01-13. Check-in is 2027-01-10.
function draftWithBooster(store, booster) {
  return heldDraft(store, {
    dogs: [
      dog("Pip", 15, { vaccines: GOOD_VACCINES }),
      dog("Bear", 80, {
        vaccines: { ...GOOD_VACCINES, dhpp: "2027-01-12" },
        pendingBoosters: booster === undefined ? [] : [booster],
      }),
    ],
  });
}

test("a booster the day before check-in lets the stay be held pending the booster", () => {
  const store = new SiteStore();
  const draft = draftWithBooster(store, { vaccine: "dhpp", reference: " rac-7qk2md ", appointmentDate: "2027-01-09" });
  assert.equal(draft.ok, true, draft.reason);
  assert.deepEqual(draft.draft.dogs[1].pendingBoosters, [{ vaccine: "dhpp", reference: "RAC-7QK2MD", appointmentDate: "2027-01-09" }]);
  const check = store.checkHold({ expectedVersion: 1, today: TODAY });
  assert.equal(check.ok, true, check.reason);
  assert.equal(check.status, "held_pending_booster");
  const receipt = store.holdBooking({ expectedVersion: 1, today: TODAY, time: "09:15" });
  assert.equal(receipt.status, "held_pending_booster");
  assert.deepEqual(receipt.pendingBoosters, [{
    dog: "Bear",
    vaccine: "dhpp",
    name: "DHPP",
    reference: "RAC-7QK2MD",
    appointmentDate: { date: "2027-01-09", label: "Sat, Jan 9, 2027" },
  }]);
});

test("a booster on the check-in day does not cover the vaccine", () => {
  const store = new SiteStore();
  draftWithBooster(store, { vaccine: "dhpp", reference: "RAC-7QK2MD", appointmentDate: "2027-01-10" });
  const result = store.checkHold({ expectedVersion: 1, today: TODAY });
  assertRefusal(result, "dogs[1].pendingBoosters.dhpp.appointmentDate");
  assert.equal(result.reason, "Bear: The DHPP booster must be after today and at least 1 day before check-in (Sun, Jan 10, 2027).");
  assertRefusal(store.holdBooking({ expectedVersion: 1, today: TODAY, time: "09:15" }), "dogs[1].pendingBoosters.dhpp.appointmentDate");
  assert.deepEqual(store.heldBookings(), []);
});

test("a booster today or earlier does not cover the vaccine", () => {
  const store = new SiteStore();
  draftWithBooster(store, { vaccine: "dhpp", reference: "RAC-7QK2MD", appointmentDate: TODAY });
  assertRefusal(store.checkHold({ expectedVersion: 1, today: TODAY }), "dogs[1].pendingBoosters.dhpp.appointmentDate");
});

test("a wrong booster date names only the booster; other lapsed vaccines keep their own sentence", () => {
  const result = SiteStore.checkVaccinePolicy({
    checkIn: "2027-01-10", checkOut: "2027-01-13", today: TODAY,
    vaccines: { rabies: "2027-01-11", dhpp: "2027-01-12", bordetella: "2027-06-01" },
    pendingBoosters: [{ vaccine: "dhpp", reference: "RAC-7QK2MD", appointmentDate: "2027-01-10" }],
  });
  assertRefusal(result, "pendingBoosters.dhpp.appointmentDate");
  assert.equal(result.reason,
    "Rabies expires Mon, Jan 11, 2027, before check-out on Wed, Jan 13, 2027. " +
    "The DHPP booster must be after today and at least 1 day before check-in (Sun, Jan 10, 2027).");
});

test("a booster without a clinic reference is refused", () => {
  const store = new SiteStore();
  const missing = draftWithBooster(store, { vaccine: "dhpp", appointmentDate: "2027-01-09" });
  assertRefusal(missing, "dogs[1].pendingBoosters.dhpp.reference");
  assert.match(missing.reason, /reference/);
  assert.equal(store.currentDraft(), null, "The refused draft was not stored.");
  assertRefusal(draftWithBooster(store, { vaccine: "dhpp", reference: "HPL-7QK2MD", appointmentDate: "2027-01-09" }),
    "dogs[1].pendingBoosters.dhpp.reference");
  assertRefusal(draftWithBooster(store, { vaccine: "flu", reference: "RAC-7QK2MD", appointmentDate: "2027-01-09" }),
    "dogs[1].pendingBoosters[0].vaccine");
  // A hold of a draft given directly is checked the same way.
  const policy = SiteStore.checkVaccinePolicy({
    checkIn: "2027-01-10", checkOut: "2027-01-13", today: TODAY,
    vaccines: { ...GOOD_VACCINES, dhpp: "2027-01-12" },
    pendingBoosters: [{ vaccine: "dhpp", reference: "", appointmentDate: "2027-01-09" }],
  });
  assertRefusal(policy, "pendingBoosters.dhpp.reference");
});

test("a booster for a vaccine that already passes leaves a clean hold", () => {
  const store = new SiteStore();
  heldDraft(store, {
    dogs: [dog("Pip", 15, {
      vaccines: GOOD_VACCINES,
      pendingBoosters: [{ vaccine: "rabies", reference: "RAC-7QK2MD", appointmentDate: "2027-01-09" }],
    })],
  });
  const receipt = store.holdBooking({ expectedVersion: 1, today: TODAY, time: "09:15" });
  assert.equal(receipt.status, "held");
  assert.deepEqual(receipt.pendingBoosters, []);
});

test("holdBooking refuses a missing time before anything else", () => {
  const store = new SiteStore();
  heldDraft(store);
  assertRefusal(store.holdBooking({ expectedVersion: 1, today: TODAY }), "time");
  assert.deepEqual(store.heldBookings(), []);
});

// ---- Formatting -----------------------------------------------------------------

test("money and date labels", () => {
  assert.equal(SiteStore.money(14500), "$145.00");
  assert.equal(SiteStore.money(123456), "$1,234.56");
  assert.equal(SiteStore.money(5), "$0.05");
  assert.equal(SiteStore.dateLabel("2026-12-24"), "Thu, Dec 24, 2026");
  assert.equal(SiteStore.dateLabel("2027-02-15"), "Mon, Feb 15, 2027");
});

test("results are copies, so changing them does not change the store", () => {
  const store = new SiteStore();
  const created = heldDraft(store);
  created.draft.dogs[0].weightLb = 99;
  assert.equal(store.currentDraft().dogs[0].weightLb, 15);
});

// ---- Calendar and catalog -------------------------------------------------------

test("the calendar shows 30 nights from tomorrow and marks full nights", () => {
  const result = new SiteStore().calendar({ today: TODAY });
  assert.equal(result.ok, true);
  assert.equal(result.nights.length, 30);
  assert.equal(result.nights[0].date, "2026-12-21");
  assert.equal(result.nights[29].date, "2027-01-19");
  const newYearsEve = result.nights.find((night) => night.date === "2026-12-31");
  assert.deepEqual(newYearsEve.full, ["large"]);
  assert.equal(newYearsEve.peak, true);
  const christmasEve = result.nights.find((night) => night.date === "2026-12-24");
  assert.deepEqual(christmasEve.sizes.medium, { left: 1, total: 6 });
  assertRefusal(new SiteStore().calendar({ today: TODAY, days: 0 }), "days");
});

test("the catalog carries prices as cents and display strings", () => {
  const catalog = SiteStore.catalog();
  const large = catalog.sizes.find((size) => size.id === "large");
  assert.deepEqual(large.nightly, { cents: 6500, display: "$65.00" });
  assert.deepEqual(large.peakNightly, { cents: 7800, display: "$78.00" });
  assert.equal(catalog.suite.perNight.display, "$15.00");
  assert.equal(catalog.peak.periods[0].start.label, "Thu, Dec 24, 2026");
  assert.match(catalog.vaccinePolicy.text, /Rabies, DHPP and Bordetella/);
});

test("a booking can include at most 3 dogs", () => {
  const dogs = [dog("A", 10), dog("B", 10), dog("C", 10), dog("D", 10)];
  assertRefusal(new SiteStore().quoteStay({ today: TODAY, checkIn: "2027-01-05", checkOut: "2027-01-06", dogs }), "dogs");
});

test("operations refuse a null or missing input instead of throwing", () => {
  const store = new SiteStore();
  for (const name of ["availability", "quoteStay", "checkVaccinePolicy", "checkHold", "holdBooking", "calendar"]) {
    for (const input of [null, undefined]) {
      assert.equal(store[name](input).ok, false, `${name}(${input})`);
    }
  }
});

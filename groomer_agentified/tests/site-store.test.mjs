// Tests for Suds & Snips' rules. Run with `node --test` from groomer/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SiteStore } from "../js/site-store.js";

const TODAY = "2026-12-20";
const TUESDAY = "2026-12-22";

function assertRefusal(result, field) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.reason, "string");
  assert.ok(result.reason.length > 0);
  assert.equal(result.field, field);
}

function freeSlot(store, location, service, fromDate = TUESDAY) {
  for (let offset = 0; offset < 14; offset += 1) {
    const date = SiteStore.addDays(fromDate, offset);
    const result = store.openSlots({ today: TODAY, date, service, location });
    const slot = result.slots.find((entry) => entry.available);
    if (slot) {
      return slot;
    }
  }
  throw new Error("no free slot");
}

const dog = { weightLb: 40, coat: "short", dogName: "Juniper" };

// ---- Prices ---------------------------------------------------------------------

test("each size has its price, with the lodge's weight boundaries", () => {
  const price = (weightLb, service) => SiteStore.quote({ weightLb, coat: "short", service, location: "salon" }).totalCents;
  assert.deepEqual([24, 25, 60, 61].map((w) => SiteStore.sizeFor(w).size), ["small", "medium", "medium", "large"]);
  assert.deepEqual([20, 40, 80].map((w) => price(w, "bath")), [4000, 5500, 7000]);
  assert.deepEqual([20, 40, 80].map((w) => price(w, "groom")), [6000, 8000, 10000]);
  assert.deepEqual([20, 40, 80].map((w) => price(w, "nails")), [1500, 1500, 1500]);
  const quote = SiteStore.quote({ weightLb: 40, coat: "short", service: "bath", location: "salon" });
  assert.equal(quote.total, "$55.00");
  assert.equal(quote.minutes, 60);
});

test("the coat surcharge is added to baths and grooms, not nail trims", () => {
  const total = (coat, service) => SiteStore.quote({ weightLb: 40, coat, service, location: "salon" }).totalCents;
  assert.deepEqual(["short", "double", "long"].map((coat) => total(coat, "groom")), [8000, 9500, 10000]);
  assert.deepEqual(["short", "double", "long"].map((coat) => total(coat, "bath")), [5500, 7000, 7500]);
  assert.equal(total("long", "nails"), 1500);
  const quote = SiteStore.quote({ weightLb: 40, coat: "double", service: "bath", location: "salon" });
  assert.deepEqual(quote.lines.map((line) => line.amount), ["$55.00", "$15.00"]);
});

test("the $10 visit fee applies only at the lodge", () => {
  const salon = SiteStore.quote({ weightLb: 80, coat: "long", service: "bath", location: "salon" });
  const lodge = SiteStore.quote({ weightLb: 80, coat: "long", service: "bath", location: "lodge" });
  assert.equal(salon.visitFeeCents, 0);
  assert.equal(lodge.visitFeeCents, 1000);
  assert.equal(lodge.totalCents - salon.totalCents, 1000);
  assert.equal(lodge.total, "$100.00");
  assert.ok(lodge.lines.some((line) => line.label === "Lodge visit fee"));
});

test("bad quote input is refused", () => {
  assertRefusal(SiteStore.quote({ weightLb: 0, coat: "short", service: "bath", location: "salon" }), "weightLb");
  assertRefusal(SiteStore.quote({ weightLb: 30, coat: "wiry", service: "bath", location: "salon" }), "coat");
  assertRefusal(SiteStore.quote({ weightLb: 30, coat: "short", service: "spa", location: "salon" }), "service");
  assertRefusal(SiteStore.quote({ weightLb: 30, coat: "short", service: "bath", location: "home" }), "location");
});

// ---- Slots ----------------------------------------------------------------------

test("slots last as long as the service and fit the hours", () => {
  const store = new SiteStore();
  const times = (location, service) => store.openSlots({ today: TODAY, date: TUESDAY, service, location }).slots.map((s) => s.time);
  assert.deepEqual(times("lodge", "bath"), ["08:00", "09:00", "10:00"]);
  assert.deepEqual(times("lodge", "groom"), ["08:00", "09:30"]);
  assert.equal(times("lodge", "nails").length, 12);
  assert.deepEqual(times("salon", "groom"), ["09:00", "10:30", "12:00", "13:30", "15:00"]);
  assert.equal(times("salon", "bath").at(-1), "16:00");
});

test("lodge visits outside 8:00 to 11:00 are refused", () => {
  const store = new SiteStore();
  const base = { today: TODAY, ...dog, location: "lodge" };
  assertRefusal(store.checkBooking({ ...base, service: "bath", slotId: `${TUESDAY}T07:00` }), "slotId");
  assertRefusal(store.checkBooking({ ...base, service: "bath", slotId: `${TUESDAY}T11:00` }), "slotId");
  assertRefusal(store.checkBooking({ ...base, service: "bath", slotId: `${TUESDAY}T13:00` }), "slotId");
  // A 90-minute groom at 10:00 would run past 11:00.
  const late = store.checkBooking({ ...base, service: "groom", slotId: `${TUESDAY}T10:00` });
  assertRefusal(late, "slotId");
  assert.match(late.reason, /finish by 11:00 AM/);
  // The same time is fine at the salon when free.
  assert.equal(store.openSlots({ today: TODAY, date: TUESDAY, service: "bath", location: "salon" })
    .slots.some((slot) => slot.time === "13:00"), true);
});

test("closed days have no slots and cannot be booked", () => {
  const store = new SiteStore();
  for (const [date, reason] of [["2026-12-27", "Sundays"], ["2026-12-28", "Mondays"], ["2026-12-25", "Christmas"], ["2027-01-01", "New Year"]]) {
    for (const location of ["salon", "lodge"]) {
      const result = store.openSlots({ today: TODAY, date, service: "bath", location });
      assert.equal(result.open, false, `${date} ${location}`);
      assert.deepEqual(result.slots, []);
      assert.match(result.closedReason, new RegExp(reason));
    }
    assertRefusal(store.checkBooking({ today: TODAY, ...dog, service: "bath", location: "salon", slotId: `${date}T10:00` }), "slotId");
  }
  assertRefusal(store.openSlots({ today: TODAY, date: TODAY, service: "bath", location: "salon" }), "date");
  assert.equal(SiteStore.nextOpenDate(TODAY, "salon"), TUESDAY);
});

test("some slots are pre-booked, the same way on every load", () => {
  const all = (store) => [0, 1, 2, 3, 4].flatMap((offset) => store.openSlots({
    today: TODAY, date: SiteStore.addDays(TUESDAY, offset), service: "bath", location: "salon",
  }).slots);
  const first = all(new SiteStore());
  assert.deepEqual(first, all(new SiteStore()));
  const taken = first.filter((slot) => !slot.available).length;
  assert.ok(taken > 0 && taken < first.length, `${taken} of ${first.length}`);
});

// ---- Booking --------------------------------------------------------------------

test("a double-booked slot is refused, including an overlapping shorter service", () => {
  const store = new SiteStore();
  const slot = freeSlot(store, "salon", "bath");
  const input = { today: TODAY, ...dog, service: "bath", location: "salon", slotId: slot.slotId };
  const receipt = store.bookGroom(input);
  assert.equal(receipt.ok, true);
  assert.match(receipt.reference, /^SNS-[A-Z0-9]{6}$/);
  assert.equal(receipt.status, "booked");
  assert.equal(receipt.total, "$55.00");
  assertRefusal(store.bookGroom({ ...input, dogName: "Biscuit" }), "slotId");
  // A nail trim 15 minutes into the bath overlaps it.
  const [date, time] = slot.slotId.split("T");
  const inside = `${date}T${SiteStore.clock(SiteStore.minutes(time) + 15)}`;
  assertRefusal(store.checkBooking({ ...input, service: "nails", slotId: inside }), "slotId");
  // The lodge has its own groomer, so the same time there is unaffected by the salon.
  assert.equal(store.bookedGrooms().length, 1);
});

test("checkBooking changes nothing and a booking shows in the slots", () => {
  const store = new SiteStore();
  const slot = freeSlot(store, "lodge", "groom");
  const input = { today: TODAY, weightLb: 70, coat: "double", dogName: " Moose ", service: "groom", location: "lodge", slotId: slot.slotId };
  const check = store.checkBooking(input);
  assert.equal(check.ok, true);
  assert.equal(check.dogName, "Moose");
  assert.equal(check.quote.totalCents, 10000 + 1500 + 1000);
  assert.equal(check.slot.endLabel, SiteStore.timeLabel(SiteStore.clock(SiteStore.minutes(slot.time) + 90)));
  const date = slot.slotId.slice(0, 10);
  const before = store.openSlots({ today: TODAY, date, service: "groom", location: "lodge" });
  assert.equal(before.slots.find((s) => s.slotId === slot.slotId).available, true);
  store.bookGroom(input);
  const after = store.openSlots({ today: TODAY, date, service: "groom", location: "lodge" });
  assert.equal(after.slots.find((s) => s.slotId === slot.slotId).available, false);
});

test("a date before today is refused, naming today and the year to check", () => {
  const store = new SiteStore();
  const past = store.checkBooking({ today: TODAY, ...dog, service: "bath", location: "lodge", slotId: "2025-12-21T08:00" });
  assertRefusal(past, "slotId");
  assert.match(past.reason, /^2025-12-21 .* is in the past: today is 2026-12-20 .*Check the year/);
  assertRefusal(store.openSlots({ today: TODAY, date: "2026-12-19", service: "bath", location: "lodge" }), "date");
  // Today itself is not bookable, but is not "in the past" either.
  assert.doesNotMatch(store.checkBooking({ today: TODAY, ...dog, service: "bath", location: "lodge", slotId: `${TODAY}T08:00` }).reason, /past/);
});

test("a missing dog name is refused before anything else", () => {
  const store = new SiteStore();
  assertRefusal(store.checkBooking({ today: TODAY, ...dog, dogName: "  ", service: "bath", location: "salon", slotId: `${TUESDAY}T09:00` }), "dogName");
});

test("operations refuse a null or missing input instead of throwing", () => {
  const store = new SiteStore();
  for (const name of ["quote", "openSlots", "checkBooking", "bookGroom"]) {
    for (const input of [null, undefined]) {
      assert.equal(store[name](input).ok, false, `${name}(${input})`);
    }
  }
});

test("a list of free times gives the earliest six at most, and says when there are more", () => {
  const store = new SiteStore();
  const week = store.publicSlots({ today: TODAY, service: "bath", location: "salon", date: TUESDAY, days: 7 });
  assert.equal(week.ok, true, week.reason);
  const shown = week.times.days.flatMap((day) => day.available.map((slot) => `${day.date}T${slot.time}`));
  assert.equal(shown.length, SiteStore.SLOT_LIST_MAX);
  assert.equal(SiteStore.SLOT_LIST_MAX, 6);
  assert.ok(week.times.availableCount > 6);
  assert.equal(week.times.more, true);
  // The earliest free times, in order, as the day-by-day slots give them.
  const free = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const date = SiteStore.addDays(TUESDAY, offset);
    const day = store.openSlots({ today: TODAY, date, service: "bath", location: "salon" });
    for (const slot of day.ok ? day.slots : []) {
      if (slot.available) {
        free.push(`${date}T${slot.time}`);
      }
    }
  }
  assert.deepEqual(shown, free.slice(0, 6));
});

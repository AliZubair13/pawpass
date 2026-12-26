// Tests for Riverside Animal Clinic's rules. Run with `node --test` from clinic/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SiteStore } from "../js/site-store.js";

const TODAY = "2026-12-20";

function assertRefusal(result, field) {
  assert.equal(result.ok, false);
  assert.equal(typeof result.reason, "string");
  assert.ok(result.reason.length > 0);
  assert.equal(result.field, field);
}

function dayOf(result, date) {
  return result.days.find((day) => day.date === date);
}

function firstFreeSlot(store, fromDate) {
  const result = store.openSlots({ today: TODAY, fromDate: fromDate, days: 7 });
  for (const day of result.days) {
    const slot = day.slots.find((entry) => entry.available);
    if (slot) {
      return slot;
    }
  }
  throw new Error("no free slot");
}

// ---- Hours and slots ------------------------------------------------------------

test("closed days produce no slots: Sundays, Christmas Day and New Year's Day", () => {
  const result = new SiteStore().openSlots({ today: TODAY, days: 14 });
  assert.equal(result.ok, true);
  assert.equal(result.from.date, "2026-12-21");
  assert.equal(result.days.length, 14);
  for (const date of ["2026-12-25", "2026-12-27", "2027-01-01", "2027-01-03"]) {
    const day = dayOf(result, date);
    assert.equal(day.open, false, date);
    assert.deepEqual(day.slots, [], date);
    assert.equal(typeof day.closedReason, "string");
  }
  assert.equal(dayOf(result, "2026-12-25").closedReason, "Closed for Christmas Day");
});

test("weekday slots run 9:00 to 16:00 and Saturday slots 9:00 to 11:30", () => {
  const result = new SiteStore().openSlots({ today: TODAY, days: 7 });
  const monday = dayOf(result, "2026-12-21");
  assert.equal(monday.slots.length, 15);
  assert.equal(monday.slots[0].time, "09:00");
  assert.equal(monday.slots.at(-1).time, "16:00");
  assert.equal(monday.slots.at(-1).timeLabel, "4:00 PM");
  const saturday = dayOf(result, "2026-12-26");
  assert.equal(saturday.slots.length, 6);
  assert.equal(saturday.slots.at(-1).time, "11:30");
});

test("a slot at or after the last start time is refused", () => {
  const store = new SiteStore();
  const base = { today: TODAY, petId: "LUNA-1107", ownerLastName: "Chen", vaccines: ["dhpp"] };
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-21T16:30" }), "slotId");
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-26T12:00" }), "slotId");
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-21T09:15" }), "slotId");
});

test("today, Sundays and holidays cannot be booked", () => {
  const store = new SiteStore();
  const base = { today: TODAY, petId: "LUNA-1107", ownerLastName: "Chen", vaccines: ["dhpp"] };
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-20T10:00" }), "slotId");
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-27T10:00" }), "slotId");
  assertRefusal(store.checkBooking({ ...base, slotId: "2026-12-25T10:00" }), "slotId");
  assertRefusal(store.openSlots({ today: TODAY, fromDate: TODAY }), "fromDate");
});

test("about a third of slots are pre-booked, the same way on every load", () => {
  const first = new SiteStore().openSlots({ today: TODAY, days: 30 });
  const second = new SiteStore().openSlots({ today: TODAY, days: 30 });
  const slots = first.days.flatMap((day) => day.slots);
  const taken = slots.filter((slot) => !slot.available).length;
  assert.ok(taken / slots.length > 0.2 && taken / slots.length < 0.45, `${taken} of ${slots.length}`);
  assert.deepEqual(first, second);
});

// ---- Records and privacy --------------------------------------------------------

test("a wrong last name is refused with the same reason as a wrong pet ID", () => {
  const store = new SiteStore();
  const wrongName = store.lookupRecord({ petId: "MAX-4821", ownerLastName: "Smith" });
  const wrongId = store.lookupRecord({ petId: "MAX-9999", ownerLastName: "Rivera" });
  assertRefusal(wrongName, "petId");
  assert.deepEqual(wrongName, wrongId);
  const statusWrongName = store.vaccineStatus({
    today: TODAY, petId: "MAX-4821", ownerLastName: "Smith", vaccines: ["rabies"], validThrough: "2027-01-10",
  });
  assert.deepEqual(statusWrongName, wrongId);
});

test("lookupRecord matches ignoring case and spaces", () => {
  const result = new SiteStore().lookupRecord({ petId: " max-4821 ", ownerLastName: "RIVERA" });
  assert.equal(result.ok, true);
  assert.equal(result.pet.name, "Max");
  assert.equal(result.pet.weightLb, 72);
  assert.equal(result.pet.vaccines.find((v) => v.name === "bordetella").expires.label, "Mon, Nov 30, 2026");
});

test("vaccineStatus returns only name, valid and expires for each vaccine asked", () => {
  const result = new SiteStore().vaccineStatus({
    today: TODAY, petId: "LUNA-1107", ownerLastName: "Chen", vaccines: ["bordetella", "rabies"], validThrough: "2027-01-10",
  });
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result).sort(), ["ok", "vaccines", "validThrough"]);
  assert.equal(result.vaccines.length, 2);
  for (const entry of result.vaccines) {
    assert.deepEqual(Object.keys(entry).sort(), ["expires", "name", "valid"]);
    assert.deepEqual(Object.keys(entry.expires).sort(), ["date", "label"]);
  }
  const text = JSON.stringify(result);
  for (const secret of ["Luna", "Chen", "schnauzer", "18", "given", "dhpp"]) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});

test("MAX's bordetella is not valid", () => {
  const result = new SiteStore().vaccineStatus({
    today: TODAY, petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["rabies", "dhpp", "bordetella"], validThrough: "2027-01-05",
  });
  assert.deepEqual(result.vaccines.map((v) => [v.name, v.valid]), [["rabies", true], ["dhpp", true], ["bordetella", false]]);
  assert.equal(result.vaccines[2].expires.date, "2026-11-30");
});

test("COOPER's bordetella is valid through 2027-01-19 and 01-20, not 2027-01-21", () => {
  const store = new SiteStore();
  const check = (validThrough) => store.vaccineStatus({
    today: TODAY, petId: "COOPER-3390", ownerLastName: "Patel", vaccines: ["bordetella"], validThrough,
  }).vaccines[0].valid;
  assert.equal(check("2027-01-19"), true);
  assert.equal(check("2027-01-20"), true);
  assert.equal(check("2027-01-21"), false);
});

test("bad vaccine lists and dates are refused", () => {
  const store = new SiteStore();
  const base = { today: TODAY, petId: "MAX-4821", ownerLastName: "Rivera", validThrough: "2027-01-05" };
  assertRefusal(store.vaccineStatus({ ...base, vaccines: [] }), "vaccines");
  assertRefusal(store.vaccineStatus({ ...base, vaccines: ["flu"] }), "vaccines");
  assertRefusal(store.vaccineStatus({ ...base, vaccines: ["rabies", "RABIES"] }), "vaccines");
  assertRefusal(store.vaccineStatus({ ...base, vaccines: ["rabies"], validThrough: "2027-02-30" }), "validThrough");
  assertRefusal(store.vaccineStatus({ ...base, petId: "", vaccines: ["rabies"] }), "petId");
  assertRefusal(store.vaccineStatus({ ...base, vaccines: ["rabies"], today: undefined }), "today");
});

test("a valid-through date before today is refused, with the year to check", () => {
  const store = new SiteStore();
  const base = { petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["bordetella"], today: TODAY };
  const wrongYear = store.vaccineStatus({ ...base, validThrough: "2025-02-16" });
  assertRefusal(wrongYear, "validThrough");
  assert.match(wrongYear.reason, /2025-02-16.*before today, 2026-12-20/);
  assert.match(wrongYear.reason, /year/);
  assertRefusal(SiteStore.checkStatusRequest({ vaccines: ["bordetella"], validThrough: "2025-02-16", today: TODAY }), "validThrough");
  assertRefusal(store.shareVaccineStatus({ ...base, validThrough: "2026-12-19" }), "validThrough");
  assert.equal(store.sharedChecks.length, 0);
  // Today itself is still a valid date to check through.
  assert.equal(store.vaccineStatus({ ...base, validThrough: TODAY }).ok, true);
  assert.equal(SiteStore.checkStatusRequest({ vaccines: ["bordetella"], validThrough: "2027-02-16", today: TODAY }).ok, true);
});

test("a booster slot in the past is refused, with the year to check", () => {
  const store = new SiteStore();
  const past = store.checkBoosterRequest({ today: TODAY, slotId: "2025-12-29T09:00", vaccines: ["bordetella"] });
  assertRefusal(past, "slotId");
  assert.match(past.reason, /in the past: today is 2026-12-20/);
  assertRefusal(store.checkBooking({ today: TODAY, slotId: "2026-12-19T09:00", petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["bordetella"] }), "slotId");
});

// ---- Booking --------------------------------------------------------------------

test("checkBooking prices the vaccines and changes nothing", () => {
  const store = new SiteStore();
  const slot = firstFreeSlot(store, "2026-12-21");
  const check = store.checkBooking({
    today: TODAY, slotId: slot.slotId, petId: "COOPER-3390", ownerLastName: "Patel", vaccines: ["bordetella", "rabies"],
  });
  assert.equal(check.ok, true);
  assert.deepEqual(check.vaccines.map((v) => v.name), ["rabies", "bordetella"]);
  assert.equal(check.totalCents, 6500);
  assert.equal(check.total, "$65.00");
  assert.equal(check.slot.durationMinutes, 30);
  assert.equal(store.isTaken(slot.slotId), false);
});

test("booking a taken slot is refused", () => {
  const store = new SiteStore();
  const slot = firstFreeSlot(store, "2026-12-21");
  const input = { today: TODAY, slotId: slot.slotId, petId: "LUNA-1107", ownerLastName: "Chen", vaccines: ["dhpp"] };
  const receipt = store.bookAppointment(input);
  assert.equal(receipt.ok, true);
  assert.match(receipt.reference, /^RAC-[A-Z0-9]{6}$/);
  assert.equal(receipt.status, "booked");
  const again = store.bookAppointment({ ...input, petId: "COOPER-3390", ownerLastName: "Patel" });
  assertRefusal(again, "slotId");
  assert.equal(store.bookedAppointments().length, 1);
  const preBooked = store.openSlots({ today: TODAY, days: 7 }).days.flatMap((day) => day.slots)
    .find((entry) => !entry.available && SiteStore.isPreBooked(entry.slotId));
  assertRefusal(store.checkBooking({ ...input, slotId: preBooked.slotId }), "slotId");
});

test("after a booster, MAX's bordetella is valid for a year from the appointment", () => {
  const store = new SiteStore();
  const slot = firstFreeSlot(store, "2026-12-28");
  const before = store.vaccineStatus({
    today: TODAY, petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["bordetella"], validThrough: "2027-03-01",
  });
  assert.equal(before.vaccines[0].valid, false);
  const receipt = store.bookAppointment({
    today: TODAY, slotId: slot.slotId, petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["bordetella"],
  });
  assert.equal(receipt.ok, true);
  const renewed = SiteStore.addYears(slot.date, 1);
  assert.equal(receipt.vaccines[0].renewedThrough.date, renewed);
  const after = store.vaccineStatus({
    today: TODAY, petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["bordetella"], validThrough: "2027-03-01",
  });
  assert.equal(after.vaccines[0].valid, true);
  assert.equal(after.vaccines[0].expires.date, renewed);
  assert.equal(store.isTaken(slot.slotId), true);
});

test("a booster never shortens a vaccine that runs longer", () => {
  const store = new SiteStore();
  const slot = firstFreeSlot(store, "2026-12-21");
  const receipt = store.bookAppointment({
    today: TODAY, slotId: slot.slotId, petId: "MAX-4821", ownerLastName: "Rivera", vaccines: ["rabies"],
  });
  assert.equal(receipt.vaccines[0].renewedThrough.date, "2028-05-10");
});

test("a wrong last name cannot book", () => {
  const store = new SiteStore();
  const slot = firstFreeSlot(store, "2026-12-21");
  const result = store.bookAppointment({
    today: TODAY, slotId: slot.slotId, petId: "MAX-4821", ownerLastName: "Smith", vaccines: ["rabies"],
  });
  assertRefusal(result, "petId");
  assert.equal(result.reason, SiteStore.NOT_FOUND);
  assert.equal(store.isTaken(slot.slotId), false);
});

test("money, dates and years", () => {
  assert.equal(SiteStore.money(3000), "$30.00");
  assert.equal(SiteStore.dateLabel("2026-12-21"), "Mon, Dec 21, 2026");
  assert.equal(SiteStore.addYears("2028-02-29", 1), "2029-02-28");
  assert.equal(SiteStore.addYears("2027-01-04", 1), "2028-01-04");
});

test("operations refuse a null or missing input instead of throwing", () => {
  const store = new SiteStore();
  for (const name of ["openSlots", "lookupRecord", "vaccineStatus", "checkBooking", "bookAppointment"]) {
    for (const input of [null, undefined]) {
      assert.equal(store[name](input).ok, false, `${name}(${input})`);
    }
  }
});

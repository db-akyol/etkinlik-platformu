import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  dayEventDays,
  dayEventTimes,
  eventDayKeys,
  isOnDay,
  isStillUpcoming,
  listingDayKey,
} from "./day-events";

// The university's "40. Ulusal Dilbilim Kurultayı", announced as "29-30 Nisan
// 2027" with no hour (2026-12-30).
const KURULTAY = dayEventTimes("2027-04-29", "2027-04-30");
const CONCERT = { start_at: "2027-04-29T17:00:00.000Z", end_at: null };

describe("dayEventTimes", () => {
  test("runs from the first day's midnight to the last day's 23:59, Istanbul time", () => {
    assert.deepEqual(KURULTAY, {
      start_at: "2027-04-28T21:00:00.000Z",
      end_at: "2027-04-30T20:59:00.000Z",
    });
  });

  test("is one day long when only one day is given", () => {
    assert.deepEqual(dayEventTimes("2027-04-29"), {
      start_at: "2027-04-28T21:00:00.000Z",
      end_at: "2027-04-29T20:59:00.000Z",
    });
  });

  test("does not end before it starts", () => {
    assert.deepEqual(dayEventTimes("2027-04-29", "2027-04-27"), dayEventTimes("2027-04-29"));
  });
});

describe("dayEventDays", () => {
  test("gives the days of an event stored that way", () => {
    assert.deepEqual(dayEventDays(KURULTAY), { from: "2027-04-29", to: "2027-04-30" });
    assert.deepEqual(dayEventDays(dayEventTimes("2027-04-29")), { from: "2027-04-29", to: "2027-04-29" });
  });

  test("reads the stored times however the database writes them", () => {
    assert.deepEqual(dayEventDays({ start_at: "2027-04-28T21:00:00+00:00", end_at: "2027-04-30T20:59:00+00:00" }), {
      from: "2027-04-29",
      to: "2027-04-30",
    });
  });

  test("is null for an event with an hour", () => {
    assert.equal(dayEventDays(CONCERT), null);
    // An evening with an end time.
    assert.equal(dayEventDays({ start_at: "2027-04-29T17:00:00.000Z", end_at: "2027-04-29T19:00:00.000Z" }), null);
    // Starts at midnight, but ends at an hour of its own: a night event.
    assert.equal(dayEventDays({ start_at: "2027-04-28T21:00:00.000Z", end_at: "2027-04-28T23:00:00.000Z" }), null);
    assert.equal(dayEventDays({ start_at: "2027-04-28T21:00:00.000Z", end_at: null }), null);
    // Ends at 23:59, but starts at an hour of its own.
    assert.equal(dayEventDays({ start_at: "2027-04-29T17:00:00.000Z", end_at: "2027-04-29T20:59:00.000Z" }), null);
  });
});

describe("isOnDay", () => {
  test("an event with an hour is on the day it starts", () => {
    assert.equal(isOnDay(CONCERT, "2027-04-29"), true);
    assert.equal(isOnDay(CONCERT, "2027-04-30"), false);
  });

  test("an event without one is on each of its days", () => {
    assert.equal(isOnDay(KURULTAY, "2027-04-28"), false);
    assert.equal(isOnDay(KURULTAY, "2027-04-29"), true);
    assert.equal(isOnDay(KURULTAY, "2027-04-30"), true);
    assert.equal(isOnDay(KURULTAY, "2027-05-01"), false);
  });

  test("a late start belongs to its Istanbul day, not the UTC one", () => {
    // 01:30 on the 30th in Istanbul is still the 29th in UTC.
    assert.equal(isOnDay({ start_at: "2027-04-29T22:30:00.000Z", end_at: null }, "2027-04-30"), true);
  });
});

describe("eventDayKeys", () => {
  test("lists every day of an event", () => {
    assert.deepEqual(eventDayKeys(CONCERT), ["2027-04-29"]);
    assert.deepEqual(eventDayKeys(KURULTAY), ["2027-04-29", "2027-04-30"]);
    assert.deepEqual(eventDayKeys(dayEventTimes("2027-04-30", "2027-05-02")), [
      "2027-04-30",
      "2027-05-01",
      "2027-05-02",
    ]);
  });
});

describe("listingDayKey", () => {
  test("is the day an event starts", () => {
    assert.equal(listingDayKey(CONCERT, "2027-04-20"), "2027-04-29");
    assert.equal(listingDayKey(KURULTAY, "2027-04-20"), "2027-04-29");
    assert.equal(listingDayKey(KURULTAY, "2027-04-29"), "2027-04-29");
  });

  test("is today for an event without an hour that has already begun", () => {
    assert.equal(listingDayKey(KURULTAY, "2027-04-30"), "2027-04-30");
  });
});

describe("isStillUpcoming", () => {
  // Midnight Istanbul, as getUpcomingFloor gives it.
  const floorOf = (day: string) => new Date(`${day}T00:00+03:00`).toISOString();

  test("an event with an hour is upcoming until its day is over", () => {
    assert.equal(isStillUpcoming(CONCERT, floorOf("2027-04-29")), true);
    assert.equal(isStillUpcoming(CONCERT, floorOf("2027-04-30")), false);
  });

  test("an event without one is upcoming through its last day", () => {
    assert.equal(isStillUpcoming(KURULTAY, floorOf("2027-04-29")), true);
    assert.equal(isStillUpcoming(KURULTAY, floorOf("2027-04-30")), true);
    assert.equal(isStillUpcoming(KURULTAY, floorOf("2027-05-01")), false);
  });

  test("an end time alone does not keep an event that started yesterday", () => {
    // A night that ran past midnight: started yesterday, ended today at 01:00.
    const lateNight = { start_at: "2027-04-29T19:00:00.000Z", end_at: "2027-04-29T22:00:00.000Z" };
    assert.equal(isStillUpcoming(lateNight, floorOf("2027-04-30")), false);
  });
});

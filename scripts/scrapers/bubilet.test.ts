// itemToEvents parses ISO strings with an explicit offset (not a bare
// wall-clock string), so unlike biletinial/diyarbakir-belediye's tests this
// one doesn't need the runtime timezone pinned away from Turkey — there's no
// "assume Turkey local time" step for a regression to hide behind. Pinned
// anyway for consistency with the rest of the scraper test suite.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { itemToEvents, refusalOf, sessionDates, type BubiletRawEvent, type BubiletRefusal } from "./bubilet";

const SAMPLE: BubiletRawEvent = {
  id: 19691,
  title: "Dedublüman Konseri",
  url: "https://www.bubilet.com.tr/diyarbakir/etkinlik/dedubluman--konseri-",
  category_name: "Konser",
  date_iso: "2026-09-18T18:00:00+00:00",
  venue: "Diyarbakır Sezai Karakoç Kültür ve Kongre Merkezi",
  performers: ["Dedublüman"],
  price: 1750.0,
  discounted_price: 1750.0,
  is_free: false,
  currency: "TRY",
  image_url: "https://www.bubilet.com.tr/files/Etkinlik/dedubluman.jpg",
};

describe("itemToEvents", () => {
  test("maps a normal paid event", () => {
    const [event] = itemToEvents(SAMPLE);
    assert.ok(event);
    assert.equal(event.title, "Dedublüman Konseri");
    assert.equal(event.venue_name, "Diyarbakır Sezai Karakoç Kültür ve Kongre Merkezi");
    assert.equal(event.category_name, "Konser");
    assert.equal(event.price, "1.750 TL");
    assert.equal(event.source_url, SAMPLE.url);
    assert.equal(event.image_url, SAMPLE.image_url);
    assert.equal(event.end_at, null);
  });

  test("parses the already-offset date_iso as a correct UTC instant", () => {
    // 18:00+00:00 IS already UTC — no Turkey-local assumption applies here,
    // unlike biletinial's offset-less times. This must come out unchanged.
    const [event] = itemToEvents(SAMPLE);
    assert.equal(event?.start_at, "2026-09-18T18:00:00.000Z");
  });

  test("gives an event for each date the source lists, alike but for the start", () => {
    // Stored one date per event, a show moved to another day left its old
    // row behind with nothing to tell it was gone: see lib/withdrawn.ts.
    const events = itemToEvents({
      ...SAMPLE,
      dates: ["2026-09-18T18:00:00+00:00", "2026-09-19T15:00:00+00:00"],
      venue_city_ids: [21],
    });

    assert.deepEqual(
      events.map((event) => event.start_at),
      ["2026-09-18T18:00:00.000Z", "2026-09-19T15:00:00.000Z"],
    );
    const [first, second] = events;
    assert.deepEqual({ ...second, start_at: first.start_at }, first);
  });

  test("prefers the discounted price over the full price", () => {
    const [event] = itemToEvents({ ...SAMPLE, price: 1000, discounted_price: 750 });
    assert.equal(event?.price, "750 TL");
  });

  test("falls back to the full price when there is no discount", () => {
    const [event] = itemToEvents({ ...SAMPLE, price: 900, discounted_price: null });
    assert.equal(event?.price, "900 TL");
  });

  test("takes the amount the source puts where it has no price for no price", () => {
    // Seen 2026-12-30: "Bayhan Konseri", three months ahead, came with 99999
    // for both amounts, next to 57 events between 300 and 5000.
    const [event] = itemToEvents({ ...SAMPLE, price: 99999, discounted_price: 99999 });
    assert.equal(event?.price, null);
  });

  test("still gives a dear ticket its price", () => {
    const [event] = itemToEvents({ ...SAMPLE, price: 25000, discounted_price: 25000 });
    assert.equal(event?.price, "25.000 TL");
  });

  test("stores a free event's price as 'Ücretsiz', not '0 TL' or null", () => {
    const [event] = itemToEvents({ ...SAMPLE, is_free: true });
    assert.equal(event?.price, "Ücretsiz");
  });

  test("composes a description from performers", () => {
    const [event] = itemToEvents({ ...SAMPLE, performers: ["Dedublüman", "Misafir Sanatçı"] });
    assert.equal(event?.description, "Sanatçılar: Dedublüman, Misafir Sanatçı");
  });

  test("has no description when there are no performers", () => {
    const [event] = itemToEvents({ ...SAMPLE, performers: [] });
    assert.equal(event?.description, null);
  });

  test("stores venue_id as resolvable null when bubilet gives no venue", () => {
    const [event] = itemToEvents({ ...SAMPLE, venue: null });
    assert.equal(event?.venue_name, null);
  });

  test("skips an item with no title", () => {
    assert.deepEqual(itemToEvents({ ...SAMPLE, title: null }), []);
  });

  test("skips an item with no date", () => {
    assert.deepEqual(itemToEvents({ ...SAMPLE, date_iso: null }), []);
  });

  test("skips an item with an unparseable date", () => {
    assert.deepEqual(itemToEvents({ ...SAMPLE, date_iso: "not-a-date" }), []);
  });

  test("collapses whitespace in the title, same as every other parser", () => {
    const [event] = itemToEvents({ ...SAMPLE, title: "  Dedublüman   Konseri  " });
    assert.equal(event?.title, "Dedublüman Konseri");
  });
});

describe("sessionDates", () => {
  const JANUARY = "2027-01-10T17:30:00+00:00";
  const FEBRUARY = "2027-02-19T17:30:00+00:00";

  test("gives every date the source lists for the event, in its order", () => {
    assert.deepEqual(sessionDates({ ...SAMPLE, date_iso: JANUARY, dates: [JANUARY, FEBRUARY], venue_city_ids: [21] }), [
      "2027-01-10T17:30:00.000Z",
      "2027-02-19T17:30:00.000Z",
    ]);
  });

  test("gives the one date an older fetch script wrote", () => {
    assert.deepEqual(sessionDates(SAMPLE), ["2026-09-18T18:00:00.000Z"]);
  });

  test("gives nothing for an item without a date", () => {
    assert.deepEqual(sessionDates({ ...SAMPLE, date_iso: null }), []);
    assert.deepEqual(sessionDates({ ...SAMPLE, date_iso: null, dates: [] }), []);
  });

  test("leaves out a date it cannot read and a date given twice", () => {
    assert.deepEqual(
      sessionDates({
        ...SAMPLE,
        date_iso: JANUARY,
        // The same instant, written with another offset.
        dates: [JANUARY, "soon", "2027-01-10T20:30:00+03:00", FEBRUARY],
        venue_city_ids: [21],
      }),
      ["2027-01-10T17:30:00.000Z", "2027-02-19T17:30:00.000Z"],
    );
  });

  test("keeps to the first date when one of the venues is in another city", () => {
    // Then the later dates may be that other city's, and nothing here says
    // which date belongs to which venue.
    assert.deepEqual(
      sessionDates({ ...SAMPLE, date_iso: JANUARY, dates: [JANUARY, FEBRUARY], venue_city_ids: [21, 34] }),
      ["2027-01-10T17:30:00.000Z"],
    );
  });

  test("reads every date when no venue says which city it is in", () => {
    assert.deepEqual(
      sessionDates({ ...SAMPLE, date_iso: JANUARY, dates: [JANUARY, FEBRUARY], venue_city_ids: [null] }),
      ["2027-01-10T17:30:00.000Z", "2027-02-19T17:30:00.000Z"],
    );
    assert.deepEqual(sessionDates({ ...SAMPLE, date_iso: JANUARY, dates: [JANUARY, FEBRUARY] }), [
      "2027-01-10T17:30:00.000Z",
      "2027-02-19T17:30:00.000Z",
    ]);
  });
});

describe("refusalOf", () => {
  const refused = (category: string, tag: number, status = 403): BubiletRefusal => ({ tag, category, status });

  test("has nothing to say when every category came through", () => {
    assert.equal(refusalOf({ events: [SAMPLE], refused: [] }), null);
  });

  test("has nothing to say when the source answered and listed no events", () => {
    // Read and found empty is for the runner to doubt (a changed response),
    // not a refusal.
    assert.equal(refusalOf({ events: [], refused: [] }), null);
  });

  test("says nothing was read when every category was refused", () => {
    assert.deepEqual(refusalOf({ events: [], refused: [refused("Konser", 2), refused("Tiyatro", 1)] }), {
      nothingRead: true,
      detail: "Konser: HTTP 403, Tiyatro: HTTP 403",
    });
  });

  test("says nothing was read when the categories that did answer were empty", () => {
    // Atölye and Spor often list nothing: their empty answers are not a
    // listing that was read.
    assert.equal(refusalOf({ events: [], refused: [refused("Konser", 2)] })?.nothingRead, true);
  });

  test("says what was refused when the rest came through", () => {
    assert.deepEqual(refusalOf({ events: [SAMPLE], refused: [refused("Tiyatro", 1, 429)] }), {
      nothingRead: false,
      detail: "Tiyatro: HTTP 429",
    });
  });
});

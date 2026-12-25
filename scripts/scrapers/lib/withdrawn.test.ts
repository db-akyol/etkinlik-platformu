/**
 * Tests for the check that finds stored events their source has stopped
 * listing.
 *
 * The situation behind it, found on the live site on 25 December 2026: a
 * theatre moved "Pinokyo" from 3 to 17 January and replaced "Palyaço Bar"
 * on 2 January with another play. The scraper stored the new sessions and
 * kept the old ones, so the site listed both, and eight of the 59 upcoming
 * events from that source were ones nobody could attend.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  findWithdrawn,
  HOURS_MISSING_BEFORE_REMOVAL,
  planRemoval,
  type SeenThisRun,
  type StoredEvent,
} from "./withdrawn";

const NOW = new Date("2026-12-25T19:00:00.000Z");
// Biletinial's listing has an entry for every session; Biletix's scraper
// stores one date for each event. Bubilet's stores every date of the events
// it is shown, but a category that fails to load is skipped without a word,
// so its listing may be cut short.
const BILETINIAL = { name: "biletinial.com", hosts: ["biletinial.com"], everySession: true, wholeListing: true };
const BILETIX = { name: "biletix.com", hosts: ["biletix.com"], everySession: false, wholeListing: true };
const BUBILET = { name: "bubilet.com.tr", hosts: ["bubilet.com.tr"], everySession: true, wholeListing: false };

let nextId = 0;
const stored = (title: string, start_at: string, source_url: string | null): StoredEvent => ({
  id: `event-${++nextId}`,
  title,
  start_at,
  source_url,
});

/** `count` upcoming events of one source, a day apart. */
const many = (count: number, url: string) =>
  Array.from({ length: count }, (_, i) =>
    stored(`Etkinlik ${i + 1}`, new Date(NOW.getTime() + (i + 1) * 86_400_000).toISOString(), `${url}/${i + 1}`),
  );

/**
 * A run in which these events were written, so their pages were listed.
 * `alsoListed` are pages a source listed for some other session.
 */
const wrote = (events: StoredEvent[], alsoListed: string[] = []): SeenThisRun => ({
  eventIds: new Set(events.map((event) => event.id)),
  sourceUrls: new Set([...events.flatMap((event) => (event.source_url ? [event.source_url] : [])), ...alsoListed]),
});

describe("findWithdrawn", () => {
  test("reports an upcoming event that no source wrote this run", () => {
    const listed = many(9, "https://biletinial.com/tr-tr/tiyatro");
    // Moved to 17 January: the page is still listed, for the new day.
    const moved = stored("Pinokyo", "2027-01-03T10:00:00.000Z", "https://biletinial.com/tr-tr/tiyatro/pinokyo");

    const report = findWithdrawn([...listed, moved], wrote(listed, [moved.source_url!]), [BILETINIAL], NOW);

    assert.deepEqual(report.withdrawn, [{ source: "biletinial.com", event: moved }]);
    assert.deepEqual(report.doubted, []);
  });

  test("says nothing while every stored event is still listed", () => {
    const listed = many(9, "https://biletinial.com/tr-tr/tiyatro");
    assert.deepEqual(findWithdrawn(listed, wrote(listed), [BILETINIAL], NOW), { withdrawn: [], doubted: [] });
  });

  test("counts an event as listed when another source wrote it", () => {
    // Two sources selling the same show share one row, which keeps the link
    // of whichever stored it first. The other one listing it is enough.
    const listed = many(9, "https://biletinial.com/tr-tr/tiyatro");
    const shared = stored("Azize Show", "2027-01-09T17:30:00.000Z", "https://biletinial.com/tr-tr/tiyatro/azize-show");

    const report = findWithdrawn([...listed, shared], wrote([...listed, shared]), [BILETINIAL, BILETIX], NOW);

    assert.deepEqual(report.withdrawn, []);
  });

  test("leaves alone the events of a source that was not read in full", () => {
    // Unreachable, crashed, or short of events: its silence proves nothing.
    const fromBiletix = many(5, "https://www.biletix.com/etkinlik");

    const report = findWithdrawn(fromBiletix, wrote([]), [BILETINIAL], NOW);

    assert.deepEqual(report, { withdrawn: [], doubted: [] });
  });

  test("ignores an event that has already begun", () => {
    // Sources drop a session from their listing once it starts.
    const listed = many(9, "https://biletinial.com/tr-tr/tiyatro");
    const begun = stored("Matine", "2026-12-25T12:00:00.000Z", "https://biletinial.com/tr-tr/tiyatro/matine");

    assert.deepEqual(findWithdrawn([...listed, begun], wrote(listed), [BILETINIAL], NOW).withdrawn, []);
  });

  test("knows a source by its host and that host's subdomains, and by nothing else", () => {
    const listed = many(9, "https://www.biletix.com/etkinlik");
    const gone = stored("Kirli Sepeti", "2027-03-19T17:00:00.000Z", "https://www.biletix.com/etkinlik/X1/TURKIYE/tr");
    const lookalike = stored("Sahte", "2027-03-19T17:00:00.000Z", "https://notbiletix.com/etkinlik/X2");
    const unlinked = stored("Bağlantısız", "2027-03-19T17:00:00.000Z", null);
    const garbled = stored("Bozuk", "2027-03-19T17:00:00.000Z", "biletix.com/etkinlik/X3");

    const report = findWithdrawn([...listed, gone, lookalike, unlinked, garbled], wrote(listed), [BILETIX], NOW);

    assert.deepEqual(report.withdrawn, [{ source: "biletix.com", event: gone }]);
  });

  test("where one date is read per event, a missing session proves nothing while its event is listed", () => {
    // The source may now be showing an earlier date of the same event, and
    // the stored one may still be on sale behind it.
    const listed = many(9, "https://www.biletix.com/etkinlik");
    const later = stored("Jurnal", "2027-02-19T17:30:00.000Z", "https://www.biletix.com/etkinlik/J1/TURKIYE/tr");

    const report = findWithdrawn([...listed, later], wrote(listed, [later.source_url!]), [BILETIX], NOW);

    assert.deepEqual(report, { withdrawn: [], doubted: [] });
  });

  test("where one date is read per event, an event gone from the listing altogether is reported", () => {
    // Found on the live site: a stand-up show Biletix had cancelled.
    const listed = many(9, "https://www.biletix.com/etkinlik");
    const cancelled = stored(
      "Entel Maganda",
      "2027-01-23T17:30:00.000Z",
      "https://www.biletix.com/etkinlik/6YD09/TURKIYE/tr",
    );

    const report = findWithdrawn([...listed, cancelled], wrote(listed), [BILETIX], NOW);

    assert.deepEqual(report.withdrawn, [{ source: "biletix.com", event: cancelled }]);
  });

  test("where the listing may be cut short, a session gone from an event that was listed is reported", () => {
    // Found on the live site: bubilet moved "Jurnal" from 19 February to 10
    // January. Its page was listed, for the new day only.
    const listed = many(9, "https://www.bubilet.com.tr/diyarbakir/etkinlik");
    const moved = stored("Jurnal", "2027-02-19T17:30:00.000Z", "https://www.bubilet.com.tr/diyarbakir/etkinlik/jurnal");

    const report = findWithdrawn([...listed, moved], wrote(listed, [moved.source_url!]), [BUBILET], NOW);

    assert.deepEqual(report.withdrawn, [{ source: "bubilet.com.tr", event: moved }]);
  });

  test("where the listing may be cut short, an event that was not listed at all is left alone", () => {
    // Its category may be the one that failed to load.
    const listed = many(9, "https://www.bubilet.com.tr/diyarbakir/etkinlik");
    const unseen = stored("Xece Konseri", "2027-02-19T17:30:00.000Z", "https://www.bubilet.com.tr/diyarbakir/etkinlik/xece");

    const report = findWithdrawn([...listed, unseen], wrote(listed), [BUBILET], NOW);

    assert.deepEqual(report, { withdrawn: [], doubted: [] });
  });

  test("lists what it found in the order the events take place", () => {
    const listed = many(20, "https://biletinial.com/tr-tr/tiyatro");
    const later = stored("Küçük Prens", "2027-02-21T11:00:00.000Z", "https://biletinial.com/tr-tr/tiyatro/kucuk-prens");
    const sooner = stored("Palyaço Bar", "2027-01-02T12:00:00.000Z", "https://biletinial.com/tr-tr/tiyatro/palyaco-bar");

    const report = findWithdrawn([later, ...listed, sooner], wrote(listed), [BILETINIAL], NOW);

    assert.deepEqual(
      report.withdrawn.map(({ event }) => event.title),
      ["Palyaço Bar", "Küçük Prens"],
    );
  });

  test("doubts the listing, not the events, when too many are missing at once", () => {
    // A source that drops a third of its events between two runs has more
    // likely answered with half a page than cancelled them all.
    const all = many(30, "https://biletinial.com/tr-tr/tiyatro");
    const listed = all.slice(0, 20);

    const report = findWithdrawn(all, wrote(listed), [BILETINIAL], NOW);

    assert.deepEqual(report.withdrawn, []);
    assert.deepEqual(report.doubted, [{ source: "biletinial.com", missing: 10, stored: 30 }]);
  });

  test("believes up to a quarter missing, and always up to three", () => {
    const all = many(32, "https://biletinial.com/tr-tr/tiyatro");
    assert.equal(findWithdrawn(all, wrote(all.slice(8)), [BILETINIAL], NOW).withdrawn.length, 8);
    assert.equal(findWithdrawn(all, wrote(all.slice(9)), [BILETINIAL], NOW).withdrawn.length, 0);

    const few = many(6, "https://www.biletix.com/etkinlik");
    assert.equal(findWithdrawn(few, wrote(few.slice(3)), [BILETIX], NOW).withdrawn.length, 3);
    assert.equal(findWithdrawn(few, wrote(few.slice(4)), [BILETIX], NOW).doubted.length, 1);
  });

  test("judges each source by its own events", () => {
    const fromBiletinial = many(12, "https://biletinial.com/tr-tr/tiyatro");
    const fromBiletix = many(8, "https://www.biletix.com/etkinlik");
    // Biletinial lost one; Biletix answered with almost nothing.
    const written = wrote([...fromBiletinial.slice(1), fromBiletix[0]]);

    const report = findWithdrawn([...fromBiletinial, ...fromBiletix], written, [BILETINIAL, BILETIX], NOW);

    assert.deepEqual(report.withdrawn, [{ source: "biletinial.com", event: fromBiletinial[0] }]);
    assert.deepEqual(report.doubted, [{ source: "biletix.com", missing: 7, stored: 8 }]);
  });
});

describe("planRemoval", () => {
  // Removing is the one step here that cannot be taken back, so a single run
  // that misses an event is never enough: a source can answer with part of
  // its listing once.
  const HOUR = 3_600_000;
  const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * HOUR).toISOString();
  const missed = (title: string, start_at: string) => ({
    source: "biletinial.com",
    event: stored(title, start_at, `https://biletinial.com/tr-tr/tiyatro/${title.toLowerCase()}`),
  });

  test("removes nothing the first time an event is missed, and notes when that was", () => {
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");

    const plan = planRemoval([pinokyo], {}, NOW, { automatic: true });

    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.since, { [pinokyo.event.id]: NOW.toISOString() });
  });

  test("removes an event the next run misses too, once enough hours lie between them", () => {
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const since = { [pinokyo.event.id]: hoursAgo(HOURS_MISSING_BEFORE_REMOVAL) };

    assert.deepEqual(planRemoval([pinokyo], since, NOW, { automatic: true }).remove, [pinokyo]);
  });

  test("waits when the second run follows too soon, and keeps the time of the first", () => {
    // Two runs started by hand minutes apart would see the same hiccup twice.
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const since = { [pinokyo.event.id]: hoursAgo(HOURS_MISSING_BEFORE_REMOVAL - 0.1) };

    const plan = planRemoval([pinokyo], since, NOW, { automatic: true });

    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.since, since);
  });

  test("forgets an event the last run did not miss, so its count starts over", () => {
    // Listed again, or its source could not be judged: either way the two
    // misses would no longer be one after the other.
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const earlier = { "listed-again-uuid": hoursAgo(30) };

    const plan = planRemoval([pinokyo], earlier, NOW, { automatic: true });

    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.since, { [pinokyo.event.id]: NOW.toISOString() });
  });

  test("only keeps count while removing is switched off", () => {
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const since = { [pinokyo.event.id]: hoursAgo(48) };

    const plan = planRemoval([pinokyo], since, NOW, { automatic: false });

    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.since, since);
  });

  test("removes an event named by hand without waiting, when this run misses it too", () => {
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const other = missed("Duyduk Ki", "2027-01-16T17:30:00.000Z");

    const plan = planRemoval([pinokyo, other], {}, NOW, {
      automatic: false,
      named: new Set([pinokyo.event.id]),
    });

    assert.deepEqual(plan.remove, [pinokyo]);
  });

  test("never removes a named event that this run did not miss", () => {
    // Naming an event is not enough: the run has to agree it is gone.
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");

    const plan = planRemoval([pinokyo], {}, NOW, { automatic: true, named: new Set(["still-listed-uuid"]) });

    assert.deepEqual(plan.remove, []);
  });

  test("treats a time it cannot read as a first miss", () => {
    const pinokyo = missed("Pinokyo", "2027-01-03T10:00:00.000Z");

    const plan = planRemoval([pinokyo], { [pinokyo.event.id]: "yesterday" }, NOW, { automatic: true });

    assert.deepEqual(plan.remove, []);
    assert.deepEqual(plan.since, { [pinokyo.event.id]: NOW.toISOString() });
  });

  test("decides for each event on its own", () => {
    const overdue = missed("Pinokyo", "2027-01-03T10:00:00.000Z");
    const recent = missed("Duyduk Ki", "2027-01-16T17:30:00.000Z");
    const fresh = missed("Küçük Prens", "2027-02-21T11:00:00.000Z");
    const since = { [overdue.event.id]: hoursAgo(13), [recent.event.id]: hoursAgo(1) };

    const plan = planRemoval([overdue, recent, fresh], since, NOW, { automatic: true });

    assert.deepEqual(plan.remove, [overdue]);
    assert.deepEqual(plan.since, { ...since, [fresh.event.id]: NOW.toISOString() });
  });
});

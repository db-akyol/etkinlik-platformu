/**
 * Tests for upsert-event.ts against a stubbed Supabase client.
 *
 * No database involved: what's worth pinning here is the set of rules this
 * function enforces on every parser's behalf, each of which is a silent,
 * data-corrupting failure if it regresses —
 *
 *   - `source_type` is forced to "scraped" (a parser that got this wrong
 *     would smuggle scraped rows in as hand-entered ones),
 *   - `status` is forced to "approved" on INSERT (the project owner removed
 *     the approval queue for official-vendor sources),
 *   - but `status` is left alone on UPDATE, so re-scraping does not
 *     resurrect an event an admin deliberately rejected,
 *   - and the dedup lookup keys on (title, start_at) ONLY — adding venue_id
 *     back is what let the same event appear twice, once per source.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  listedSourceUrls,
  upsertScrapedEvent,
  writtenEventIds,
  type UpsertScrapedEventInput,
} from "./upsert-event";
import type { SupabaseAdminClient } from "./supabase-admin";

interface RecordedCall {
  table: string;
  op: "select-single" | "select-many" | "select-range" | "select-page" | "insert" | "update";
  filters: Record<string, unknown>;
  columns?: string;
  payload?: Record<string, unknown>;
}

/**
 * Minimal stand-in for the slice of PostgREST's chainable builder that
 * upsert-event.ts actually uses. Three different `select()` shapes are
 * exercised:
 *
 *   - `.select("id, source_url").eq(...).eq(...).maybeSingle()` — the
 *     exact-match lookup.
 *   - `.select("id, title, source_url").eq("start_at", ...)` awaited directly
 *     (no `.maybeSingle()`) — the same-start_at fuzzy fallback, which wants
 *     every row at that timestamp.
 *   - `.select(...).gte(...).lte(...)` awaited directly — the
 *     same-calendar-day, cross-source fallback, told from the one above by
 *     its range filters.
 *   - `.select(...).eq("source_url", ...).limit(2)` awaited directly — the
 *     rows carrying a page's link, asked for only on behalf of a source
 *     whose page is the event; told from the others by its `.limit()`.
 *
 * Real `@supabase/supabase-js` builders are themselves thenable, so awaiting
 * one without `.maybeSingle()` resolves to `{ data: [...], error }` —
 * mimicked here via `.then()`.
 */
function fakeSupabase(opts: {
  existing?: { id: string; source_url?: string | null } | null;
  selectError?: unknown;
  sameTimeRows?: { id: string; title: string; source_url?: string | null }[];
  sameTimeError?: unknown;
  sameDayRows?: {
    id: string;
    title: string;
    start_at: string;
    source_url: string | null;
    venue?: { name: string } | null;
  }[];
  sameDayError?: unknown;
  /** The rows that carry the listing's own page as their link. */
  pageRows?: { id: string; start_at: string; source_url: string | null }[];
  pageError?: unknown;
  /** The name of the venue the event is handed in with, as its row has it. */
  venueName?: string;
  venueError?: unknown;
  insertError?: unknown;
  /** The id the database gives a new row. */
  insertedId?: string;
  updateError?: unknown;
} = {}) {
  const calls: RecordedCall[] = [];

  const from = (table: string) => ({
    select(columns: string) {
      const filters: Record<string, unknown> = {};
      // upsert-event.ts's day-range fallback is the only caller that filters
      // with .gte()/.lte() — every other select-many call is the
      // same-start_at fallback.
      let isDayRange = false;
      let isByPage = false;
      const builder = {
        limit(count: number) {
          assert.equal(count, 2);
          isByPage = true;
          return builder;
        },
        eq(column: string, value: unknown) {
          filters[column] = value;
          return builder;
        },
        gte(column: string, value: unknown) {
          isDayRange = true;
          filters[column] = { ...(filters[column] as object), gte: value };
          return builder;
        },
        lte(column: string, value: unknown) {
          isDayRange = true;
          filters[column] = { ...(filters[column] as object), lte: value };
          return builder;
        },
        maybeSingle: async () => {
          calls.push({ table, op: "select-single", filters, columns });
          // `.from("venues").select("name").eq("id", ...)`: the name of the
          // event's own venue, asked for by the same-day fallback.
          if (table === "venues") {
            return {
              data: opts.venueName ? { name: opts.venueName } : null,
              error: opts.venueError ?? null,
            };
          }
          return { data: opts.existing ?? null, error: opts.selectError ?? null };
        },
        then(onResolve: (v: { data: unknown; error: unknown }) => unknown, onReject: (e: unknown) => unknown) {
          calls.push({
            table,
            op: isByPage ? "select-page" : isDayRange ? "select-range" : "select-many",
            filters,
            columns,
          });
          return Promise.resolve(
            isByPage
              ? { data: opts.pageRows ?? [], error: opts.pageError ?? null }
              : isDayRange
                ? { data: opts.sameDayRows ?? [], error: opts.sameDayError ?? null }
                : { data: opts.sameTimeRows ?? [], error: opts.sameTimeError ?? null },
          ).then(onResolve, onReject);
        },
      };
      return builder;
    },
    insert(payload: Record<string, unknown>) {
      calls.push({ table, op: "insert", filters: {}, payload });
      // `.insert(...).select("id").single()`: the new row's id, handed back.
      return {
        select(columns: string) {
          assert.equal(columns, "id");
          return {
            single: async () =>
              opts.insertError
                ? { data: null, error: opts.insertError }
                : { data: { id: opts.insertedId ?? "inserted-uuid" }, error: null },
          };
        },
      };
    },
    update(payload: Record<string, unknown>) {
      const call: RecordedCall = { table, op: "update", filters: {}, payload };
      calls.push(call);
      return {
        eq(column: string, value: unknown) {
          call.filters[column] = value;
          return Promise.resolve({ error: opts.updateError ?? null });
        },
      };
    },
  });

  return { client: { from } as unknown as SupabaseAdminClient, calls };
}

const INPUT: UpsertScrapedEventInput = {
  title: "Jül Sezar",
  description: "Bir Shakespeare oyunu.",
  start_at: "2026-09-18T17:00:00.000Z",
  end_at: "2026-09-18T19:00:00.000Z",
  city_id: "city-uuid",
  venue_id: "venue-uuid",
  category_id: "category-uuid",
  price: "896 TL",
  source_type: "scraped",
  source_url: "https://biletinial.com/tr-tr/tiyatro/jul-sezar-tiyatro-oyunu",
  image_url: "https://cdn.example/a.jpg",
  created_by: null,
};

describe("upsertScrapedEvent — inserting a new event", () => {
  test("inserts when no row matches", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.deepEqual(result, { action: "inserted", id: "inserted-uuid" });
    assert.equal(calls.filter((c) => c.op === "insert").length, 1);
    assert.equal(calls.filter((c) => c.op === "update").length, 0);
  });

  test("forces status to approved", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, INPUT);

    const insert = calls.find((c) => c.op === "insert")!;
    assert.equal(insert.payload!.status, "approved");
  });

  test("forces source_type to scraped even if a parser passes something else", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, { ...INPUT, source_type: "manual" });

    const insert = calls.find((c) => c.op === "insert")!;
    assert.equal(insert.payload!.source_type, "scraped");
  });

  test("passes the parser's content through unchanged", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, INPUT);

    const insert = calls.find((c) => c.op === "insert")!;
    assert.equal(insert.payload!.title, "Jül Sezar");
    assert.equal(insert.payload!.price, "896 TL");
    assert.equal(insert.payload!.description, "Bir Shakespeare oyunu.");
  });
});

describe("upsertScrapedEvent — dedup lookup", () => {
  test("matches on title and start_at only", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, INPUT);

    const select = calls.find((c) => c.op === "select-single")!;
    assert.deepEqual(select.filters, {
      title: "Jül Sezar",
      start_at: "2026-09-18T17:00:00.000Z",
    });
  });

  test("does not filter on venue_id", async () => {
    // Re-adding venue_id is exactly what produced the cross-source
    // duplicates: two sources spell the same venue differently, so
    // resolve-refs creates two venue rows for one real place.
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, INPUT);

    const select = calls.find((c) => c.op === "select-single")!;
    assert.ok(!("venue_id" in select.filters));
  });
});

describe("upsertScrapedEvent — fuzzy fallback (worded differently across sources)", () => {
  // Real case, confirmed live on 2026-09-16: biletix had "Büyük Afrika
  // Sirki", bubilet scraped the same showtime as "Büyük Afrika Sirki
  // Oyunu" — two cards for one real event until this fallback existed.
  test("finds a match via normalized title when the exact match misses", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [{ id: "existing-uuid", title: "Büyük Afrika Sirki" }],
    });
    const result = await upsertScrapedEvent(client, { ...INPUT, title: "Büyük Afrika Sirki Oyunu" });

    assert.deepEqual(result, { action: "updated", id: "existing-uuid" });
    const update = calls.find((c) => c.op === "update")!;
    assert.deepEqual(update.filters, { id: "existing-uuid" });
  });

  test("only searches rows at the same start_at, not the whole table", async () => {
    const { client, calls } = fakeSupabase({ existing: null, sameTimeRows: [] });
    await upsertScrapedEvent(client, INPUT);

    const fallback = calls.find((c) => c.op === "select-many")!;
    assert.deepEqual(fallback.filters, { start_at: INPUT.start_at });
  });

  test("does not overwrite the existing title on a fuzzy-matched update", async () => {
    // Otherwise the displayed title would flip-flop depending on which
    // source's cron step happens to run last.
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [{ id: "existing-uuid", title: "Büyük Afrika Sirki" }],
    });
    await upsertScrapedEvent(client, { ...INPUT, title: "Büyük Afrika Sirki Oyunu" });

    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("title" in update.payload!), "update payload must not contain `title`");
  });

  test("does not fuzzy-match an unrelated event at the same start_at", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [{ id: "other-uuid", title: "Tamamen Farklı Bir Etkinlik" }],
    });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.deepEqual(result, { action: "inserted", id: "inserted-uuid" });
    assert.equal(calls.filter((c) => c.op === "insert").length, 1);
  });

  test("a failed fallback lookup is reported as an error, not silently inserted", async () => {
    const { client, calls } = fakeSupabase({ existing: null, sameTimeError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.equal(result.action, "error");
    assert.equal(calls.filter((c) => c.op === "insert").length, 0);
  });
});

describe("upsertScrapedEvent — cross-source fallback (same day, different clock time)", () => {
  // Real case, confirmed live on 2026-09-16 AFTER the same-start_at fallback
  // above already existed: biletix had "Dedublüman" at 20:00 Turkey time,
  // bubilet scraped the same concert as "Dedublüman Konseri" at 21:00 —
  // still two cards, because the same-start_at fallback never even looked at
  // that row.
  test("finds a match on the same day via a different source when start_at differs", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        {
          id: "existing-uuid",
          title: "Dedublüman",
          start_at: "2026-09-18T17:00:00.000Z",
          source_url: "https://www.biletix.com/etkinlik/x",
        },
      ],
    });
    const result = await upsertScrapedEvent(client, {
      ...INPUT,
      title: "Dedublüman Konseri",
      start_at: "2026-09-18T18:00:00.000Z",
      source_url: "https://www.bubilet.com.tr/diyarbakir/etkinlik/dedubluman-konseri",
    });

    assert.deepEqual(result, { action: "updated", id: "existing-uuid" });
    const update = calls.find((c) => c.op === "update")!;
    assert.deepEqual(update.filters, { id: "existing-uuid" });
  });

  test("does NOT match a same-source row on the same day (legitimate second session)", async () => {
    // One biletinial page listing a real 11:00 matinee and a real 13:00
    // evening show — same title, same source, different start_at. Must
    // insert a second row, not collapse them.
    const { client } = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        {
          id: "matinee-uuid",
          title: "Alice Harikalar Diyarında",
          start_at: "2026-09-18T08:00:00.000Z",
          source_url: "https://biletinial.com/tr-tr/tiyatro/alice",
        },
      ],
    });
    const result = await upsertScrapedEvent(client, {
      ...INPUT,
      title: "Alice Harikalar Diyarında",
      start_at: "2026-09-18T10:00:00.000Z",
      source_url: "https://biletinial.com/tr-tr/tiyatro/alice",
    });

    assert.deepEqual(result, { action: "inserted", id: "inserted-uuid" });
  });

  test("queries the Istanbul calendar day, not a raw UTC date", async () => {
    // 2026-09-18T23:30:00Z is already 2026-09-19 in Istanbul — the day-range
    // query must be built from the Istanbul date, not the UTC one.
    const { client, calls } = fakeSupabase({ existing: null, sameTimeRows: [], sameDayRows: [] });
    await upsertScrapedEvent(client, { ...INPUT, start_at: "2026-09-18T23:30:00.000Z" });

    const range = calls.find((c) => c.op === "select-range")!;
    assert.deepEqual(range.filters, {
      start_at: { gte: "2026-09-18T21:00:00.000Z", lte: "2026-09-19T20:59:59.999Z" },
    });
  });

  test("a failed day-range lookup is reported as an error, not silently inserted", async () => {
    const { client, calls } = fakeSupabase({ existing: null, sameTimeRows: [], sameDayError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.equal(result.action, "error");
    assert.equal(calls.filter((c) => c.op === "insert").length, 0);
  });
});

describe("upsertScrapedEvent — one act's show under two names", () => {
  // Live on 2026-12-30: biletix.com's "Baturay Özdemir - Sevgililer Günü
  // Özel" and bubilet.com.tr's "Baturay Özdemir - Maskara", the same
  // evening, hour and hall, stood on the site as two cards. Each seller's
  // spelling of the hall is a venue row of its own, so the rows' venue ids
  // differ; the names are what say it is one place.
  const OTHER_SELLERS_ROW = {
    id: "biletix-row",
    title: "Baturay Özdemir - Sevgililer Günü Özel",
    start_at: "2027-02-14T18:00:00+00:00",
    source_url: "https://www.biletix.com/etkinlik/5KF01/DIYARBAKIR/tr",
  };
  const IN_THE_HALL = { name: "Sezai Karakoç Kültür ve Kongre Merkezi" };
  const LISTING: UpsertScrapedEventInput = {
    ...INPUT,
    title: "Baturay Özdemir - Maskara",
    start_at: "2027-02-14T18:00:00.000Z",
    venue_id: "bubilets-row-for-the-hall",
    source_url: "https://www.bubilet.com.tr/diyarbakir/etkinlik/baturay-ozdemir-maskara",
  };
  const ITS_VENUE = "Diyarbakır Sezai Karakoç Kültür ve Kongre Merkezi";

  test("writes the other seller's row when hour and venue are the same", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [OTHER_SELLERS_ROW],
      sameDayRows: [{ ...OTHER_SELLERS_ROW, venue: IN_THE_HALL }],
      venueName: ITS_VENUE,
    });
    const result = await upsertScrapedEvent(client, LISTING);

    assert.deepEqual(result, { action: "updated", id: "biletix-row" });
    assert.equal(calls.some((c) => c.op === "insert"), false);
    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload?.title, undefined);
    // Its own venue is asked for by id, and nothing else about venues.
    const venueLookups = calls.filter((c) => c.table === "venues");
    assert.deepEqual(venueLookups.map((c) => c.filters), [{ id: "bubilets-row-for-the-hall" }]);
  });

  test("stays a row of its own when the other one is in another venue", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [OTHER_SELLERS_ROW],
      sameDayRows: [{ ...OTHER_SELLERS_ROW, venue: { name: "Diyarbakır Mordem Sanat Merkezi" } }],
      venueName: ITS_VENUE,
    });
    const result = await upsertScrapedEvent(client, LISTING);

    assert.equal(result.action, "inserted");
    assert.equal(calls.some((c) => c.op === "update"), false);
  });

  test("stays a row of its own when it comes without a venue", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [OTHER_SELLERS_ROW],
      sameDayRows: [{ ...OTHER_SELLERS_ROW, venue: IN_THE_HALL }],
    });
    const result = await upsertScrapedEvent(client, { ...LISTING, venue_id: null });

    assert.equal(result.action, "inserted");
    assert.equal(calls.some((c) => c.table === "venues"), false);
  });

  test("a failed venue lookup is reported as an error, not silently inserted", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [OTHER_SELLERS_ROW],
      sameDayRows: [{ ...OTHER_SELLERS_ROW, venue: IN_THE_HALL }],
      venueError: { message: "boom" },
    });
    const result = await upsertScrapedEvent(client, LISTING);

    assert.equal(result.action, "error");
    assert.equal(calls.some((c) => c.op === "insert"), false);
  });
});

describe("upsertScrapedEvent — updating an existing event", () => {
  test("updates the matched row instead of inserting a second one", async () => {
    const { client, calls } = fakeSupabase({ existing: { id: "event-uuid" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.deepEqual(result, { action: "updated", id: "event-uuid" });
    assert.equal(calls.filter((c) => c.op === "insert").length, 0);

    const update = calls.find((c) => c.op === "update")!;
    assert.deepEqual(update.filters, { id: "event-uuid" });
  });

  test("never writes status on update", async () => {
    // The one that matters: an admin rejecting an event must not be undone
    // by the next cron run silently setting it back to "approved".
    const { client, calls } = fakeSupabase({ existing: { id: "event-uuid" } });
    await upsertScrapedEvent(client, INPUT);

    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("status" in update.payload!), "update payload must not contain `status`");
  });

  test("never writes title on update, even on an exact match", async () => {
    // Excluded unconditionally (not just for fuzzy matches) — see the
    // fuzzy-fallback tests below for why. A no-op for an exact match since
    // the strings are already identical.
    const { client, calls } = fakeSupabase({ existing: { id: "event-uuid" } });
    await upsertScrapedEvent(client, INPUT);

    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("title" in update.payload!), "update payload must not contain `title`");
  });

  test("still refreshes content that legitimately changes between runs", async () => {
    const { client, calls } = fakeSupabase({ existing: { id: "event-uuid" } });
    await upsertScrapedEvent(client, { ...INPUT, price: "1.200 TL", description: "Güncellendi." });

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.price, "1.200 TL");
    assert.equal(update.payload!.description, "Güncellendi.");
    assert.equal(update.payload!.source_type, "scraped");
  });

  // 2026-12-30: the municipality lists its plays without a price or an end
  // time, and runs after the ticket seller that gives both. Every run left
  // "Tartuffe" without the price, the venue and the end time it had just
  // been given.
  test("leaves alone what this source does not say", async () => {
    const { client, calls } = fakeSupabase({ existing: { id: "event-uuid" } });
    await upsertScrapedEvent(client, {
      ...INPUT,
      description: null,
      end_at: null,
      venue_id: null,
      category_id: null,
      price: null,
      image_url: null,
    });

    const update = calls.find((c) => c.op === "update")!;
    for (const field of ["description", "end_at", "venue_id", "category_id", "price", "image_url", "created_by"]) {
      assert.ok(!(field in update.payload!), `update payload must not empty \`${field}\``);
    }
    assert.equal(update.payload!.source_url, INPUT.source_url);
    assert.equal(update.payload!.start_at, INPUT.start_at);
  });

  // The one empty field an update still writes. A row found on the same day
  // under another hour (the cross-source fallback) takes this source's
  // start; the end stored with the old start could fall before the new one.
  test("empties an end time that came with another start", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        {
          // Its own row: the tests share one process, which is one run, and
          // a page does not find again a row it has written in it.
          id: "moved-start-uuid",
          title: "Dedublüman",
          start_at: "2026-09-18T17:00:00+00:00",
          source_url: "https://www.biletix.com/etkinlik/x",
        },
      ],
    });
    await upsertScrapedEvent(client, {
      ...INPUT,
      title: "Dedublüman Konseri",
      start_at: "2026-09-18T19:30:00.000Z",
      end_at: null,
      price: null,
      source_url: "https://www.bubilet.com.tr/diyarbakir/etkinlik/dedubluman-konseri",
    });

    const update = calls.find((c) => c.op === "update")!;
    assert.ok("end_at" in update.payload!, "the end stored with the old start must not stay");
    assert.equal(update.payload!.end_at, null);
    assert.ok(!("price" in update.payload!), "the rest this source does not say stays as it is");
  });

  test("still writes an empty field when the event is new", async () => {
    const { client, calls } = fakeSupabase();
    await upsertScrapedEvent(client, { ...INPUT, price: null, end_at: null });

    const insert = calls.find((c) => c.op === "insert")!;
    assert.equal(insert.payload!.price, null);
    assert.equal(insert.payload!.end_at, null);
  });
});

describe("upsertScrapedEvent — a source whose page sells no tickets", () => {
  // Seen 2026-12-30: biletinial.com sells the city theatre's plays and the
  // municipality lists them too, on a page with no ticket link. It runs after
  // the seller and wrote its own link every time, so the button on eight
  // events led to a page with nothing to buy.
  const SELLER_PAGE = "https://biletinial.com/tr-tr/tiyatro/tartuffe-diyarbakir-sehir-tiyatrosu";
  const TOWN_PAGE = "https://diyarbakir.bel.tr/etkinlikler/tartuffe";
  const SELLER: UpsertScrapedEventInput = { ...INPUT, title: "Tartuffe", source_url: SELLER_PAGE };
  const TOWN: UpsertScrapedEventInput = {
    ...INPUT,
    title: "TARTUFFE",
    end_at: null,
    price: null,
    source_url: TOWN_PAGE,
  };

  /** The seller's turn, earlier in the same run: it lists its page. */
  const sellerHasListed = async (page: string) => {
    const { client } = fakeSupabase({ existing: { id: "seller-row-uuid", source_url: page } });
    await upsertScrapedEvent(client, { ...SELLER, source_url: page });
  };

  test("leaves the link of the ticket seller that listed the show in this run", async () => {
    await sellerHasListed(SELLER_PAGE);
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [{ id: "shared-uuid", title: "Tartuffe", source_url: SELLER_PAGE }],
    });
    const result = await upsertScrapedEvent(client, TOWN);

    assert.deepEqual(result, { action: "updated", id: "shared-uuid" });
    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("source_url" in update.payload!), "the seller's link must stay on the row");
    assert.equal(update.payload!.venue_id, TOWN.venue_id, "the rest is still written");
  });

  test("leaves it on a row found under its own wording as well", async () => {
    await sellerHasListed(SELLER_PAGE);
    const { client, calls } = fakeSupabase({ existing: { id: "shared-uuid", source_url: SELLER_PAGE } });
    await upsertScrapedEvent(client, TOWN);

    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("source_url" in update.payload!));
  });

  test("the university's page counts as one too", async () => {
    await sellerHasListed(SELLER_PAGE);
    const { client, calls } = fakeSupabase({ existing: { id: "shared-uuid", source_url: SELLER_PAGE } });
    await upsertScrapedEvent(client, { ...TOWN, source_url: "https://dicle.edu.tr/etkinlikler/1421?lang=tr" });

    const update = calls.find((c) => c.op === "update")!;
    assert.ok(!("source_url" in update.payload!));
  });

  // The link and the hours go together: a row that says 19:30 and leads to a
  // page that says 20:00 would be worse than either. Found under another
  // hour, the row is taken with both, as it always was.
  test("takes the row, link and hours, when the two disagree on the hour", async () => {
    await sellerHasListed(SELLER_PAGE);
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        { id: "other-hour-uuid", title: "Tartuffe", start_at: "2026-09-18T17:00:00+00:00", source_url: SELLER_PAGE },
      ],
    });
    const result = await upsertScrapedEvent(client, { ...TOWN, start_at: "2026-09-18T16:30:00.000Z" });

    assert.deepEqual(result, { action: "updated", id: "other-hour-uuid" });
    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, TOWN_PAGE);
    assert.equal(update.payload!.start_at, "2026-09-18T16:30:00.000Z");
    assert.equal(update.payload!.end_at, null);
  });

  // What the link on the row used to do for it. A children's play at 11:00
  // and 13:00, the seller listing the first only: the 13:00 session finds
  // the 11:00 row on its day, under another source's link, and would move
  // it to 13:00 — leaving the day with one session where there are two.
  test("does not take, for a second session that day, the row its first one shares with the seller", async () => {
    await sellerHasListed(SELLER_PAGE);
    const first = fakeSupabase({
      existing: null,
      sameTimeRows: [{ id: "matinee-shared-uuid", title: "Tartuffe", source_url: SELLER_PAGE }],
    });
    assert.deepEqual(await upsertScrapedEvent(first.client, { ...TOWN, start_at: "2026-09-19T08:00:00.000Z" }), {
      action: "updated",
      id: "matinee-shared-uuid",
    });

    const second = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        {
          id: "matinee-shared-uuid",
          title: "Tartuffe",
          start_at: "2026-09-19T08:00:00+00:00",
          source_url: SELLER_PAGE,
        },
      ],
      insertedId: "second-session-uuid",
    });
    const result = await upsertScrapedEvent(second.client, { ...TOWN, start_at: "2026-09-19T10:00:00.000Z" });

    assert.deepEqual(result, { action: "inserted", id: "second-session-uuid" });
    assert.equal(second.calls.filter((c) => c.op === "update").length, 0);
  });

  test("still finds, under another hour, a row another of its pages wrote", async () => {
    // Remembered for each page, not for each source: two pages of one
    // source are two shows.
    const otherPage = "https://diyarbakir.bel.tr/etkinlikler/tartuffe-ozel-gosterim";
    const first = fakeSupabase({ existing: { id: "two-pages-uuid", source_url: SELLER_PAGE } });
    await upsertScrapedEvent(first.client, { ...TOWN, source_url: otherPage, start_at: "2026-09-20T08:00:00.000Z" });

    const second = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [
        { id: "two-pages-uuid", title: "Tartuffe", start_at: "2026-09-20T08:00:00+00:00", source_url: SELLER_PAGE },
      ],
    });
    const result = await upsertScrapedEvent(second.client, { ...TOWN, start_at: "2026-09-20T10:00:00.000Z" });

    assert.deepEqual(result, { action: "updated", id: "two-pages-uuid" });
  });

  // A seller that has dropped the show, or was not read in this run, has not
  // listed its page: the municipality's is then the one that is known to be
  // there.
  test("takes the row over when the page it links to was not listed in this run", async () => {
    const dropped = "https://biletinial.com/tr-tr/tiyatro/a-show-the-seller-no-longer-lists";
    const { client, calls } = fakeSupabase({ existing: { id: "shared-uuid", source_url: dropped } });
    await upsertScrapedEvent(client, TOWN);

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, TOWN_PAGE);
  });

  test("still follows its own page to a new address", async () => {
    const { client, calls } = fakeSupabase({
      existing: { id: "own-uuid", source_url: "https://diyarbakir.bel.tr/etkinlikler/tartufe" },
    });
    await upsertScrapedEvent(client, TOWN);

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, TOWN_PAGE);
  });

  test("gives a row without a link its own", async () => {
    const { client, calls } = fakeSupabase({ existing: { id: "manual-uuid", source_url: null } });
    await upsertScrapedEvent(client, TOWN);

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, TOWN_PAGE);
  });

  test("stores its link with an event only it lists", async () => {
    const { client, calls } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, TOWN);

    const insert = calls.find((c) => c.op === "insert")!;
    assert.equal(insert.payload!.source_url, TOWN_PAGE);
  });

  // The other way round nothing changes: a ticket seller that runs after the
  // municipality (bubilet.com.tr does) takes the row, link and hours.
  test("a ticket seller still takes a row from a page that sells none", async () => {
    const { client: town } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(town, TOWN);
    const { client, calls } = fakeSupabase({
      existing: null,
      sameTimeRows: [],
      sameDayRows: [{ id: "shared-uuid", title: "TARTUFFE", start_at: "2026-09-18T16:30:00+00:00", source_url: TOWN_PAGE }],
    });
    await upsertScrapedEvent(client, SELLER);

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, SELLER_PAGE);
    assert.equal(update.payload!.start_at, SELLER.start_at);
  });

  test("a ticket seller still takes a row from another seller listed in this run", async () => {
    const other = "https://www.biletix.com/etkinlik/TARTUFFE1/TURKIYE/tr";
    await sellerHasListed(other);
    const { client, calls } = fakeSupabase({ existing: { id: "shared-uuid", source_url: other } });
    await upsertScrapedEvent(client, SELLER);

    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload!.source_url, SELLER_PAGE);
  });
});

describe("upsertScrapedEvent — a source whose page is the event", () => {
  // The university has one page per activity and one event on it. A
  // symposium is listed with its days only and stored without an hour
  // (lib/day-events.ts); when the page later states one, the same row has
  // to take it, or the event is on the site twice.
  const PAGE = "https://dicle.edu.tr/etkinlikler/1279?lang=tr";
  const STORED = { id: "kurultay-row", start_at: "2027-04-28T21:00:00+00:00", source_url: PAGE };
  const WITH_AN_HOUR: UpsertScrapedEventInput = {
    ...INPUT,
    title: "40. Ulusal Dilbilim Kurultayı",
    start_at: "2027-04-29T07:00:00.000Z",
    end_at: null,
    price: null,
    source_url: PAGE,
  };

  test("moves the row that carries the page's link to the new start", async () => {
    const { client, calls } = fakeSupabase({ existing: null, pageRows: [STORED] });
    const result = await upsertScrapedEvent(client, WITH_AN_HOUR, { pageIsTheEvent: true });

    assert.deepEqual(result, { action: "updated", id: "kurultay-row" });
    assert.equal(calls.some((c) => c.op === "insert"), false);
    const update = calls.find((c) => c.op === "update")!;
    assert.deepEqual(update.filters, { id: "kurultay-row" });
    assert.equal(update.payload?.start_at, "2027-04-29T07:00:00.000Z");
    // The stored end belonged to the days the row had; it goes with them.
    assert.equal("end_at" in update.payload!, true);
    assert.equal(update.payload?.end_at, null);
    // Asked for by the page, and nothing more was looked up after it.
    const lookup = calls.find((c) => c.op === "select-page")!;
    assert.deepEqual(lookup.filters, { source_url: PAGE });
    assert.equal(calls.some((c) => c.op === "select-many" || c.op === "select-range"), false);
  });

  test("an exact match is taken first, without asking for the page", async () => {
    const { client, calls } = fakeSupabase({ existing: { id: "exact-row", source_url: PAGE }, pageRows: [STORED] });
    const result = await upsertScrapedEvent(client, WITH_AN_HOUR, { pageIsTheEvent: true });

    assert.deepEqual(result, { action: "updated", id: "exact-row" });
    assert.equal(calls.some((c) => c.op === "select-page"), false);
  });

  test("does not ask for the page on behalf of any other source", async () => {
    const { client, calls } = fakeSupabase({ existing: null, pageRows: [STORED] });
    const result = await upsertScrapedEvent(client, WITH_AN_HOUR);

    assert.equal(result.action, "inserted");
    assert.equal(calls.some((c) => c.op === "select-page"), false);
  });

  test("goes on to the other lookups when two rows carry the page's link", async () => {
    const { client, calls } = fakeSupabase({
      existing: null,
      pageRows: [STORED, { ...STORED, id: "another-row" }],
    });
    const result = await upsertScrapedEvent(client, WITH_AN_HOUR, { pageIsTheEvent: true });

    assert.equal(result.action, "inserted");
    assert.equal(calls.some((c) => c.op === "select-range"), true);
  });

  test("a failed lookup by the page is reported as an error, not silently inserted", async () => {
    const { client, calls } = fakeSupabase({ existing: null, pageError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, WITH_AN_HOUR, { pageIsTheEvent: true });

    assert.equal(result.action, "error");
    assert.equal(calls.some((c) => c.op === "insert"), false);
  });
});

describe("upsertScrapedEvent — a listing without an hour", () => {
  // Stored from 00:00 of its first day to 23:59 of its last
  // (lib/day-events.ts): 17 December 2026, Istanbul.
  const NO_HOUR: UpsertScrapedEventInput = {
    ...INPUT,
    title: "Nostaljik Anadolu Rock Konseri",
    start_at: "2026-12-16T21:00:00.000Z",
    end_at: "2026-12-17T20:59:00.000Z",
    price: null,
    source_url: "https://dicle.edu.tr/etkinlikler/1421?lang=tr",
  };
  const SELLERS_ROW = {
    id: "sellers-row",
    title: "Nostaljik Anadolu Rock Konseri",
    start_at: "2026-12-17T17:00:00+00:00",
    source_url: "https://biletinial.com/tr-tr/muzik/nostaljik-anadolu-rock",
  };

  test("leaves the hour and the link of a row another source gave an hour", async () => {
    const { client, calls } = fakeSupabase({ existing: null, sameDayRows: [SELLERS_ROW] });
    const result = await upsertScrapedEvent(client, NO_HOUR);

    assert.deepEqual(result, { action: "updated", id: "sellers-row" });
    const update = calls.find((c) => c.op === "update")!;
    assert.equal("start_at" in update.payload!, false);
    assert.equal("end_at" in update.payload!, false);
    assert.equal("source_url" in update.payload!, false);
    // What it does know is still written.
    assert.equal(update.payload?.description, NO_HOUR.description);
  });

  test("gives way to a listing that has an hour", async () => {
    const stored = { ...SELLERS_ROW, id: "no-hour-row", start_at: NO_HOUR.start_at, source_url: NO_HOUR.source_url };
    const { client, calls } = fakeSupabase({ existing: null, sameDayRows: [stored] });
    const result = await upsertScrapedEvent(client, {
      ...NO_HOUR,
      start_at: "2026-12-17T17:00:00.000Z",
      end_at: null,
      source_url: SELLERS_ROW.source_url,
    });

    assert.deepEqual(result, { action: "updated", id: "no-hour-row" });
    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload?.start_at, "2026-12-17T17:00:00.000Z");
    // Written though empty: the 23:59 that marked the row as having no hour
    // must not stay on it.
    assert.equal("end_at" in update.payload!, true);
    assert.equal(update.payload?.end_at, null);
  });

  test("is written with its days when its own page moves them", async () => {
    const stored = { id: "own-row", start_at: "2026-12-17T07:00:00+00:00", source_url: NO_HOUR.source_url };
    const { client, calls } = fakeSupabase({ existing: null, pageRows: [stored] });
    const result = await upsertScrapedEvent(client, NO_HOUR, { pageIsTheEvent: true });

    assert.deepEqual(result, { action: "updated", id: "own-row" });
    const update = calls.find((c) => c.op === "update")!;
    assert.equal(update.payload?.start_at, NO_HOUR.start_at);
    assert.equal(update.payload?.end_at, NO_HOUR.end_at);
  });
});

describe("upsertScrapedEvent — error handling", () => {
  test("reports a failed lookup without inserting a duplicate", async () => {
    // Treating a failed SELECT as "no match" would insert a second row.
    const { client, calls } = fakeSupabase({ selectError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.equal(result.action, "error");
    assert.equal(calls.filter((c) => c.op === "insert").length, 0);
  });

  test("reports a failed insert", async () => {
    const { client } = fakeSupabase({ existing: null, insertError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.equal(result.action, "error");
    assert.deepEqual(result.action === "error" ? result.error : null, { message: "boom" });
  });

  test("reports a failed update", async () => {
    const { client } = fakeSupabase({ existing: { id: "event-uuid" }, updateError: { message: "boom" } });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.equal(result.action, "error");
  });
});

describe("upsertScrapedEvent — which rows a run wrote", () => {
  // run-all.ts compares these with the stored events to find the ones no
  // source lists any more.
  test("remembers a row it inserted, by the id the database gave it", async () => {
    const { client } = fakeSupabase({ existing: null, insertedId: "brand-new-uuid" });
    const result = await upsertScrapedEvent(client, INPUT);

    assert.deepEqual(result, { action: "inserted", id: "brand-new-uuid" });
    assert.ok(writtenEventIds().has("brand-new-uuid"));
  });

  test("remembers a row it updated, whichever lookup found it", async () => {
    const exact = fakeSupabase({ existing: { id: "exact-uuid" } });
    await upsertScrapedEvent(exact.client, INPUT);
    const fuzzy = fakeSupabase({ existing: null, sameTimeRows: [{ id: "fuzzy-uuid", title: "Jül Sezar Oyunu" }] });
    await upsertScrapedEvent(fuzzy.client, INPUT);

    assert.ok(writtenEventIds().has("exact-uuid"));
    assert.ok(writtenEventIds().has("fuzzy-uuid"));
  });

  test("does not remember a row whose write failed", async () => {
    const failedUpdate = fakeSupabase({ existing: { id: "failed-update-uuid" }, updateError: { message: "boom" } });
    const failedInsert = fakeSupabase({ existing: null, insertedId: "failed-insert-uuid", insertError: { message: "boom" } });

    assert.equal((await upsertScrapedEvent(failedUpdate.client, INPUT)).action, "error");
    assert.equal((await upsertScrapedEvent(failedInsert.client, INPUT)).action, "error");
    assert.ok(!writtenEventIds().has("failed-update-uuid"));
    assert.ok(!writtenEventIds().has("failed-insert-uuid"));
  });

  test("remembers the page a source listed, even when the row it wrote was another one", async () => {
    // A source that reads one date per event lists the page while writing a
    // different session of it; the page being listed is what counts then.
    const url = "https://www.biletix.com/etkinlik/LISTED1/TURKIYE/tr";
    const { client } = fakeSupabase({ existing: { id: "some-other-session-uuid" } });
    await upsertScrapedEvent(client, { ...INPUT, source_url: url });

    assert.ok(listedSourceUrls().has(url));
  });

  test("an event without a link lists no page", async () => {
    const before = listedSourceUrls().size;
    const { client } = fakeSupabase({ existing: null });
    await upsertScrapedEvent(client, { ...INPUT, source_url: null });

    assert.equal(listedSourceUrls().size, before);
  });
});

/**
 * Tests for the bound on how old a cached read may be when it is served.
 *
 * Seen live on 2026-12-30: three events the scraper had removed four days
 * earlier still opened as full pages on the first request, and "not found"
 * on the second. The data cache answers with what it holds while it
 * refreshes in the background, however old that is, so on a page nobody had
 * opened since, the first visitor (or a crawler) got the copy from the visit
 * before.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { boundedRead, type TimedCopy } from "./bounded-read";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const NOW = Date.parse("2026-12-30T12:00:00.000Z");

/** A cache holding `copy`, a database answering `fresh`, and how often each was asked. */
function setup<T>(copy: TimedCopy<T> | unknown, fresh: T | Error) {
  const asked = { cache: [] as unknown[][], database: [] as unknown[][] };
  const read = boundedRead(
    async (...args: unknown[]) => {
      asked.cache.push(args);
      return copy as TimedCopy<T>;
    },
    async (...args: unknown[]) => {
      asked.database.push(args);
      if (fresh instanceof Error) throw fresh;
      return fresh;
    },
    HOUR,
    () => NOW,
  );
  return { read, asked };
}

describe("boundedRead", () => {
  test("serves the cached copy while it is recent, without asking the database", async () => {
    const { read, asked } = setup({ value: "copy", readAt: NOW - 20 * MINUTE }, "fresh");
    assert.equal(await read("event-1"), "copy");
    assert.deepEqual(asked, { cache: [["event-1"]], database: [] });
  });

  test("still serves a copy exactly as old as the limit", async () => {
    const { read, asked } = setup({ value: "copy", readAt: NOW - HOUR }, "fresh");
    assert.equal(await read("event-1"), "copy");
    assert.equal(asked.database.length, 0);
  });

  test("reads again when the copy is older than the limit", async () => {
    const { read, asked } = setup({ value: "four days old", readAt: NOW - 96 * HOUR }, "fresh");
    assert.equal(await read("event-1", 2), "fresh");
    assert.deepEqual(asked.database, [["event-1", 2]]);
  });

  test("a copy that says an event is gone is bounded like any other", async () => {
    const { read } = setup<string | null>({ value: null, readAt: NOW - 2 * HOUR }, "back again");
    assert.equal(await read("event-1"), "back again");
    const recent = setup<string | null>({ value: null, readAt: NOW - MINUTE }, "back again");
    assert.equal(await recent.read("event-1"), null);
  });

  test("falls back to the old copy when the database does not answer, and says so", async (t) => {
    // An old page beats an error page: this is what a visitor got before.
    const logged = t.mock.method(console, "error", () => {});
    const { read } = setup({ value: "old copy", readAt: NOW - 96 * HOUR }, new Error("connection refused"));
    assert.equal(await read("event-1"), "old copy");
    assert.equal(logged.mock.callCount(), 1);
  });

  test("reads again for a copy stored without its time", async () => {
    // What the cache held before copies carried one.
    const { read, asked } = setup(["a", "b"], ["fresh"]);
    assert.deepEqual(await read("city-1"), ["fresh"]);
    assert.equal(asked.database.length, 1);
  });

  test("fails when there is neither a usable copy nor an answer", async () => {
    const { read } = setup(["a", "b"], new Error("connection refused"));
    await assert.rejects(() => read("city-1"), /connection refused/);
  });

  test("a failing cache is the caller's to handle", async () => {
    const read = boundedRead<[string], string>(
      async () => {
        throw new Error("no entry and no database");
      },
      async () => "fresh",
      HOUR,
      () => NOW,
    );
    await assert.rejects(() => read("event-1"), /no entry and no database/);
  });
});

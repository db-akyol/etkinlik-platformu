/**
 * Tests for the sitemap's last-modified dates: the latest real change wins,
 * and a missing or broken date never turns into "now".
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { latestDate, MARKUP_CHANGED_AT } from "./sitemap-dates";

describe("latestDate", () => {
  test("returns the latest instant, whatever the order or the offset", () => {
    assert.equal(
      latestDate("2026-11-26T10:00:00Z", "2026-12-22T13:40:00+03:00", "2026-12-01T00:00:00Z")?.toISOString(),
      "2026-12-22T10:40:00.000Z",
    );
    assert.equal(latestDate(new Date("2026-12-24T08:00:00Z"), "2026-12-22T10:40:00Z")?.toISOString(), "2026-12-24T08:00:00.000Z");
  });

  test("skips missing and unreadable dates", () => {
    assert.equal(latestDate(null, undefined, "", "not a date", "2026-12-01T00:00:00Z")?.toISOString(), "2026-12-01T00:00:00.000Z");
  });

  test("has no date to give when nothing is known", () => {
    // The sitemap then leaves <lastmod> out, which is honest; "now" would not be.
    assert.equal(latestDate(), undefined);
    assert.equal(latestDate(null, "nope"), undefined);
  });
});

describe("MARKUP_CHANGED_AT", () => {
  test("is a real instant in the past", () => {
    const changed = new Date(MARKUP_CHANGED_AT);
    assert.ok(!Number.isNaN(changed.getTime()));
    assert.ok(changed < new Date());
  });
});

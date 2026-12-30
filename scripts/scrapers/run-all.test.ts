/**
 * Tests for the "suspiciously empty source" check in run-all.ts.
 *
 * The situation being guarded against: a parser whose source changes its
 * page structure returns `found=0 upserted=0 errors=0` and the workflow
 * exits 0. Nothing throws, nothing is logged in red, and the site just
 * quietly stops getting new events — which is how biletinial's broken
 * enrichment stayed hidden for a while.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  countedWhenUnreachable,
  findSilentFailures,
  judgedSources,
  namedEventIds,
  parseScrapeState,
  trackUnreachable,
  UNREACHABLE_REMINDER_EVERY_RUNS,
  UNREACHABLE_RUNS_BEFORE_FAILURE,
} from "./run-all";
import type { ScrapeRunResult } from "./lib/types";

const summary = (source: string, found: number): ScrapeRunResult => ({
  source,
  found,
  upserted: found,
  errors: 0,
});

describe("findSilentFailures", () => {
  test("says nothing when every source is above its floor", () => {
    const problems = findSilentFailures([
      { summary: summary("biletinial", 85), minExpected: 10 },
      { summary: summary("biletix", 32), minExpected: 5 },
    ]);
    assert.deepEqual(problems, []);
  });

  test("flags a source that returned zero without erroring", () => {
    const problems = findSilentFailures([
      { summary: summary("biletinial", 0), minExpected: 10 },
    ]);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /biletinial/);
    assert.match(problems[0], /page structure may have changed/);
  });

  test("flags a source that returned far fewer events than usual", () => {
    // Partial breakage (e.g. only the first page still parses) matters too.
    const problems = findSilentFailures([
      { summary: summary("biletinial", 3), minExpected: 10 },
    ]);
    assert.equal(problems.length, 1);
  });

  test("does not flag a source sitting exactly on its floor", () => {
    const problems = findSilentFailures([
      { summary: summary("biletix", 5), minExpected: 5 },
    ]);
    assert.deepEqual(problems, []);
  });

  test("never flags a source whose floor is zero", () => {
    // The municipality legitimately has nothing upcoming much of the time;
    // flagging that would train everyone to ignore this check.
    const problems = findSilentFailures([
      { summary: summary("belediye", 0), minExpected: 0 },
    ]);
    assert.deepEqual(problems, []);
  });

  test("reports each failing source separately", () => {
    const problems = findSilentFailures([
      { summary: summary("biletinial", 0), minExpected: 10 },
      { summary: summary("biletix", 32), minExpected: 5 },
      { summary: summary("belediye", 0), minExpected: 0 },
    ]);

    assert.equal(problems.length, 1);
    assert.match(problems[0], /biletinial/);
  });

  test("includes both the actual and expected counts in the message", () => {
    // The log line has to be actionable on its own — whoever reads the CI
    // failure shouldn't have to go find the thresholds.
    const [problem] = findSilentFailures([
      { summary: summary("biletinial", 2), minExpected: 10 },
    ]);
    assert.match(problem, /only 2 event/);
    assert.match(problem, /at least 10/);
  });
});

describe("trackUnreachable", () => {
  // 2026-12-09 and 2026-12-11: the municipality's DNS, then the university's
  // server, did not answer for one run each and turned the whole run red.
  test("tolerates a source that is unreachable for one run", () => {
    const { counts, failing } = trackUnreachable({}, ["Dicle Üniversitesi"], ["Dicle Üniversitesi", "biletix"]);
    assert.deepEqual(counts, { "Dicle Üniversitesi": 1 });
    assert.deepEqual(failing, []);
  });

  test("fails once a source has been unreachable for too many runs in a row", () => {
    const before = { "Dicle Üniversitesi": UNREACHABLE_RUNS_BEFORE_FAILURE - 1 };
    const { counts, failing } = trackUnreachable(before, ["Dicle Üniversitesi"], ["Dicle Üniversitesi"]);
    assert.deepEqual(counts, { "Dicle Üniversitesi": UNREACHABLE_RUNS_BEFORE_FAILURE });
    assert.deepEqual(failing, ["Dicle Üniversitesi"]);
  });

  // 2026-12-15 to 16: the university stayed away and every run sent the same email.
  test("after the first failure, fails again only at each reminder", () => {
    const failingRuns: number[] = [];
    let counts: Record<string, number> = {};
    for (let run = 1; run <= UNREACHABLE_RUNS_BEFORE_FAILURE + UNREACHABLE_REMINDER_EVERY_RUNS; run++) {
      const result = trackUnreachable(counts, ["Dicle Üniversitesi"], ["Dicle Üniversitesi"]);
      counts = result.counts;
      if (result.failing.length > 0) failingRuns.push(run);
    }
    assert.deepEqual(failingRuns, [
      UNREACHABLE_RUNS_BEFORE_FAILURE,
      UNREACHABLE_RUNS_BEFORE_FAILURE + UNREACHABLE_REMINDER_EVERY_RUNS,
    ]);
  });

  test("forgets a source's count as soon as it answers again", () => {
    const { counts } = trackUnreachable({ "Dicle Üniversitesi": 2, biletix: 1 }, ["biletix"], [
      "Dicle Üniversitesi",
      "biletix",
    ]);
    assert.deepEqual(counts, { biletix: 2 });
  });

  test("drops sources that are no longer registered", () => {
    assert.deepEqual(trackUnreachable({ "eski kaynak": 3 }, [], ["biletix"]).counts, {});
  });
});

describe("countedWhenUnreachable", () => {
  const SOURCES = [{ name: "biletix.com" }, { name: "Dicle Üniversitesi", readElsewhere: true }];

  test("counts every source but the ones another machine reads as well", () => {
    assert.deepEqual(countedWhenUnreachable(SOURCES), ["biletix.com"]);
  });

  // The university answers only from inside the country and is read from
  // there every day. Until 2026-12-30 the runner's own failure to reach it
  // still failed a run a week, for an outage nobody could do anything about.
  test("so a source read elsewhere never fails a run, however long it stays away", () => {
    let counts: Record<string, number> = { "Dicle Üniversitesi": 39 };
    for (let run = 0; run < UNREACHABLE_RUNS_BEFORE_FAILURE + 2 * UNREACHABLE_REMINDER_EVERY_RUNS; run++) {
      const result = trackUnreachable(counts, ["Dicle Üniversitesi"], countedWhenUnreachable(SOURCES));
      assert.deepEqual(result.failing, []);
      counts = result.counts;
    }
    assert.deepEqual(counts, {});
  });
});

describe("judgedSources", () => {
  // Which sources' silence about a stored event means the event is gone:
  // see lib/withdrawn.ts.
  const ran = (over: Partial<Parameters<typeof judgedSources>[0][number]> = {}) => ({
    name: "biletinial.com",
    judged: { hosts: ["biletinial.com"], everySession: true, wholeListing: true },
    minExpected: 10,
    answered: true,
    summary: summary("biletinial.com (Diyarbakır)", 80),
    ...over,
  });

  test("judges a source that answered in full", () => {
    assert.deepEqual(judgedSources([ran()]), [
      { name: "biletinial.com", hosts: ["biletinial.com"], everySession: true, wholeListing: true },
    ]);
  });

  test("does not judge a source that crashed or could not be reached", () => {
    assert.deepEqual(judgedSources([ran({ answered: false })]), []);
  });

  test("does not judge a source that failed to store some of its events", () => {
    // Those rows were not written, and would look as if they were gone.
    assert.deepEqual(judgedSources([ran({ summary: { ...summary("biletinial", 80), upserted: 78, errors: 2 } })]), []);
  });

  test("does not judge a source that came back empty or short", () => {
    assert.deepEqual(judgedSources([ran({ summary: summary("biletinial", 4) })]), []);
    assert.deepEqual(judgedSources([ran({ minExpected: 0, summary: summary("belediye", 0) })]), []);
  });

  test("does not judge a source that stored nothing, as a run without a database does", () => {
    assert.deepEqual(judgedSources([ran({ summary: { ...summary("biletinial", 80), upserted: 0 } })]), []);
  });

  test("does not judge a source that is not registered to be judged", () => {
    // One whose listing is cut short, or that writes its rows itself.
    assert.deepEqual(
      judgedSources([
        ran({ judged: undefined }),
        ran({ judged: { hosts: [], everySession: true, wholeListing: true } }),
      ]),
      [],
    );
  });

  test("passes on how much of the source a run reads", () => {
    const [biletix, bubilet] = judgedSources([
      ran({
        name: "biletix.com",
        judged: { hosts: ["biletix.com"], everySession: false, wholeListing: true },
        minExpected: 5,
      }),
      ran({
        name: "bubilet.com.tr",
        judged: { hosts: ["bubilet.com.tr"], everySession: true, wholeListing: false },
      }),
    ]);
    assert.deepEqual(biletix, {
      name: "biletix.com",
      hosts: ["biletix.com"],
      everySession: false,
      wholeListing: true,
    });
    assert.deepEqual(bubilet, {
      name: "bubilet.com.tr",
      hosts: ["bubilet.com.tr"],
      everySession: true,
      wholeListing: false,
    });
  });

  test("keeps the sources it judges in the order they ran", () => {
    const judged = judgedSources([
      ran(),
      ran({ name: "Dicle Üniversitesi", judged: undefined, minExpected: 0, answered: false }),
      ran({
        name: "biletix.com",
        judged: { hosts: ["biletix.com"], everySession: false, wholeListing: true },
        minExpected: 5,
        summary: summary("biletix", 12),
      }),
    ]);
    assert.deepEqual(judged.map((source) => source.name), ["biletinial.com", "biletix.com"]);
  });
});

describe("parseScrapeState", () => {
  // The small file the workflow carries from one run to the next.
  test("reads both parts of the state", () => {
    const state = parseScrapeState(
      JSON.stringify({
        unreachable: { "Dicle Üniversitesi": 28 },
        withdrawnSince: { "1232ce21-8e83-4f7d-931a-d6a79a1134db": "2026-12-25T21:00:00.000Z" },
      }),
    );

    assert.deepEqual(state, {
      unreachable: { "Dicle Üniversitesi": 28 },
      withdrawnSince: { "1232ce21-8e83-4f7d-931a-d6a79a1134db": "2026-12-25T21:00:00.000Z" },
    });
  });

  test("reads the file an older run left, which held the unreachable counts alone", () => {
    // Otherwise a source that has been away for weeks would start at zero,
    // and its weekly reminder with it.
    assert.deepEqual(parseScrapeState('{"Dicle Üniversitesi":28}'), {
      unreachable: { "Dicle Üniversitesi": 28 },
      withdrawnSince: {},
    });
  });

  test("starts empty without a file, or from one it cannot read", () => {
    const empty = { unreachable: {}, withdrawnSince: {} };
    for (const text of [undefined, "", "not json", "null", "[1,2]", '"text"']) {
      assert.deepEqual(parseScrapeState(text), empty);
    }
  });

  test("drops what is not a count or a time", () => {
    const state = parseScrapeState(
      JSON.stringify({
        unreachable: { biletix: 2, belediye: "often" },
        withdrawnSince: { "an-event": "2026-12-25T21:00:00.000Z", "another-event": 6 },
      }),
    );

    assert.deepEqual(state, {
      unreachable: { biletix: 2 },
      withdrawnSince: { "an-event": "2026-12-25T21:00:00.000Z" },
    });
  });
});

describe("namedEventIds", () => {
  const A = "1232ce21-8e83-4f7d-931a-d6a79a1134db";
  const B = "ffbff7af-a194-427d-9f68-29106f799ba9";

  test("reads the events named for removal, however they are separated", () => {
    assert.deepEqual(namedEventIds(`${A}, ${B}`), { ids: new Set([A, B]), ignored: [] });
    assert.deepEqual(namedEventIds(` ${A}\n${B} `).ids, new Set([A, B]));
  });

  test("reads an id whatever its case, as the database writes it", () => {
    assert.deepEqual(namedEventIds(A.toUpperCase()).ids, new Set([A]));
  });

  test("sets aside whatever is not an event id", () => {
    assert.deepEqual(namedEventIds(`${A}, all, 1232ce21`), { ids: new Set([A]), ignored: ["all", "1232ce21"] });
  });

  test("names nothing when nothing is given", () => {
    for (const input of [undefined, "", "  ", ","]) {
      assert.deepEqual(namedEventIds(input), { ids: new Set(), ignored: [] });
    }
  });
});

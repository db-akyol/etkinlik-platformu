/**
 * run-all.ts — runs every ACTIVE scraper in sequence and prints a summary.
 *
 * "Active" means: a real parser module (exports `run(): Promise<ScrapeRunResult>`)
 * that has been explicitly added to the `PARSERS` list below. Nothing is ever
 * picked up automatically — a new parser only runs once it's imported and
 * listed here.
 *
 * This is what both `npm run scrape` (local/manual) and the GitHub Actions
 * cron (.github/workflows/scrape.yml, twice daily) invoke.
 *
 * --- Scraping ethics (docs/plan.md "Önemli Uyarılar") ----------------------
 *   - Respect each source's robots.txt and terms of use before adding it here.
 *   - Don't hammer sources: parsers run in sequence (not parallel) on purpose,
 *     and the cron is capped at twice a day — do not lower that interval or
 *     parallelize requests to a single source without a real reason.
 *   - Prefer an official API/RSS/JSON feed over HTML scraping when a source
 *     offers one.
 *   - Always populate `source_url` on every scraped event so we can attribute
 *     back to the origin (also enforced by `ScrapedEventInput` being
 *     non-optional on `source_url` — see lib/types.ts).
 * -----------------------------------------------------------------------------
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { run as runBiletinial } from "./biletinial";
import { run as runAmedsporTff } from "./amedspor-tff";
import { run as runBiletix } from "./biletix";
import { run as runBubilet } from "./bubilet";
import { run as runDicleUniversitesi } from "./dicle-universitesi";
import { run as runDiyarbakirBelediye } from "./diyarbakir-belediye";
import { isEventId } from "../../lib/event-id";
import { formatEventDateTime } from "../../lib/format-event";
import { SourceUnreachableError } from "./lib/fetch-retry";
import { removeEvents } from "./lib/remove-events";
import { getSupabaseAdmin, MissingSupabaseConfigError, type SupabaseAdminClient } from "./lib/supabase-admin";
import type { ScrapeRunResult } from "./lib/types";
import { listedSourceUrls, writtenEventIds } from "./lib/upsert-event";
import {
  findWithdrawn,
  HOURS_MISSING_BEFORE_REMOVAL,
  planRemoval,
  type JudgedSource,
  type StoredEvent,
  type WithdrawnReport,
} from "./lib/withdrawn";

type Parser = () => Promise<ScrapeRunResult>;

interface RegisteredParser {
  /** Shown in the summary when the parser crashes before naming itself. */
  name: string;
  run: Parser;
  /**
   * Fewer events than this means something is wrong, even though nothing
   * threw. A parser whose source quietly changes its page structure returns
   * `found=0 upserted=0 errors=0` — a clean, green, completely silent
   * failure, which is exactly how biletinial's broken enrichment went
   * unnoticed. This turns that into a red run.
   *
   * Set it LOW — low enough that normal quiet weeks never trip it, since a
   * threshold that cries wolf gets ignored and is worse than none. The job
   * is to catch "this source has stopped working entirely", not to track
   * how busy the city is. Observed counts as of 2026-09-15: biletinial 85,
   * biletix 32.
   */
  minExpected: number;
  /**
   * Set this to let the source's silence count: an upcoming event stored
   * from one of its `hosts` that it lists no more is reported after the
   * run, and in time removed (lib/withdrawn.ts).
   *
   * Only for a source that stores every row through upsertScrapedEvent.
   * `everySession` says whether every session of an event is read
   * (biletinial.com, bubilet.com.tr) or one date for each event
   * (biletix.com): only in the first case is a session reported that has
   * gone from an event still listed. `wholeListing` says whether a run that
   * went well is sure to have seen every event the source lists
   * (biletinial.com, biletix.com: a page that fails stops the run) or part
   * of the listing can be missing from it (bubilet.com.tr): only in the
   * first case is an event reported whose page was not listed at all.
   *
   * Leave it out when the listing is cut short by design (the
   * municipality's page shows its latest entries only), when the parser
   * updates its rows itself (the match scraper), or when the source is read
   * somewhere else (the university, from the project owner's machine).
   */
  judged?: { hosts: string[]; everySession: boolean; wholeListing: boolean };
  /**
   * Set when another machine reads this source as well, so that not
   * reaching it from here loses nothing: the run says so in its log, and
   * neither counts it nor, in time, fails for it (countedWhenUnreachable).
   * Take it away when that other machine stops.
   */
  readElsewhere?: boolean;
}

const PARSERS: RegisteredParser[] = [
  {
    name: "biletinial.com",
    run: runBiletinial,
    minExpected: 10,
    judged: { hosts: ["biletinial.com"], everySession: true, wholeListing: true },
  },
  {
    name: "biletix.com",
    run: runBiletix,
    minExpected: 5,
    judged: { hosts: ["biletix.com"], everySession: false, wholeListing: true },
  },
  // Zero, on purpose: this source genuinely has nothing upcoming much of
  // the time (verified 2026-09-15 — 20 events listed, all of them months
  // past). Its own log line says which of the two situations produced a
  // zero, since only it can tell them apart.
  // Keep it after biletinial.com, which sells the city theatre's plays: its
  // own page has no tickets, and it leaves the link of a show a seller has
  // listed earlier in the run (DETAILS_ONLY_HOSTS in lib/upsert-event.ts).
  { name: "Diyarbakır Büyükşehir Belediyesi", run: runDiyarbakirBelediye, minExpected: 0 },
  // Observed 2026-09-16: 59 unique events across the 4 category tags
  // fetched at the time (43 Konser, 15 Tiyatro, 1 Atölye, 0 Spor that day;
  // every category its city page offers is asked for since 2026-12-30) —
  // set well below that so an ordinarily-quiet Spor/Atölye day doesn't trip
  // this, but a changed response still does. The source turning the whole
  // listing away (HTTP 403 from its bot protection, every run from
  // 2026-12-26) is not this: bubilet.ts raises that as the source being
  // unreachable, to be counted like any other.
  // Every date of an event is read, so a session gone from an event that is
  // still listed counts. An event that was not listed does not: a category
  // the source refuses is skipped and the rest stored, so a run that went
  // well may have read part of the listing only.
  {
    name: "bubilet.com.tr",
    run: runBubilet,
    minExpected: 10,
    judged: { hosts: ["bubilet.com.tr"], everySession: true, wholeListing: false },
  },
  // Zero: between seasons, and in weeks where TFF hasn't dated the next
  // home match yet, nothing upcoming is a correct result.
  { name: "tff.org (Amedspor maçları)", run: runAmedsporTff, minExpected: 0 },
  // Zero: outside term time the university lists little, and only
  // activities with a stated hour are kept. Its server answers only from
  // inside the country: a daily task on the project owner's computer reads
  // it (docs/session-handoff.md), and the run here keeps trying in case
  // that changes.
  { name: "Dicle Üniversitesi", run: runDicleUniversitesi, minExpected: 0, readElsewhere: true },
];

/**
 * Returns a human-readable complaint for every source that came back
 * suspiciously empty. Split out from `main` so it can be unit-tested.
 */
export function findSilentFailures(
  results: { summary: ScrapeRunResult; minExpected: number }[],
): string[] {
  return results
    .filter(({ summary, minExpected }) => minExpected > 0 && summary.found < minExpected)
    .map(
      ({ summary, minExpected }) =>
        `${summary.source}: found only ${summary.found} event(s), expected at least ` +
        `${minExpected}. The source's page structure may have changed — check this ` +
        `parser against the live site.`,
    );
}

/**
 * The sources whose silence about a stored event means something: those
 * that name their hosts, answered, were not short of events and stored
 * every one of them. A row a source failed to store was not written this
 * run, and would look exactly like one the source no longer lists.
 */
export function judgedSources(
  runs: {
    name: string;
    judged?: { hosts: string[]; everySession: boolean; wholeListing: boolean };
    minExpected: number;
    /** False when the parser crashed or the source could not be reached. */
    answered: boolean;
    summary: ScrapeRunResult;
  }[],
): JudgedSource[] {
  return runs.flatMap(({ name, judged, minExpected, answered, summary }) =>
    answered &&
    judged !== undefined &&
    judged.hosts.length > 0 &&
    summary.errors === 0 &&
    summary.found > 0 &&
    summary.found >= minExpected &&
    summary.upserted > 0
      ? [{ name, ...judged }]
      : [],
  );
}

/**
 * The event ids named by hand for removal (REMOVE_NOW: the `remove` input of
 * the workflow), separated by commas or spaces. Whatever is not an event id
 * is set aside, to be said back rather than silently dropped.
 */
export function namedEventIds(input: string | undefined): { ids: Set<string>; ignored: string[] } {
  const ids = new Set<string>();
  const ignored: string[] = [];
  for (const text of (input ?? "").split(/[\s,]+/).filter(Boolean)) {
    if (isEventId(text)) ids.add(text.toLowerCase());
    else ignored.push(text);
  }
  return { ids, ignored };
}

/**
 * Deals with the upcoming events no source lists any more: shows that were
 * moved to another day or cancelled, and are still on the site for the old
 * one.
 *
 * They are always reported, as a warning on the run. They are removed when
 * the run is told to (REMOVE_WITHDRAWN=true, set in the workflow) and two
 * runs far enough apart have both missed them, or at once when named by
 * hand (REMOVE_NOW) and missed by this run too: see planRemoval.
 *
 * `since` is when each event the previous run reported was first missed.
 * Hands back the same for the next run, and whether a removal failed.
 */
async function handleWithdrawn(
  judged: JudgedSource[],
  since: Record<string, string>,
): Promise<{ since: Record<string, string>; failed: boolean }> {
  const automatic = process.env.REMOVE_WITHDRAWN === "true";
  const named = namedEventIds(process.env.REMOVE_NOW);
  for (const text of named.ignored) console.warn(`Not an event id, so nothing was removed for it: "${text}"`);

  const nothingJudged = { since: {}, failed: false };
  if (judged.length === 0) {
    if (named.ids.size > 0) {
      console.log("::warning::No source could be judged this run, so none of the named events was removed.");
    }
    return nothingJudged;
  }

  let supabase: SupabaseAdminClient;
  let stored: StoredEvent[];
  const now = new Date();
  try {
    supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("events")
      .select("id, title, start_at, source_url")
      .eq("source_type", "scraped")
      .eq("status", "approved")
      .gt("start_at", now.toISOString())
      .returns<StoredEvent[]>();
    if (error) throw error;
    stored = data ?? [];
  } catch (err) {
    // A run without a database stored nothing, so there is nothing to compare.
    if (!(err instanceof MissingSupabaseConfigError)) {
      console.warn("Could not check for events that are no longer listed:", err);
    }
    return nothingJudged;
  }

  const { withdrawn, doubted } = findWithdrawn(
    stored,
    { eventIds: writtenEventIds(), sourceUrls: listedSourceUrls() },
    judged,
    now,
  );
  const plan = planRemoval(withdrawn, since, now, { automatic, named: named.ids });

  let removed = new Set<string>();
  let failed = false;
  if (plan.remove.length > 0) {
    const result = await removeEvents(
      supabase,
      plan.remove.map(({ event }) => event.id),
      now,
    );
    if ("error" in result) {
      failed = true;
      console.error("Could not remove the events that are no longer listed:", result.error);
    } else {
      removed = new Set(result.removed);
    }
  }

  const lineFor = ({ source, event }: WithdrawnReport["withdrawn"][number]) =>
    `  ${source}: "${event.title}", ${formatEventDateTime(event.start_at)} (${event.id}) ${event.source_url}`;
  const gone = withdrawn.filter(({ event }) => removed.has(event.id));
  const left = withdrawn.filter(({ event }) => !removed.has(event.id));

  if (gone.length > 0) {
    console.log("\n=== Removed: no longer listed by their source ===");
    for (const item of gone) console.log(lineFor(item));
    console.log(
      `::notice::Removed ${gone.length} upcoming event(s) that their source no longer lists (moved or cancelled).`,
    );
  }
  if (left.length > 0) {
    console.log("\n=== No longer listed by their source ===");
    for (const item of left) console.log(lineFor(item));
    console.log(
      `::warning::${left.length} upcoming event(s) are still on the site but no longer listed by their ` +
        `source (moved or cancelled). ` +
        (automatic
          ? `Each is removed once a later run, at least ${HOURS_MISSING_BEFORE_REMOVAL} hours after the ` +
            `first that missed it, misses it too. `
          : "") +
        `See "No longer listed by their source" in the log.`,
    );
  }
  for (const { source, missing, stored: of } of doubted) {
    console.log(
      `::warning::${source} did not list ${missing} of its ${of} stored upcoming events this run. ` +
        `That is too many to believe, so none of them is reported as gone.`,
    );
  }
  const refused = [...named.ids].filter((id) => !removed.has(id));
  if (refused.length > 0 && !failed) {
    console.log(
      `::warning::Not removed, because this run did not find them gone (still listed, already ` +
        `removed, or from a source that was not judged): ${refused.join(", ")}`,
    );
  }

  // What is gone needs no count; the rest keep theirs for the next run.
  const next = Object.fromEntries(Object.entries(plan.since).filter(([id]) => !removed.has(id)));
  return { since: next, failed };
}

/**
 * How many runs in a row a source may be unreachable before the run fails.
 * At two runs a day this is two days: a server that misses one run is noise
 * (a red run and an email for nothing), one that stays away is a real
 * problem.
 */
export const UNREACHABLE_RUNS_BEFORE_FAILURE = 4;

/**
 * After that first failure, how many runs until the next one: a week. Every
 * run in between would only repeat the same email, and bury a new problem
 * among the repeats.
 */
export const UNREACHABLE_REMINDER_EVERY_RUNS = 14;

/**
 * Updates the per-source count of consecutive unreachable runs. `failing`
 * lists the sources to fail this run for: those that reached the limit just
 * now, then again at every reminder. A source that answered this run, or is
 * no longer registered, loses its count.
 */
export function trackUnreachable(
  previous: Record<string, number>,
  unreachableNow: string[],
  registered: string[],
): { counts: Record<string, number>; failing: string[] } {
  const counts: Record<string, number> = {};
  for (const name of unreachableNow) {
    if (registered.includes(name)) counts[name] = (previous[name] ?? 0) + 1;
  }
  const failing = Object.keys(counts).filter((name) => {
    const past = counts[name] - UNREACHABLE_RUNS_BEFORE_FAILURE;
    return past >= 0 && past % UNREACHABLE_REMINDER_EVERY_RUNS === 0;
  });
  return { counts, failing };
}

/**
 * The sources whose unreachable runs are counted, and in time fail a run:
 * every one but those another machine reads as well.
 */
export function countedWhenUnreachable(parsers: { name: string; readElsewhere?: boolean }[]): string[] {
  return parsers.filter((parser) => !parser.readElsewhere).map((parser) => parser.name);
}

/** What one run leaves for the next. */
export interface ScrapeState {
  /** How many runs in a row each source has been unreachable, by name. */
  unreachable: Record<string, number>;
  /** When each event that is no longer listed was first missed, by id. */
  withdrawnSince: Record<string, string>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function entriesOf<T>(value: unknown, keep: (entry: unknown) => entry is T): Record<string, T> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(Object.entries(value).filter((pair): pair is [string, T] => keep(pair[1])));
}

/**
 * Reads the state out of the text of its file. Anything missing or
 * unreadable is an empty state: a count that starts over only delays a
 * warning or a removal.
 */
export function parseScrapeState(text: string | undefined): ScrapeState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text ?? "");
  } catch {
    parsed = null;
  }
  if (!isRecord(parsed)) return { unreachable: {}, withdrawnSince: {} };

  // Until the events that are no longer listed were tracked as well, the
  // file was the unreachable counts and nothing else.
  const current = isRecord(parsed.unreachable) || isRecord(parsed.withdrawnSince);
  return {
    unreachable: entriesOf(current ? parsed.unreachable : parsed, (entry) => typeof entry === "number"),
    withdrawnSince: entriesOf(current ? parsed.withdrawnSince : null, (entry) => typeof entry === "string"),
  };
}

/**
 * The state lives in a small JSON file the workflow carries from run to run
 * (SCRAPE_STATE_FILE, see .github/workflows/scrape.yml). Without one — a
 * local run — every run starts from nothing, and so never removes an event
 * on its own: that takes two runs.
 */
function readScrapeState(file: string | undefined): ScrapeState {
  if (!file) return parseScrapeState(undefined);
  try {
    return parseScrapeState(readFileSync(file, "utf8"));
  } catch {
    return parseScrapeState(undefined);
  }
}

async function main() {
  console.log(`Running ${PARSERS.length} scraper(s)...\n`);

  const results: { summary: ScrapeRunResult; minExpected: number }[] = [];
  const unreachable: string[] = [];
  // The parsers that returned a summary of their own, for handleWithdrawn.
  const answered = new Set<RegisteredParser>();

  for (const parser of PARSERS) {
    try {
      const summary = await parser.run();
      results.push({ summary, minExpected: parser.minExpected });
      answered.add(parser);
    } catch (err) {
      // A parser throwing entirely (e.g. the target site is down, or the
      // page structure changed enough that waitForSelector times out) should
      // not stop the remaining parsers from running.
      if (err instanceof SourceUnreachableError) {
        // Not an error yet: see UNREACHABLE_RUNS_BEFORE_FAILURE.
        console.warn(`Source unreachable (${parser.name}): ${err.message}`);
        unreachable.push(parser.name);
        results.push({
          summary: { source: `${parser.name} (unreachable)`, found: 0, upserted: 0, errors: 0 },
          // Nothing was read, so "suspiciously empty" does not apply.
          minExpected: 0,
        });
        console.log("");
        continue;
      }
      console.error(`Parser crashed (${parser.name}):`, err);
      results.push({
        summary: {
          // Every parser exports its function as `run`, so `parser.run.name`
          // printed "run" here for whichever source had crashed.
          source: `${parser.name} (crashed)`,
          found: 0,
          upserted: 0,
          errors: 1,
        },
        minExpected: parser.minExpected,
      });
    }
    console.log(""); // spacer between parsers' log output
  }

  console.log("=== Scrape summary ===");
  for (const { summary: s } of results) {
    console.log(
      `  ${s.source}: found=${s.found} upserted=${s.upserted} errors=${s.errors}`,
    );
  }

  const stateFile = process.env.SCRAPE_STATE_FILE;
  const state = readScrapeState(stateFile);

  // One result per parser, in the order they ran.
  const withdrawn = await handleWithdrawn(
    judgedSources(
      PARSERS.map((parser, i) => ({
        name: parser.name,
        judged: parser.judged,
        minExpected: parser.minExpected,
        answered: answered.has(parser),
        summary: results[i].summary,
      })),
    ),
    state.withdrawnSince,
  );

  const totalErrors = results.reduce((sum, r) => sum + r.summary.errors, 0);
  const silentFailures = findSilentFailures(results);

  if (silentFailures.length > 0) {
    console.error("\n=== Suspiciously empty sources ===");
    for (const problem of silentFailures) console.error(`  ${problem}`);
  }

  const { counts, failing } = trackUnreachable(state.unreachable, unreachable, countedWhenUnreachable(PARSERS));
  if (stateFile) {
    const next: ScrapeState = { unreachable: counts, withdrawnSince: withdrawn.since };
    writeFileSync(stateFile, JSON.stringify(next));
  }
  for (const name of unreachable) {
    if (counts[name] === undefined) {
      console.log(`${name} could not be reached from here. Another machine reads it as well, so it is not counted.`);
      continue;
    }
    // ::warning:: shows on the run's summary page without failing it.
    console.log(
      `::warning::${name} could not be reached, ${counts[name]} run(s) in a row.`,
    );
  }
  if (failing.length > 0) {
    console.error(`\nUnreachable for ${UNREACHABLE_RUNS_BEFORE_FAILURE}+ runs in a row: ${failing.join(", ")}`);
  }

  if (totalErrors > 0 || silentFailures.length > 0 || failing.length > 0 || withdrawn.failed) {
    if (totalErrors > 0) {
      console.log(`\n${totalErrors} total error(s) across all parsers.`);
    }
    if (withdrawn.failed) {
      console.log("\nThe events that are no longer listed could not be removed.");
    }
    process.exit(1);
  }

  console.log("\nAll parsers completed without errors.");
}

// Only run when invoked directly — importing this module (e.g. from
// run-all.test.ts) must not kick off a full scrape.
const isMain =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) main();

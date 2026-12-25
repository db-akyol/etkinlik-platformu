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
import { formatEventDateTime } from "../../lib/format-event";
import { SourceUnreachableError } from "./lib/fetch-retry";
import { getSupabaseAdmin, MissingSupabaseConfigError } from "./lib/supabase-admin";
import type { ScrapeRunResult } from "./lib/types";
import { listedSourceUrls, writtenEventIds } from "./lib/upsert-event";
import { findWithdrawn, type JudgedSource, type StoredEvent } from "./lib/withdrawn";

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
   * run (lib/withdrawn.ts).
   *
   * Only for a source whose run reads its whole listing, fails loudly when
   * part of it cannot be read, and stores every row through
   * upsertScrapedEvent. `everySession` says whether that listing has an
   * entry for every session (biletinial.com) or the scraper stores one date
   * for each event (biletix.com); in the second case only an event that has
   * left the listing altogether is reported.
   *
   * Leave it out when the listing is cut short (the municipality's page
   * shows its latest entries only), when the parser updates its rows itself
   * (the match scraper), or when the source is read somewhere else (the
   * university, from the project owner's machine).
   */
  judged?: { hosts: string[]; everySession: boolean };
}

const PARSERS: RegisteredParser[] = [
  {
    name: "biletinial.com",
    run: runBiletinial,
    minExpected: 10,
    judged: { hosts: ["biletinial.com"], everySession: true },
  },
  {
    name: "biletix.com",
    run: runBiletix,
    minExpected: 5,
    judged: { hosts: ["biletix.com"], everySession: false },
  },
  // Zero, on purpose: this source genuinely has nothing upcoming much of
  // the time (verified 2026-09-15 — 20 events listed, all of them months
  // past). Its own log line says which of the two situations produced a
  // zero, since only it can tell them apart.
  { name: "Diyarbakır Büyükşehir Belediyesi", run: runDiyarbakirBelediye, minExpected: 0 },
  // Observed 2026-09-16: 59 unique events across the 4 category tags
  // bubilet.ts fetches (43 Konser, 15 Tiyatro, 1 Atölye, 0 Spor that day) —
  // set well below that so an ordinarily-quiet Spor/Atölye day doesn't trip
  // this, but a Cloudflare-bypass or page-structure break still does.
  // Not judged yet: bubilet_fetch.py skips a category it cannot fetch and
  // carries on, so a run that looks whole may have missed part of the
  // listing. Once it says so, this can be judged the way biletix.com is (it
  // too stores one date for each event).
  { name: "bubilet.com.tr", run: runBubilet, minExpected: 10 },
  // Zero: between seasons, and in weeks where TFF hasn't dated the next
  // home match yet, nothing upcoming is a correct result.
  { name: "tff.org (Amedspor maçları)", run: runAmedsporTff, minExpected: 0 },
  // Zero: outside term time the university lists little, and only
  // activities with a stated hour are kept.
  { name: "Dicle Üniversitesi", run: runDicleUniversitesi, minExpected: 0 },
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
    judged?: { hosts: string[]; everySession: boolean };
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
 * Says which upcoming events no source lists any more: shows that were
 * moved to another day or cancelled, and are still on the site for the old
 * one. A report only, as warnings on the run: no row is changed here, and
 * the run does not fail for it.
 */
async function reportWithdrawn(judged: JudgedSource[]): Promise<void> {
  if (judged.length === 0) return;

  let stored: StoredEvent[];
  try {
    const { data, error } = await getSupabaseAdmin()
      .from("events")
      .select("id, title, start_at, source_url")
      .eq("source_type", "scraped")
      .eq("status", "approved")
      .gt("start_at", new Date().toISOString())
      .returns<StoredEvent[]>();
    if (error) throw error;
    stored = data ?? [];
  } catch (err) {
    // A run without a database stored nothing, so there is nothing to compare.
    if (!(err instanceof MissingSupabaseConfigError)) {
      console.warn("Could not check for events that are no longer listed:", err);
    }
    return;
  }

  const { withdrawn, doubted } = findWithdrawn(
    stored,
    { eventIds: writtenEventIds(), sourceUrls: listedSourceUrls() },
    judged,
  );

  if (withdrawn.length > 0) {
    console.log("\n=== No longer listed by their source ===");
    for (const { source, event } of withdrawn) {
      console.log(
        `  ${source}: "${event.title}", ${formatEventDateTime(event.start_at)} (${event.id}) ${event.source_url}`,
      );
    }
    console.log(
      `::warning::${withdrawn.length} upcoming event(s) are still on the site but no longer listed by ` +
        `their source (moved or cancelled). See "No longer listed by their source" in the log.`,
    );
  }
  for (const { source, missing, stored: of } of doubted) {
    console.log(
      `::warning::${source} did not list ${missing} of its ${of} stored upcoming events this run. ` +
        `That is too many to believe, so none of them is reported as gone.`,
    );
  }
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
 * The counts live in a small JSON file the workflow carries from run to run
 * (SCRAPE_STATE_FILE, see .github/workflows/scrape.yml). Without one — a
 * local run — every run starts from zero.
 */
function readUnreachableCounts(file: string | undefined): Record<string, number> {
  if (!file) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}

async function main() {
  console.log(`Running ${PARSERS.length} scraper(s)...\n`);

  const results: { summary: ScrapeRunResult; minExpected: number }[] = [];
  const unreachable: string[] = [];
  // The parsers that returned a summary of their own, for reportWithdrawn.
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

  // One result per parser, in the order they ran.
  await reportWithdrawn(
    judgedSources(
      PARSERS.map((parser, i) => ({
        name: parser.name,
        judged: parser.judged,
        minExpected: parser.minExpected,
        answered: answered.has(parser),
        summary: results[i].summary,
      })),
    ),
  );

  const totalErrors = results.reduce((sum, r) => sum + r.summary.errors, 0);
  const silentFailures = findSilentFailures(results);

  if (silentFailures.length > 0) {
    console.error("\n=== Suspiciously empty sources ===");
    for (const problem of silentFailures) console.error(`  ${problem}`);
  }

  const stateFile = process.env.SCRAPE_STATE_FILE;
  const { counts, failing } = trackUnreachable(
    readUnreachableCounts(stateFile),
    unreachable,
    PARSERS.map((parser) => parser.name),
  );
  if (stateFile) writeFileSync(stateFile, JSON.stringify(counts));
  for (const name of unreachable) {
    // ::warning:: shows on the run's summary page without failing it.
    console.log(
      `::warning::${name} could not be reached, ${counts[name]} run(s) in a row.`,
    );
  }
  if (failing.length > 0) {
    console.error(`\nUnreachable for ${UNREACHABLE_RUNS_BEFORE_FAILURE}+ runs in a row: ${failing.join(", ")}`);
  }

  if (totalErrors > 0 || silentFailures.length > 0 || failing.length > 0) {
    if (totalErrors > 0) {
      console.log(`\n${totalErrors} total error(s) across all parsers.`);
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

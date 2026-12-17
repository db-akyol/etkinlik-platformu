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
import { SourceUnreachableError } from "./lib/fetch-retry";
import type { ScrapeRunResult } from "./lib/types";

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
}

const PARSERS: RegisteredParser[] = [
  { name: "biletinial.com", run: runBiletinial, minExpected: 10 },
  { name: "biletix.com", run: runBiletix, minExpected: 5 },
  // Zero, on purpose: this source genuinely has nothing upcoming much of
  // the time (verified 2026-09-15 — 20 events listed, all of them months
  // past). Its own log line says which of the two situations produced a
  // zero, since only it can tell them apart.
  { name: "Diyarbakır Büyükşehir Belediyesi", run: runDiyarbakirBelediye, minExpected: 0 },
  // Observed 2026-09-16: 59 unique events across the 4 category tags
  // bubilet.ts fetches (43 Konser, 15 Tiyatro, 1 Atölye, 0 Spor that day) —
  // set well below that so an ordinarily-quiet Spor/Atölye day doesn't trip
  // this, but a Cloudflare-bypass or page-structure break still does.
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

  for (const parser of PARSERS) {
    try {
      const summary = await parser.run();
      results.push({ summary, minExpected: parser.minExpected });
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

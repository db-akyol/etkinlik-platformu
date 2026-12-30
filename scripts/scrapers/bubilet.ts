/**
 * bubilet.ts — parser for bubilet.com.tr's Diyarbakır listings.
 *
 * Unlike every other parser here, the actual HTTP fetching does NOT happen
 * in this file: bubilet.com.tr sits behind a Cloudflare bot-challenge that
 * blocks plain `fetch()` requests, so a separate Python script
 * (`bubilet_fetch.py`, using `cloudscraper`) does that part as a subprocess.
 * This is a deliberate, explicit exception to this project's normal "don't
 * build around a source's bot protection" rule — see that file's header and
 * docs/session-handoff.md for why.
 *
 * This file's job starts once the raw JSON exists: map it to
 * `ScrapedEventInput`, then run it through the exact same
 * normalize/resolve/upsert pipeline every other parser uses. The dedup
 * story is therefore identical to any other source: (title, start_at) —
 * see lib/upsert-event.ts. That does NOT catch the same real event worded
 * differently across sources (e.g. bubilet's "Dedublüman Konseri" vs
 * another source's "Dedublüman") — a known, pre-existing limitation, not
 * something specific to this parser.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { SourceUnreachableError } from "./lib/fetch-retry";
import { getSupabaseAdmin, MissingSupabaseConfigError } from "./lib/supabase-admin";
import { getDiyarbakirCityId, resolveCategoryId, resolveVenueId } from "./lib/resolve-refs";
import { upsertScrapedEvent } from "./lib/upsert-event";
import { normalizeText, formatPriceTL } from "./lib/normalize";
import type { ScrapedEventInput, ScrapeRunResult } from "./lib/types";

const SOURCE_NAME = "bubilet.com.tr";
const FETCH_SCRIPT = fileURLToPath(new URL("./bubilet_fetch.py", import.meta.url));

/** One event as bubilet_fetch.py writes it — see that file's `parse_item()`. */
export interface BubiletRawEvent {
  id: number;
  title: string | null;
  url: string;
  category_name: string;
  /** The first of `dates`. */
  date_iso: string | null;
  /** Every date the source lists for the event; absent in older output. */
  dates?: string[];
  venue: string | null;
  /** bubilet's own city id of each venue, where it gives one. */
  venue_city_ids?: (number | null)[];
  performers: string[];
  price: number | null;
  discounted_price: number | null;
  is_free: boolean;
  currency: string;
  image_url: string | null;
}

/** A category the source would not hand over, and the status it answered with. */
export interface BubiletRefusal {
  /** bubilet's own id of the category. */
  tag: number;
  category: string;
  status: number;
}

/** What bubilet_fetch.py writes to its output file. */
export interface BubiletFetchOutput {
  events: BubiletRawEvent[];
  refused: BubiletRefusal[];
}

/**
 * How a fetch that was turned away, in part or in whole, is to be taken;
 * null when every category came through.
 *
 * `nothingRead` is the source refusing all that could have held an event:
 * it was not read this run, which is another matter than reading it and
 * finding it empty (a changed response: findSilentFailures in run-all.ts).
 */
export function refusalOf(output: BubiletFetchOutput): { nothingRead: boolean; detail: string } | null {
  if (output.refused.length === 0) return null;
  return {
    nothingRead: output.events.length === 0,
    detail: output.refused.map(({ category, status }) => `${category}: HTTP ${status}`).join(", "),
  };
}

/**
 * Which Python command to try, and in what order. On a real install
 * `python3`/`python` are interchangeable, but on Windows *without* Python
 * installed, `python3.exe`/`python.exe` are often Microsoft Store "app
 * execution alias" stub trampolines rather than ENOENT — and spawning one
 * of those has been observed to crash the whole Node process on this
 * platform (a Windows-specific libuv `AssignProcessToJobObject` failure
 * that bypasses this file's own try/catch entirely), not just reject
 * cleanly like a normal missing binary would. Trying `python` first on
 * Windows dev machines (where it's the conventional name) avoids hitting
 * that stub via `python3`; CI (GitHub Actions' `ubuntu-latest`) has a real
 * `python3` and no such stub, so it stays first there.
 */
const PYTHON_CANDIDATES = process.platform === "win32" ? ["python", "python3"] : ["python3", "python"];

/**
 * Runs bubilet_fetch.py as a subprocess and returns its parsed output.
 */
async function fetchViaPython(): Promise<BubiletFetchOutput> {
  const dir = await mkdtemp(join(tmpdir(), "bubilet-"));
  const outputPath = join(dir, `${randomUUID()}.json`);

  try {
    let lastError: unknown;
    for (const pythonBin of PYTHON_CANDIDATES) {
      try {
        await runPython(pythonBin, outputPath);
        const raw = await readFile(outputPath, "utf-8");
        return JSON.parse(raw) as BubiletFetchOutput;
      } catch (err) {
        lastError = err;
      }
    }
    throw new Error(
      `[${SOURCE_NAME}] could not run bubilet_fetch.py with ${PYTHON_CANDIDATES.map((p) => `"${p}"`).join(" or ")}. ` +
        `Install Python 3 and run "pip install -r scripts/scrapers/requirements.txt". ` +
        `Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function runPython(pythonBin: string, outputPath: string): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(pythonBin, [FETCH_SCRIPT, outputPath], { stdio: ["ignore", "inherit", "inherit"] });

    child.on("error", reject); // e.g. ENOENT — this python binary doesn't exist

    child.on("close", (code) => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${pythonBin} ${FETCH_SCRIPT} exited with code ${code}`));
    });
  });
}

/**
 * From this amount on, what the source gives as a price is not one.
 *
 * Seen 2026-12-30: one event of the 58 listed, "Bayhan Konseri" on 9 April,
 * came with 99999 for both of its amounts, and the dearest of the other 57
 * cost 5000. What the figure stands for on the source's side is not said
 * (not on sale yet, sold out); printed as it comes, the concert would cost
 * "99.999 TL" here. It is taken for no price given, so the event is still
 * listed, and a price another seller wrote on the same row stays
 * (upsert-event.ts leaves what a source does not give).
 */
const NO_PRICE_FROM = 99_999;

/** Bubilet's price is a discountable numeric TL amount; `formatPriceTL`
 *  expects a bare number the same way every other parser's price does. */
function resolvePrice(item: BubiletRawEvent): string | null {
  if (item.is_free) return "Ücretsiz";
  const amount = item.discounted_price ?? item.price;
  return amount != null && amount < NO_PRICE_FROM ? formatPriceTL(amount) : null;
}

/** Diyarbakır, as bubilet numbers its cities (see bubilet_fetch.py). */
const DIYARBAKIR_CITY_ID = 21;

/**
 * The dates of `item` that can be taken for sessions in Diyarbakır, as UTC
 * instants in the source's order.
 *
 * Every date it lists, while none of its venues is in another city. An
 * event with a venue elsewhere may list that city's dates as well, and
 * nothing in the item says which date belongs to which venue, so only the
 * first is kept then.
 */
export function sessionDates(item: BubiletRawEvent): string[] {
  const elsewhere = (item.venue_city_ids ?? []).some((id) => id !== null && id !== DIYARBAKIR_CITY_ID);
  const given = item.dates && item.dates.length > 0 ? item.dates : item.date_iso ? [item.date_iso] : [];

  const instants: string[] = [];
  for (const date of elsewhere ? given.slice(0, 1) : given) {
    const at = new Date(date);
    if (Number.isNaN(at.getTime())) continue;
    const iso = at.toISOString();
    if (!instants.includes(iso)) instants.push(iso);
  }
  return instants;
}

/**
 * One event for each session of `item`: the same show, on each of its dates
 * (see `sessionDates`). bubilet's dates carry an explicit UTC offset
 * ("2026-09-18T18:00:00+00:00"), so unlike biletinial's they need no
 * Turkey-local assumption.
 */
export function itemToEvents(item: BubiletRawEvent): ScrapedEventInput[] {
  if (!item.title) return [];

  const title = normalizeText(item.title);
  const description =
    item.performers.length > 0 ? normalizeText(`Sanatçılar: ${item.performers.join(", ")}`) : null;
  const venueName = item.venue ? normalizeText(item.venue) : null;
  const price = resolvePrice(item);

  return sessionDates(item).map((startAt) => ({
    title,
    description,
    start_at: startAt,
    end_at: null, // bubilet's list endpoint gives no end time
    venue_name: venueName,
    category_name: item.category_name,
    price,
    source_url: item.url,
    image_url: item.image_url,
  }));
}

export async function run(): Promise<ScrapeRunResult> {
  console.log(`[${SOURCE_NAME}] fetching via bubilet_fetch.py...`);

  const output = await fetchViaPython();
  const refusal = refusalOf(output);
  if (refusal?.nothingRead) {
    // Not an empty listing, and not ours to get around: run-all.ts counts
    // the runs this lasts, as for a source that does not answer at all.
    throw new SourceUnreachableError(`[${SOURCE_NAME}] the source refused the listing (${refusal.detail}).`);
  }
  if (refusal) {
    console.log(
      `::warning::${SOURCE_NAME} refused part of its listing (${refusal.detail}). ` +
        `The events of those categories were not read this run.`,
    );
  }

  const rawItems = output.events;
  console.log(`[${SOURCE_NAME}] received ${rawItems.length} raw item(s).`);

  // Say which events list more than one date, and how many of those dates
  // are taken for sessions here, so that a run's log can be held against
  // the source's own pages.
  const withMoreDates = rawItems.filter((item) => (item.dates?.length ?? 0) > 1);
  console.log(`[${SOURCE_NAME}] ${withMoreDates.length} event(s) list more than one date.`);
  for (const item of withMoreDates) {
    console.log(
      `[${SOURCE_NAME}]   "${item.title}": ${item.dates?.join(", ")} ` +
        `(venue cities: ${(item.venue_city_ids ?? []).join(", ") || "none given"}; ` +
        `${sessionDates(item).length} taken) ${item.url}`,
    );
  }

  const now = Date.now();
  const items = rawItems.flatMap(itemToEvents).filter((e) => new Date(e.start_at).getTime() >= now);
  console.log(`[${SOURCE_NAME}] ${items.length} upcoming session(s) after filtering.`);

  let supabase;
  let cityId: string;
  try {
    supabase = getSupabaseAdmin();
    cityId = await getDiyarbakirCityId(supabase);
  } catch (err) {
    if (!(err instanceof MissingSupabaseConfigError)) throw err;

    console.warn(`[${SOURCE_NAME}] Supabase not configured, skipping upsert:`, err.message);
    for (const item of items) {
      console.warn(`[${SOURCE_NAME}] would upsert: "${item.title}" @ ${item.start_at} (venue: ${item.venue_name})`);
    }
    return { source: SOURCE_NAME, found: items.length, upserted: 0, errors: 0 };
  }

  let upserted = 0;
  let errors = 0;

  for (const item of items) {
    try {
      const [venueId, categoryId] = await Promise.all([
        resolveVenueId(supabase, cityId, item.venue_name),
        resolveCategoryId(supabase, item.category_name),
      ]);

      const result = await upsertScrapedEvent(supabase, {
        title: item.title,
        description: item.description,
        start_at: item.start_at,
        end_at: item.end_at ?? null,
        city_id: cityId,
        venue_id: venueId,
        category_id: categoryId,
        price: item.price,
        source_type: "scraped",
        source_url: item.source_url,
        image_url: item.image_url,
        created_by: null,
      });

      if (result.action === "error") {
        errors++;
        console.error(`[${SOURCE_NAME}] upsert FAILED for "${item.title}":`, result.error);
      } else {
        upserted++;
        console.log(`[${SOURCE_NAME}] ${result.action}: "${item.title}"`);
      }
    } catch (err) {
      errors++;
      console.error(`[${SOURCE_NAME}] failed to process "${item.title}":`, err);
    }
  }

  const summary: ScrapeRunResult = { source: SOURCE_NAME, found: items.length, upserted, errors };
  console.log(
    `[${SOURCE_NAME}] done. found=${summary.found} upserted=${summary.upserted} errors=${summary.errors}`,
  );
  return summary;
}

const isMain =
  process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  run().catch((err) => {
    console.error(`[${SOURCE_NAME}] fatal error:`, err);
    process.exit(1);
  });
}

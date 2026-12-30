/**
 * biletinial.ts — real parser for biletinial.com's Diyarbakır events.
 *
 * robots.txt (checked 2026-09-15) does not disallow the endpoint below, and
 * explicitly allow-lists AI crawlers (GPTBot/ClaudeBot/PerplexityBot) for the
 * rest of the site — see https://biletinial.com/robots.txt.
 *
 * The city page (https://biletinial.com/tr-tr/sehrineozel/diyarbakir) renders
 * its event list client-side: the server HTML ships empty `<ul>` placeholders
 * and a page script calls this JSON endpoint to fill them in. We call the
 * same endpoint directly — a plain unauthenticated GET, no session/cookies
 * required (verified with a bare `curl`) — rather than driving a browser,
 * since there's no bot-protection layer in front of it to justify the extra
 * weight of Playwright here (contrast with biletix.ts).
 *
 * cityId=10 was confirmed empirically: the endpoint's response for that id
 * matches the page titled "Diyarbakır Şehrine Özel Etkinlikler" and every
 * returned venue is a real Diyarbakır venue.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { getSupabaseAdmin, MissingSupabaseConfigError } from "./lib/supabase-admin";
import { getDiyarbakirCityId, resolveCategoryId, resolveVenueId } from "./lib/resolve-refs";
import { upsertScrapedEvent } from "./lib/upsert-event";
import { normalizeText, formatPriceTL, parseIstanbulLocalTime, stripDateTimeOffset } from "./lib/normalize";
import { fetchWithRetry, LIST_PAGE_NETWORK_DELAYS_MS } from "./lib/fetch-retry";
import type { ScrapedEventInput, ScrapeRunResult } from "./lib/types";

const SOURCE_NAME = "biletinial.com (Diyarbakır)";
const DIYARBAKIR_CITY_ID = 10;
const CDN_BASE = "https://b6s54eznn8xq.merlincdn.net";
const PAGE_SIZE = 20;

// Plain ASCII only — HTTP header values must be Latin-1 bytestrings, and
// undici's fetch throws (not silently mangles) on anything outside that.
const USER_AGENT =
  "etkinlik-platformu-scraper/1.0 (+https://github.com/db-akyol/etkinlik-platformu; read-only event listing)";

// biletinial's own category labels ("tip") -> our fixed category set
// (Konser/Tiyatro/Atölye/Fuar/Spor/Sergi). Unmapped labels fall through to
// `null` (still valid — `category_id` is nullable) rather than guessing.
const CATEGORY_MAP: Record<string, string> = {
  Müzik: "Konser",
  Konser: "Konser",
  Tiyatro: "Tiyatro",
  Stand: "Tiyatro", // "Stand-up" variants
  Müzikal: "Tiyatro",
  Spor: "Spor",
};

function mapCategory(tip: string | null | undefined): string | null {
  if (!tip) return null;
  for (const [needle, mapped] of Object.entries(CATEGORY_MAP)) {
    if (tip.includes(needle)) return mapped;
  }
  return null;
}

interface BiletinialItem {
  etkinlikId: number;
  etkinlik: string;
  mekan: string | null;
  tip: string | null;
  tipForUrl: string;
  pic: string | null;
  url: string;
  SeanceDate: string;
}

interface BiletinialResponse {
  Data: BiletinialItem[];
  HasMore: boolean;
}

async function fetchPage(pageNumber: number): Promise<BiletinialResponse> {
  const url =
    `https://biletinial.com/GetAllEventsByCity?cityId=${DIYARBAKIR_CITY_ID}` +
    `&langId=1&countryId=3&langCode=tr&pageNumber=${pageNumber}&pageSize=${PAGE_SIZE}&initial=${pageNumber === 1}`;

  // Retried: a throw here aborts the whole biletinial run (unlike a failed
  // detail-page fetch, which only costs one event its price/description).
  const res = await fetchWithRetry(
    url,
    { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } },
    { label: SOURCE_NAME, networkRetryDelaysMs: LIST_PAGE_NETWORK_DELAYS_MS },
  );
  if (!res.ok) {
    throw new Error(`Fetch failed for page ${pageNumber}: ${res.status} ${res.statusText}`);
  }
  return res.json() as Promise<BiletinialResponse>;
}

// The list endpoint (`GetAllEventsByCity`) only gives title/venue/date/image —
// no price or description. Each event's own detail page embeds the full data
// (every seance of that title, across every city/date it plays) as a
// schema.org `Event[]` JSON-LD block, which we already fetch a detail page
// per unique event URL for anyway, so this piggybacks on that rather than
// adding a second per-event request. Keyed/cached by detail URL since the
// same play running several Diyarbakır dates shares one detail page.
interface BiletinialOffer {
  price?: number;
  priceCurrency?: string;
}
export interface BiletinialLdEvent {
  description?: string;
  startDate?: string;
  endDate?: string;
  offers?: BiletinialOffer;
  location?: { name?: unknown } | null;
}

/**
 * The hall a session is held in.
 *
 * The listing's `mekan` is the name the seller files the event under, which
 * is often not a place: a circus and a touring comedy came under "Diyarbakır
 * Büyükşehir Belediyesi Şehir Tiyatrosu", a choir's concert under the
 * choir's name, the state theatre's plays in Kayapınar under "Diyarbakır
 * DT" (2026-12-30: 56 of 72 sessions named differently). The event's own
 * page names the hall for each session, so that is taken when the page has
 * the session; the listing's name stays the fallback.
 *
 * Only the name is taken. The page gives coordinates as well, and they are
 * not usable: 0,0 for one hall, one shared point for halls in two
 * districts, a point 80 km out of the city for a third.
 */
export function sessionVenue(listVenue: string | null, session: BiletinialLdEvent | undefined): string | null {
  const hall = session?.location?.name;
  const named = typeof hall === "string" ? normalizeText(hall) : "";
  if (named) return named;
  const listed = listVenue ? normalizeText(listVenue) : "";
  return listed || null;
}

interface BiletinialDetailPage {
  ldEntries: BiletinialLdEvent[];
  /** Full, untruncated description scraped straight from the rendered page
   *  body (see `extractFullDescription`) — preferred over the JSON-LD
   *  `description` field, which biletinial itself hard-truncates at exactly
   *  500 characters (mid-word) for SEO purposes. Null if that container
   *  wasn't found (falls back to the JSON-LD description at the call site). */
  fullDescription: string | null;
}

const detailCache = new Map<string, BiletinialDetailPage>();

// biletinial's schema.org JSON-LD `description` is capped at 500 chars —
// fine for a search-result snippet, not for what we want to show users. The
// full text lives in the page body instead, in a `div` with this class
// (confirmed the same across categories: tiyatro AND müzik pages both use
// it, despite the leftover "cinema" naming suggesting a shared template).
const DESCRIPTION_CONTAINER_CLASS = "yds_cinema_movie_thread_info";

/**
 * Extracts the inner HTML of the first `<div class="...">` matching
 * `className`, using manual `<div>`/`</div>` depth counting rather than a
 * regex — the container has nested `<div>`s elsewhere on the page, and a
 * naive `[\s\S]*?</div>` would stop at the FIRST nested close tag instead
 * of the container's own.
 *
 * Exported for biletinial.test.ts — this is fiddly index arithmetic that is
 * worth pinning down without a network round-trip.
 */
export function extractDivByClass(html: string, className: string): string | null {
  const classIdx = html.indexOf(`class="${className}"`);
  if (classIdx < 0) return null;

  const divStart = html.lastIndexOf("<div", classIdx);
  const openTagEnd = html.indexOf(">", classIdx);
  if (divStart < 0 || openTagEnd < 0) return null;

  let depth = 1;
  let i = openTagEnd + 1;
  while (i < html.length) {
    const nextOpen = html.indexOf("<div", i);
    const nextClose = html.indexOf("</div>", i);
    if (nextClose < 0) return null; // malformed/truncated HTML

    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth++;
      i = nextOpen + 4;
    } else {
      depth--;
      if (depth === 0) return html.slice(openTagEnd + 1, nextClose);
      i = nextClose + 6;
    }
  }
  return null;
}

export function extractFullDescription(html: string): string | null {
  const inner = extractDivByClass(html, DESCRIPTION_CONTAINER_CLASS);
  if (!inner) return null;
  const text = normalizeText(inner.replace(/<[^>]+>/g, " "));
  return text || null;
}

/**
 * Counts of how detail-page enrichment (price/description/end time) went,
 * across the whole run. This is NOT the same thing as `errors` in
 * `ScrapeRunResult` — a failed detail-page fetch does not fail the run or
 * even the individual event (it still upserts with `price`/`description`
 * left null, same as before this enrichment existed) — but a run where a
 * large fraction of these silently failed would otherwise look identical
 * in the summary to one where they all succeeded (`upserted=85 errors=0`
 * either way), which is exactly how a real failure (all detail-page
 * requests silently failing from GitHub Actions' IPs) went unnoticed for
 * a while. Reported explicitly in `run()`'s log instead of only via a
 * per-URL `console.warn` that's easy to miss in a long CI log.
 */
let detailFetchFailed = 0;
let detailNoMatch = 0;

const EMPTY_DETAIL_PAGE: BiletinialDetailPage = { ldEntries: [], fullDescription: null };

async function fetchEventDetails(detailUrl: string): Promise<BiletinialDetailPage> {
  const cached = detailCache.get(detailUrl);
  if (cached) return cached;

  try {
    // One retry only (not the default two): this runs ~90 times per run and
    // a failure here degrades gracefully, so it isn't worth stretching the
    // job's 15-minute budget over.
    const res = await fetchWithRetry(
      detailUrl,
      { headers: { "User-Agent": USER_AGENT, Accept: "text/html" } },
      { label: SOURCE_NAME, retries: 1 },
    );
    if (!res.ok) {
      console.warn(`[${SOURCE_NAME}] detail page HTTP ${res.status} for ${detailUrl}`);
      detailFetchFailed++;
      detailCache.set(detailUrl, EMPTY_DETAIL_PAGE);
      return EMPTY_DETAIL_PAGE;
    }

    const html = await res.text();
    const fullDescription = extractFullDescription(html);

    const match = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (!match) {
      console.warn(`[${SOURCE_NAME}] no JSON-LD block found on detail page ${detailUrl}`);
      detailFetchFailed++;
      const result: BiletinialDetailPage = { ldEntries: [], fullDescription };
      detailCache.set(detailUrl, result);
      return result;
    }

    const parsed = JSON.parse(match[1]) as BiletinialLdEvent | BiletinialLdEvent[];
    const ldEntries = Array.isArray(parsed) ? parsed : [parsed];
    const result: BiletinialDetailPage = { ldEntries, fullDescription };
    detailCache.set(detailUrl, result);
    return result;
  } catch (err) {
    console.warn(`[${SOURCE_NAME}] failed to fetch/parse detail page ${detailUrl}:`, err);
    detailFetchFailed++;
    detailCache.set(detailUrl, EMPTY_DETAIL_PAGE);
    return EMPTY_DETAIL_PAGE;
  }
}

async function fetchAndParse(): Promise<ScrapedEventInput[]> {
  const items: ScrapedEventInput[] = [];
  let pageNumber = 1;
  const MAX_PAGES = 20; // hard safety cap (400 events) so a server-side bug can't loop forever

  while (pageNumber <= MAX_PAGES) {
    const page = await fetchPage(pageNumber);

    for (const raw of page.Data) {
      if (!raw.etkinlik || !raw.SeanceDate) continue;

      const detailUrl = `https://biletinial.com/tr-tr/${raw.tipForUrl}/${raw.url}`;
      const wasCached = detailCache.has(detailUrl);
      const { ldEntries, fullDescription } = await fetchEventDetails(detailUrl);
      // `raw.SeanceDate` is this seance's local wall-clock time, sometimes
      // WITH a spurious trailing "Z" (see normalize.ts) — the detail page's
      // JSON-LD always carries the same wall-clock time with an explicit
      // "+03:00" suffix, never "Z", so comparing the raw, un-stripped value
      // silently failed to match whenever SeanceDate happened to have one
      // (confirmed in production: ~80% no-match rate). Strip it the same
      // way parseIstanbulLocalTime does before comparing.
      const seanceWallClock = stripDateTimeOffset(raw.SeanceDate);
      const match = ldEntries.find((e) => e.startDate?.startsWith(seanceWallClock));
      if (!match && ldEntries.length > 0) {
        // The detail page fetched fine but none of its JSON-LD entries'
        // startDate matched this seance's SeanceDate (their JSON-LD only
        // lists the next ~10 performances — a far-future date genuinely
        // isn't in there yet) — a real (if rarer) failure mode distinct
        // from the page not loading at all, worth telling apart below.
        // Note this only costs price/end_at and the hall (the listing's
        // venue name is used instead, see sessionVenue): the description
        // below isn't session-specific, so it's still available either way.
        detailNoMatch++;
      }

      items.push({
        title: normalizeText(raw.etkinlik),
        // Prefer the full page-body text over JSON-LD's `description` —
        // biletinial truncates THAT at exactly 500 characters mid-word for
        // SEO purposes (confirmed on the live site), which is fine for a
        // search snippet but not for what we show users. Same for every
        // session of a given play, so this doesn't depend on `match`.
        description: fullDescription ?? (match?.description ? normalizeText(match.description) : null),
        start_at: parseIstanbulLocalTime(raw.SeanceDate),
        end_at: match?.endDate ? new Date(match.endDate).toISOString() : null,
        venue_name: sessionVenue(raw.mekan, match),
        category_name: mapCategory(raw.tip),
        price:
          match?.offers?.price != null && match.offers.priceCurrency === "TRY"
            ? formatPriceTL(match.offers.price)
            : null,
        source_url: detailUrl,
        image_url: raw.pic ? `${CDN_BASE}${raw.pic}` : null,
      });

      // Only pace ourselves on an actual network hit — a cache hit (same play,
      // another Diyarbakır date) costs the target site nothing extra.
      if (!wasCached) await new Promise((r) => setTimeout(r, 300));
    }

    if (!page.HasMore) break;
    pageNumber++;

    // Be a polite, low-volume client — this endpoint backs a page real users
    // browse, not a bulk-export API. See docs/plan.md's scraping ethics note.
    await new Promise((r) => setTimeout(r, 500));
  }

  return items;
}

export async function run(): Promise<ScrapeRunResult> {
  detailFetchFailed = 0;
  detailNoMatch = 0;

  console.log(`[${SOURCE_NAME}] fetching event pages...`);
  const items = await fetchAndParse();
  console.log(`[${SOURCE_NAME}] parsed ${items.length} item(s).`);
  console.log(
    `[${SOURCE_NAME}] detail-page enrichment: ${detailFetchFailed} failed to fetch/parse, ` +
      `${detailNoMatch} fetched but had no matching date` +
      (detailFetchFailed > 0
        ? " — price/description will be missing for those events until this stops failing."
        : ""),
  );

  let supabase;
  let cityId: string;
  try {
    supabase = getSupabaseAdmin();
    cityId = await getDiyarbakirCityId(supabase);
  } catch (err) {
    // Only degrade gracefully for the specific "not configured yet" case
    // (e.g. a fresh checkout with no .env.local) — that's expected and lets
    // `fetchAndParse` still be exercised/tested standalone. Any OTHER error
    // (wrong project, city row missing, network failure, etc.) must propagate
    // and fail the run loudly: swallowing it here previously made a
    // misconfigured production Supabase project look like a successful,
    // zero-event run in CI (found=85 upserted=0 errors=0, exit 0).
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

/**
 * dicle-universitesi.ts — public events at Dicle Üniversitesi, from the
 * JSON API the university's own site (a single-page app) reads:
 * https://dicle.edu.tr/api/activity?...&upcomingOnly=true
 *
 * The site has no robots.txt (checked 2026-12-08: every path, robots.txt
 * included, serves the app shell), and this is the same unauthenticated GET
 * its events page makes — one request per run, no pagination needed at the
 * volumes it has (11 upcoming events that day).
 *
 * What the API gives and doesn't:
 *   - `startDate`/`endDate` are DAYS (midnight Istanbul), not times. The
 *     time and the room are only in the body text, written by hand:
 *     "Tarih: 8 Aralık Salı / Saat: 13.00 / Yer: … Konferans Salonu".
 *   - An activity with a "Saat" line is an event at that hour. One without
 *     (the multi-day symposiums, mostly) is kept by its days and no hour is
 *     made up for it: it is stored from 00:00 of its first day to 23:59 of
 *     its last, which the site reads as "no hour stated" (lib/day-events.ts).
 *     These were left out until 2026-12-30; the project owner asked for
 *     everything the university lists.
 *   - The last day is the API's `endDate`, unless the text states a range
 *     that starts on the same day ("6–7 Mayıs 2027" under an end date of
 *     8 May): then the text's, which is also what the description shows.
 *   - No price. University events are usually free but the API doesn't say
 *     so; price stays unknown rather than claiming "Ücretsiz".
 *
 * The university drops connections from abroad (see lib/proxy-fetch.ts), so
 * when SCRAPE_TR_PROXY_URL is set the request goes out through that proxy;
 * without it the request is direct, which works from a machine in Turkey.
 *
 * Rooms are prefixed with "Dicle Üniversitesi" when the text leaves it out
 * ("Resim Fuaye Alanı"), so every hall lands on the one venue page (see
 * KNOWN_VENUES in lib/venue-pages.ts).
 *
 * One activity is one page and one event. The row is therefore looked for
 * by its page first (`pageIsTheEvent` in lib/upsert-event.ts): when the
 * university adds or moves the hour, the row moves with it instead of a
 * second one appearing beside it.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dayEventDays, dayEventTimes } from "../../lib/day-events";
import { fetchWithRetry, LIST_PAGE_NETWORK_DELAYS_MS } from "./lib/fetch-retry";
import { normalizeText, parseIstanbulLocalTime } from "./lib/normalize";
import { turkishProxyFetch } from "./lib/proxy-fetch";
import { getDiyarbakirCityId, resolveCategoryId, resolveVenueId } from "./lib/resolve-refs";
import { getSupabaseAdmin, MissingSupabaseConfigError } from "./lib/supabase-admin";
import type { ScrapedEventInput, ScrapeRunResult } from "./lib/types";
import { upsertScrapedEvent } from "./lib/upsert-event";

const SOURCE_NAME = "Dicle Üniversitesi";
const BASE_URL = "https://dicle.edu.tr";
const API_URL = `${BASE_URL}/api/activity?page=1&limit=50&levelId=11&includeGlobal=true&upcomingOnly=true`;
const UNIVERSITY = "Dicle Üniversitesi";
const USER_AGENT =
  "Mozilla/5.0 (compatible; DiyarbakirEtkinlikBot/1.0; +https://diyarbakiretkinlik.vercel.app)";

export type DicleActivity = {
  id: number;
  localizations: {
    languageCode: string;
    title: string;
    startDate: string | null;
    endDate?: string | null;
    contentData: { data?: string } | string | null;
    isPublished?: boolean;
  }[];
  media?: { url: string }[];
};

/** The body's HTML as plain lines: one per paragraph or line break. */
function bodyLines(contentData: DicleActivity["localizations"][number]["contentData"]): string[] {
  let html = "";
  if (typeof contentData === "string") {
    try {
      html = (JSON.parse(contentData) as { data?: string }).data ?? "";
    } catch {
      html = contentData;
    }
  } else {
    html = contentData?.data ?? "";
  }
  return html
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[​‌‍﻿]/g, "")
    .split("\n")
    .map((line) => normalizeText(line))
    .filter(Boolean);
}

/** "Saat: 13.00", "Saat 13:30", "Saat: 09.30 – 15.00" → start and optional end, as "HH:MM". */
export function parseHours(lines: string[]): { start: string; end: string | null } | null {
  for (const line of lines) {
    const match = line.match(/^Saat\s*:?\s*(\d{1,2})[.:](\d{2})(?:\s*[–—-]\s*(\d{1,2})[.:](\d{2}))?/i);
    if (!match) continue;
    const [, h1, m1, h2, m2] = match;
    if (Number(h1) > 23 || Number(m1) > 59) continue;
    const end = h2 && Number(h2) <= 23 && Number(m2) <= 59 ? `${h2.padStart(2, "0")}:${m2}` : null;
    return { start: `${h1.padStart(2, "0")}:${m1}`, end };
  }
  return null;
}

const MONTHS = [
  "ocak", "şubat", "mart", "nisan", "mayıs", "haziran", "temmuz", "ağustos", "eylül", "ekim", "kasım", "aralık",
];

/** "YYYY-MM-DD" for a day that exists, or null ("31 Nisan"). */
function calendarDay(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

/**
 * "29-30 Nisan 2027", "6–7 Mayıs 2027", "Tarih: 14–15 Ekim 2027" → the first
 * and last day, as "YYYY-MM-DD". Only a line that is a range of days within
 * one month, the way the university writes its symposiums; a deadline
 * ("Özet gönderim son tarihi: 15 Ocak 2027") is not one.
 */
export function parseDayRange(lines: string[]): { from: string; to: string } | null {
  for (const line of lines) {
    const match = line.match(/^(?:Tarih\s*:?\s*)?(\d{1,2})\s*[–—-]\s*(\d{1,2})\s+(\p{L}+)\s+(\d{4})(?!\d)/iu);
    if (!match) continue;
    const month = MONTHS.indexOf(match[3].toLocaleLowerCase("tr-TR")) + 1;
    if (month === 0) continue;
    const from = calendarDay(Number(match[4]), month, Number(match[1]));
    const to = calendarDay(Number(match[4]), month, Number(match[2]));
    if (from && to && to > from) return { from, to };
  }
  return null;
}

/** "Yer: …" → the room, under the university's name. */
export function parseVenue(lines: string[]): string {
  for (const line of lines) {
    const match = line.match(/^Yer\s*:\s*(.+)$/i);
    if (!match) continue;
    const place = match[1].replace(/\s*[–—]\s*/g, " – ").trim();
    return place.toLocaleLowerCase("tr-TR").includes("dicle üniversitesi") ? place : `${UNIVERSITY} ${place}`;
  }
  return UNIVERSITY;
}

function categoryFor(title: string): string {
  const lower = title.toLocaleLowerCase("tr-TR");
  if (lower.includes("konser")) return "Konser";
  if (lower.includes("atölye") || lower.includes("workshop")) return "Atölye";
  if (lower.includes("tiyatro")) return "Tiyatro";
  return "Seminer";
}

/** The Istanbul calendar day of a "midnight Istanbul" timestamp, "YYYY-MM-DD". */
function istanbulDay(iso: string): string {
  return new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** The last day of an activity with no stated hour (see the file header for which source wins). */
function lastDayOf(firstDay: string, endDate: string | null | undefined, lines: string[]): string {
  const stated = parseDayRange(lines);
  if (stated && stated.from === firstDay) return stated.to;
  const end = endDate ? istanbulDay(endDate) : firstDay;
  return end > firstDay ? end : firstDay;
}

/**
 * An event for one activity: at its stated hour, or by its days when it
 * states none (see the file header). Null for one that is unpublished or
 * has no title or date.
 */
export function activityToEvent(activity: DicleActivity): ScrapedEventInput | null {
  const tr = activity.localizations.find((l) => l.languageCode === "tr") ?? activity.localizations[0];
  if (!tr || tr.isPublished === false || !tr.title || !tr.startDate) return null;

  const lines = bodyLines(tr.contentData);
  const hours = parseHours(lines);
  const day = istanbulDay(tr.startDate);
  const times = hours
    ? {
        start_at: parseIstanbulLocalTime(`${day}T${hours.start}:00`),
        end_at: hours.end && hours.end > hours.start ? parseIstanbulLocalTime(`${day}T${hours.end}:00`) : null,
      }
    : dayEventTimes(day, lastDayOf(day, tr.endDate, lines));

  const title = normalizeText(tr.title).replace(/^[“"”]+|[“"”]+$/g, "");
  const image = activity.media?.[0]?.url;
  return {
    title,
    description: lines.join("\n") || null,
    ...times,
    venue_name: parseVenue(lines),
    category_name: categoryFor(title),
    price: null,
    source_url: `${BASE_URL}/etkinlikler/${activity.id}?lang=tr`,
    image_url: image ? (image.startsWith("http") ? image : `${BASE_URL}${image}`) : null,
  };
}

async function fetchAndParse(): Promise<{ events: ScrapedEventInput[]; total: number }> {
  const viaProxy = turkishProxyFetch();
  const headers = { "User-Agent": USER_AGENT, Accept: "application/json" };
  const res = await fetchWithRetry(
    API_URL,
    { headers },
    {
      label: SOURCE_NAME,
      networkRetryDelaysMs: LIST_PAGE_NETWORK_DELAYS_MS,
      fetchImpl: viaProxy && ((url) => viaProxy(url, { headers })),
    },
  );
  if (!res.ok) throw new Error(`[${SOURCE_NAME}] ${API_URL} returned HTTP ${res.status}`);
  const body = (await res.json()) as { data?: { list?: DicleActivity[] } };
  const activities = body.data?.list;
  if (!Array.isArray(activities)) throw new Error(`[${SOURCE_NAME}] unexpected response shape`);

  // Not over yet: an event without an hour is still on through its last day.
  const events = activities
    .map(activityToEvent)
    .filter((event): event is ScrapedEventInput => event !== null)
    .filter((event) => Date.parse(event.end_at ?? event.start_at) >= Date.now());
  return { events, total: activities.length };
}

export async function run(): Promise<ScrapeRunResult> {
  console.log(`[${SOURCE_NAME}] fetching activities...`);
  const { events: items, total } = await fetchAndParse();
  const withoutHour = items.filter(
    (item) => dayEventDays({ start_at: item.start_at, end_at: item.end_at ?? null }) !== null,
  ).length;
  console.log(
    `[${SOURCE_NAME}] ${total} upcoming activity(ies) listed, ${items.length} kept (${withoutHour} with no stated hour, by their days).`,
  );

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
      const result = await upsertScrapedEvent(
        supabase,
        {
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
        },
        { pageIsTheEvent: true },
      );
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

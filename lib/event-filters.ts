/**
 * Filtering helpers for the public event listing.
 *
 * Split out of app/(public)/page.tsx so the date arithmetic and price
 * parsing — the parts with actual edge cases in them — can be unit-tested
 * without rendering a page (see lib/event-filters.test.ts).
 */
import { istanbulLocalToUtcIso, istanbulTodayDateString } from "@/lib/istanbul-time";
import { venueDisplayName, venueOtherName } from "@/lib/venue-pages";

/** The URL search params the listing understands. */
export type ListingParams = {
  q?: string;
  kategori?: string;
  /** A single Istanbul calendar day, "YYYY-MM-DD". */
  gun?: string;
  /** "ucretsiz" or "300" (300 TL and under). */
  fiyat?: string;
  /** "harita" for the map view; absent for the list. */
  gorunum?: string;
};

const PARAM_ORDER = ["q", "kategori", "gun", "fiyat", "gorunum"] as const;

/**
 * Builds a listing URL from the current params plus `changes`. A change of
 * `undefined` or "" removes that param. Keys always come out in the same
 * order, so the same filter state is always the same URL.
 */
export function buildListingHref(
  params: ListingParams,
  changes: Partial<Record<keyof ListingParams, string | undefined>> = {},
): string {
  const merged: ListingParams = { ...params, ...changes };
  const search = new URLSearchParams();
  for (const key of PARAM_ORDER) {
    const value = merged[key];
    if (value) search.set(key, value);
  }
  // A category has its own page; everything else is a query on it.
  const path = merged.kategori ? `/kategori/${encodeURIComponent(merged.kategori)}` : "/";
  search.delete("kategori");
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}

const CATEGORY_PATH = /^\/kategori\/([^/]+)$/;

/**
 * The listing filters for a URL, for client components that only have the
 * pathname and search params: the home page ("/") and the category pages
 * ("/kategori/<slug>", whose category comes from the path). Null anywhere
 * else.
 */
export function listingParamsFromUrl(
  pathname: string,
  searchParams: URLSearchParams,
): ListingParams | null {
  const params: ListingParams = {};
  for (const key of PARAM_ORDER) {
    const value = searchParams.get(key);
    if (value && key !== "kategori") params[key] = value;
  }
  if (pathname === "/") return params;
  const match = pathname.match(CATEGORY_PATH);
  return match ? { ...params, kategori: decodeURIComponent(match[1]) } : null;
}

/**
 * Adds `days` to a "YYYY-MM-DD" Istanbul calendar date, returning the same
 * shape.
 *
 * Done on a UTC-anchored Date rather than with `setDate()` on a local one:
 * `Date#setDate` operates in the RUNTIME's timezone, so in any zone that
 * observes DST it can shift the result by an hour and (at a boundary) roll
 * the date over. Turkey itself has no DST and Vercel runs in UTC, so that's
 * dormant today — but it's the exact shape of the bug that already cost this
 * project three hours of wrong event times once, and the UTC version costs
 * nothing.
 */
export function addCalendarDays(dateString: string, days: number): string {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The UTC instant the listing starts from: midnight at the start of today,
 * Istanbul time.
 *
 * A source can list events that have already happened (the municipality's
 * listing does), and past events sorting to the top of an ascending-by-date
 * list is never what a visitor wants.
 *
 * `today` is injectable purely so tests can pin a date.
 */
export function getUpcomingFloor(today: string = istanbulTodayDateString()): string {
  return istanbulLocalToUtcIso(`${today}T00:00`);
}

/**
 * The month ("YYYY-MM") the listing's calendar opens on: the selected day's,
 * or the next event's — at the end of a month the rest of it is often empty.
 * The page also uses it as CalendarPanel's `key`, so when a filter change
 * moves it the calendar follows instead of staying where it first mounted.
 */
export function calendarStartMonth(eventDays: string[], todayKey: string, selected?: string): string {
  return (selected ?? eventDays.find((day) => day >= todayKey) ?? todayKey).slice(0, 7);
}

/** Returns `gun` if it is a real "YYYY-MM-DD" date, otherwise undefined. */
export function parseDayParam(gun: string | undefined): string | undefined {
  if (!gun || !/^\d{4}-\d{2}-\d{2}$/.test(gun)) return undefined;
  const date = new Date(`${gun}T00:00:00Z`);
  // A day or month no calendar has (2026-12-32, 2026-13-01) is not a date at
  // all, and asking for it back as text throws.
  if (Number.isNaN(date.getTime())) return undefined;
  // Round-tripping through Date rejects impossible dates like 2026-02-30,
  // which would otherwise silently match nothing.
  return date.toISOString().slice(0, 10) === gun ? gun : undefined;
}

/** Whether `gun` is a real calendar day before `today` (both "YYYY-MM-DD", Istanbul). */
export function isPastDay(gun: string | null | undefined, today: string = istanbulTodayDateString()): boolean {
  const day = parseDayParam(gun ?? undefined);
  return day !== undefined && day < today;
}

/**
 * What a listing URL says about itself to search engines, as the part of a
 * page's metadata that depends on its filters.
 *
 * A price filter or the map view is the same list again, so it names the
 * unfiltered page (`path`) as its canonical. One day's events, or a search,
 * is a different and short-lived page: it stays out of the index rather
 * than claim to be a copy of the full list.
 */
export function listingIndexing(
  params: ListingParams,
  path: string,
): { alternates: { canonical: string } } | { robots: { index: false; follow: true } } {
  return params.gun || params.q ? { robots: { index: false, follow: true } } : { alternates: { canonical: path } };
}

/**
 * `rel` for a link to a listing URL: a filtered view is not for crawlers to
 * follow. Days, prices and the map view multiply into thousands of URLs
 * that are all the same events, and a crawler that walks them has no visits
 * left for the event pages.
 */
export function listingLinkRel(href: string): "nofollow" | undefined {
  return href.includes("?") ? "nofollow" : undefined;
}

/**
 * Whether a stored price says "free". Scrapers write "Ücretsiz" for events
 * their source marks free, and admins type it; an empty price is unknown,
 * not free (see `formatEventPrice`).
 */
export function isFreePrice(price: string | null): boolean {
  return !!price && /ücretsiz|bedava/i.test(price);
}

/**
 * Reads the lowest TL amount out of a free-text price ("600 TL",
 * "1.000 TL", "300 - 500 TL", "₺150,50"). Returns 0 for a free event and
 * null when the price is unknown or has no number in it at all.
 *
 * Turkish formatting uses "." for thousands and "," for decimals, so "1.000"
 * is one thousand, not one. Kuruş are dropped: the only use is a coarse
 * "under 300 TL" filter.
 */
export function parsePriceTL(price: string | null): number | null {
  if (!price || price.trim() === "") return null;
  if (isFreePrice(price)) return 0;
  const match = price.match(/\d{1,3}(?:\.\d{3})+|\d+/);
  return match ? Number.parseInt(match[0].replace(/\./g, ""), 10) : null;
}

/**
 * Applies the `?q=` search: the text anywhere in the title, the description
 * or the venue's name, ignoring case the Turkish way. No text keeps
 * everything.
 *
 * The venue counts under every name it has: the one its source gave it, the
 * one its page and the cards carry (venueDisplayName), which can be another
 * altogether, and the second name its page mentions, if there is one. The
 * municipality's "Çand Amed Kültür ve Kongre Merkezi" is shown as the main
 * hall: a search for the hall has to find its events, and a search for
 * "Çand Amed" every event in the hall, not the two that source listed.
 */
export function matchesSearch(
  event: { title: string; description: string | null; venue: { name: string } | null },
  q: string | undefined,
): boolean {
  const needle = q?.toLocaleLowerCase("tr-TR");
  if (!needle) return true;
  const venue = event.venue?.name;
  const names = venue ? [venue, venueDisplayName(venue), venueOtherName(venue)?.name] : [];
  return [event.title, event.description, ...names].some((field) =>
    field?.toLocaleLowerCase("tr-TR").includes(needle),
  );
}

/** Applies the `?fiyat=` filter. An unknown filter value keeps everything. */
export function matchesPriceFilter(price: string | null, fiyat: string | undefined): boolean {
  if (fiyat === "ucretsiz") return isFreePrice(price);
  if (fiyat === "300") {
    const amount = parsePriceTL(price);
    return amount != null && amount <= 300;
  }
  return true;
}

/**
 * The days the "bu hafta sonu" page covers, as Istanbul day keys: Friday to
 * Sunday — a Friday evening show is part of weekend plans. Monday to
 * Thursday that is the coming weekend; during the weekend it starts today,
 * so days already over drop off.
 */
export function weekendRange(todayKey: string): { from: string; to: string } {
  // getUTCDay() of a day key read at noon UTC: 0 is Sunday, 5 is Friday.
  const weekday = new Date(`${todayKey}T12:00:00Z`).getUTCDay();
  const daysToSunday = (7 - weekday) % 7;
  const to = addCalendarDays(todayKey, daysToSunday);
  const friday = addCalendarDays(to, -2);
  return { from: friday > todayKey ? friday : todayKey, to };
}

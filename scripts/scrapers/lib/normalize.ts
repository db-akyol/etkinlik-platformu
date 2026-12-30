import { venueSlug } from "../../../lib/venue-pages";

/**
 * Collapses whitespace (including stray `\r\n` some sources embed mid-string)
 * and trims. Applied to every title/venue/description a parser extracts so
 * that trivial formatting differences don't turn the same real-world event
 * into two DB rows — the dedup key in `upsert-event.ts` is an exact match on
 * `title` + `start_at` (see that file for why `venue_id` was dropped from
 * it), so inconsistent whitespace defeats it silently. This does NOT solve
 * cross-source dedup where two sites word the same event's title differently
 * (e.g. "Dedublüman" vs "Dedublüman Konseri") — that's a harder
 * fuzzy-matching problem, intentionally out of scope for now (no source
 * observed so far actually does this — every cross-source duplicate found
 * used the exact same title text). There is no longer an admin approval
 * queue backstopping scraped events (see upsert-event.ts) — a title-wording
 * mismatch that slipped through would go straight to the public site as a
 * visible duplicate, not just a queue an admin happens to glance at.
 */
export function normalizeText(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

/**
 * Parses biletinial's `SeanceDate` field as Turkey local time and returns a
 * correct UTC ISO string.
 *
 * `new Date(input)` on a plain offset-less string ("2026-09-18T20:00:00") is
 * NOT safe for this: the spec has JS treat it as local time IN WHATEVER
 * TIMEZONE THE RUNTIME HAPPENS TO BE IN, not Europe/Istanbul. On a
 * Vercel/GitHub-Actions runner (TZ=UTC) that silently stored the raw Turkey
 * wall-clock digits as if they were already UTC — every biletinial event
 * ended up 3 hours off.
 *
 * biletinial's own API makes this messier than a single fixed offset: some
 * `SeanceDate` values come back WITH a trailing "Z" (e.g.
 * "2026-10-05T20:00:00Z") and some without, inconsistently, for what is
 * still the same Turkey wall-clock time either way (confirmed against
 * biletix's independently-sourced time for the same real event: biletinial
 * dropped the "Z" one moment and added it the next, while the digits stayed
 * "20:30" for a show biletix also recorded as 20:30 local — i.e. the "Z" is
 * a formatting artifact of their backend, not a genuine UTC marker). So:
 * strip any offset/Z biletinial happened to attach and always (re-)apply
 * Turkey's fixed UTC+3 (no DST since 2016, so no timezone-database lookup
 * needed) ourselves.
 */
export function parseIstanbulLocalTime(input: string): string {
  return new Date(`${stripDateTimeOffset(input)}+03:00`).toISOString();
}

/**
 * Strips a trailing "Z" or numeric UTC offset ("+03:00", "-0300", ...) off
 * an ISO-ish date-time string, leaving just the offset-less wall-clock
 * portion ("2026-10-05T20:00:00"). Exported (not just inlined into
 * `parseIstanbulLocalTime`) because biletinial.ts also needs this same
 * normalization to MATCH `SeanceDate` against a detail page's JSON-LD
 * `startDate` values (which always carry "+03:00", never "Z") — comparing
 * the raw, un-stripped `SeanceDate` there silently failed to match roughly
 * 80% of the time whenever `SeanceDate` happened to have its own "Z".
 */
export function stripDateTimeOffset(input: string): string {
  return input.replace(/Z$/i, "").replace(/[+-]\d{2}:?\d{2}$/, "");
}

/**
 * Formats a bare TL amount (e.g. `450`, `2000`) the way the rest of the site
 * displays prices. Both scraper sources give prices as plain numbers (TL for
 * biletinial's JSON-LD `offers.price`, kuruş/100 for biletix's `minPrice`) —
 * this is the one place that turns either into the same `"450 TL"` string
 * `ScrapedEventInput.price` expects.
 */
export function formatPriceTL(amount: number): string {
  return `${Math.round(amount).toLocaleString("tr-TR")} TL`;
}

/**
 * Collapses a title down to a bare comparison key for the FALLBACK dedup
 * lookup in upsert-event.ts — never stored or displayed, only compared.
 *
 * The plain `(title, start_at)` exact match misses real cross-source
 * duplicates that upsert-event.ts's header always said it would ("Dedublüman"
 * vs "Dedublüman Konseri" was the hypothetical; adding bubilet.ts made it a
 * real, visible one — "Büyük Afrika Sirki" vs "Büyük Afrika Sirki Oyunu",
 * "TUANA" vs "Tuana", etc., confirmed against production on 2026-09-16). This
 * strips the genre/format words sources inconsistently append or omit
 * ("Konseri", "Oyunu", ...) and all punctuation/spacing, so those collapse to
 * the same key. It intentionally does NOT attempt real fuzzy matching (typos,
 * word reordering, translation) — only this specific, observed pattern.
 */
export function normalizeTitleForDedup(title: string): string {
  // Letters are folded to plain ASCII before comparing. Turkish lowercasing
  // alone maps "I" to "ı", so "BORDERLINE" and "BORDERLİNE" came out as two
  // different keys, and sources disagree on the circumflexes of Kurdish
  // titles ("MORAŞÎNE" / "Moraşînê"). Both were live duplicates on
  // 2026-12-09.
  const folded = title
    .toLocaleLowerCase("tr-TR")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{M}+/gu, "");
  const withoutNoiseWords = folded.replace(
    /\b(konseri|tiyatrosu|tiyatro|oyunu|gosterisi|gosterimi)\b/g,
    "",
  );
  return withoutNoiseWords.replace(/[^\p{L}\p{N}]+/gu, "");
}

/** Shortest key a one-letter difference is forgiven in — see `isOneTypoApart`. */
const TYPO_MIN_LENGTH = 12;

/**
 * Whether two dedup keys differ by a single typo: one letter added, dropped
 * or changed, or two neighbouring letters swapped. Sources retype titles by
 * hand ("Oktyabr" / "Oktaybr", "Serpêhatîyên" / "Serpêhatiyê"). Only long
 * keys qualify, where one letter cannot be the whole difference between two
 * events, and a differing digit never counts: "Bölüm 1" and "Bölüm 2" are
 * two events.
 */
function isOneTypoApart(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < TYPO_MIN_LENGTH) return false;
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.replace(/\D+/g, "") !== b.replace(/\D+/g, "")) return false;

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  const restA = a.slice(start);
  const restB = b.slice(start);

  if (restA.length === restB.length) {
    // One letter changed, or two neighbours swapped.
    return (
      restA.slice(1) === restB.slice(1) ||
      (restA.length >= 2 &&
        restA[0] === restB[1] &&
        restA[1] === restB[0] &&
        restA.slice(2) === restB.slice(2))
    );
  }
  // One letter added or dropped.
  return restA.length > restB.length ? restA.slice(1) === restB : restB.slice(1) === restA;
}

/**
 * Whether two titles are close enough to be the same event for dedup
 * purposes — equal after `normalizeTitleForDedup`, one the beginning or end
 * of the other (a source adding extra context, e.g. a city name), or a
 * single typo apart. Shared by
 * upsert-event.ts's live fallback lookup and
 * scripts/scrapers/merge-duplicate-events.ts's one-off cleanup of rows
 * inserted before that fallback existed, so the two can't silently drift
 * apart on what counts as "the same event".
 */
export function titlesMatchForDedup(a: string, b: string): boolean {
  const na = normalizeTitleForDedup(a);
  const nb = normalizeTitleForDedup(b);
  if (!na || !nb) return false;
  // Extra context sits at the start or the end of a title. Matching it
  // anywhere paired "Baba" with "Ali Baba'nın Çiftliği" and "Ayna Konseri"
  // with "Doğru Kaynana Nasıl Seçilir?".
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return long.startsWith(short) || long.endsWith(short) || isOneTypoApart(na, nb);
}

/**
 * The Istanbul calendar day a stored UTC instant falls on, as "YYYY-MM-DD".
 * Used by the cross-source-time-drift fallback below — two sources reporting
 * "the same event" at different clock times (doors vs. showtime, a vendor's
 * own rounding) still agree on the date, even when they disagree on the
 * minute. Turkey's fixed UTC+3 (no DST since 2016) means this never needs a
 * timezone-database lookup, but it must still go through `Intl` explicitly —
 * a bare `date.getUTCDate()` would be wrong for the first three hours of
 * each Istanbul day.
 */
export function istanbulCalendarDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(iso));
}

/**
 * The UTC instants bounding an Istanbul calendar day ("YYYY-MM-DD" as
 * returned by `istanbulCalendarDate`), inclusive. Turkey's fixed +03:00
 * offset makes this a plain string concatenation — no DST edge cases.
 */
export function istanbulCalendarDayRangeUtc(day: string): { start: string; end: string } {
  return {
    start: new Date(`${day}T00:00:00+03:00`).toISOString(),
    end: new Date(`${day}T23:59:59.999+03:00`).toISOString(),
  };
}

/**
 * Whether two events are the same real event for dedup purposes, given they
 * fall on the same Istanbul calendar day: either an exact `start_at` match
 * (any source — this is the pre-existing "worded differently" case), or a
 * fuzzy title match from a DIFFERENT source. The source check matters: a
 * single source's own page legitimately lists multiple real sessions on one
 * day (a matinee and an evening show) under the same `source_url` — those
 * must stay separate rows, and only differing sources reporting drifted
 * clock times for what both call the same title should collapse together.
 * Confirmed against production on 2026-09-16: "Dedublüman" (biletix, doors
 * time) / "Dedublüman Konseri" (bubilet, showtime) 60 minutes apart, "Büyük
 * Afrika Sirki" (biletinial vs. biletix) 120 minutes apart, etc. — all
 * cross-source, none same-source.
 *
 * Two titles that do not match are still one event when they are one act's
 * show under two names: see `sameActUnderTwoNames`.
 */
export function sameDayCrossSourceMatch(a: DedupListing, b: DedupListing): boolean {
  if (titlesMatchForDedup(a.title, b.title)) {
    return a.start_at === b.start_at || a.source_url !== b.source_url;
  }
  return sameActUnderTwoNames(a, b);
}

/** What the rules above and below look at in a listing or in a stored row. */
export interface DedupListing {
  title: string;
  start_at: string;
  source_url: string | null;
  /**
   * The venue as its row names it, where the caller knows it; only
   * `sameActUnderTwoNames` asks. A name and not the row's id: each spelling
   * of a hall is a row of its own (lib/venue-pages.ts).
   */
  venue_name?: string | null;
}

/** Shortest act the rule below goes by: "DJ" before a dash names nobody. */
const ACT_MIN_LENGTH = 6;

/**
 * Whose show a title of the form "<act> - <what it is called>" announces, as
 * a comparison key; null for a title without that dash, or with too little
 * before it.
 */
function actOf(title: string): string | null {
  const parts = title.split(/\s[-–—]\s/);
  if (parts.length < 2) return null;
  const act = normalizeTitleForDedup(parts[0]);
  return act.length >= ACT_MIN_LENGTH ? act : null;
}

/** The site a page is on, without "www."; null without a link that reads as one. */
function siteOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

/**
 * Whether two listings are one act's show that two sellers call by different
 * names. Seen live on 2026-12-30: biletix.com's "Baturay Özdemir - Sevgililer
 * Günü Özel" and bubilet.com.tr's "Baturay Özdemir - Maskara", the same
 * evening, hour, hall and price, stood as two cards. Neither title is the
 * beginning or the end of the other, and what follows the dash cannot be
 * compared at all, so `titlesMatchForDedup` has nothing to go on.
 *
 * What the two do share is taken instead, and all of it is required: the
 * same act before the dash, the same instant, the same venue, and two
 * different sellers' sites. An act is not on two stages at once. With any of
 * it different or not known (another hour, an event without a venue, two
 * pages of one seller, which may be two things it sells for one evening) the
 * listings stay apart.
 *
 * The venue matters because what stands before the dash is not always an
 * act: "Yılbaşı Özel - …" is two parties in two places on one night. It is
 * the same venue when the site puts both spellings on one venue page
 * (`venueSlug`); the two rows of this pair carried two venue ids, the
 * sellers writing the hall with and without the city in front.
 */
function sameActUnderTwoNames(a: DedupListing, b: DedupListing): boolean {
  if (Date.parse(a.start_at) !== Date.parse(b.start_at)) return false;
  if (!a.venue_name || !b.venue_name || venueSlug(a.venue_name) !== venueSlug(b.venue_name)) return false;
  const siteA = siteOf(a.source_url);
  const siteB = siteOf(b.source_url);
  if (siteA === null || siteB === null || siteA === siteB) return false;
  const act = actOf(a.title);
  return act !== null && act === actOf(b.title);
}

/**
 * What search engines read about an event page: its <title>, meta
 * description and schema.org Event JSON-LD.
 *
 * The page's visible design leaves the city, date and venue to the layout
 * around the title, but a search result shows only the title and
 * description — so both spell those facts out. The JSON-LD is what makes an
 * event eligible for Google's event listings in search results.
 *
 * Pure functions with no React or Next imports, so lib/event-seo.test.ts can
 * run under plain Node.
 */

import { dayEventDays } from "./day-events";
import { parsePriceTL } from "./event-filters";
import { formatEventHour, splitEventTitle } from "./format-event";
import { venueDisplayName } from "./venue-pages";

const CITY = "Diyarbakır";
const MAX_DESCRIPTION = 160;

type SeoVenue = { name: string; address: string | null; lat: number | null; lng: number | null };

export type SeoEvent = {
  title: string;
  description: string | null;
  start_at: string;
  end_at: string | null;
  price: string | null;
  image_url: string | null;
  source_url: string | null;
  venue: SeoVenue | null;
  category?: { slug: string } | null;
};

function formatIstanbul(iso: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "Europe/Istanbul" }).format(new Date(iso));
}

/**
 * An event's date as a search result words it: "2 Ekim 2026", with
 * `weekday` "2 Ekim 2026 Cuma". An event without an hour that runs several
 * days (lib/day-events.ts) gets all of them, "29-30 Nisan 2027" or
 * "30 Nisan - 2 Mayıs 2027": with hyphens, since the title already parts its
 * pieces with a dash.
 */
function dateText(event: Pick<SeoEvent, "start_at" | "end_at">, weekday: boolean = false): string {
  const days = dayEventDays(event);
  if (!days || days.from === days.to) {
    return formatIstanbul(event.start_at, {
      day: "numeric",
      month: "long",
      year: "numeric",
      ...(weekday ? { weekday: "long" as const } : {}),
    });
  }

  // Day keys are Istanbul dates already: read back at noon UTC, as in
  // lib/format-event.ts.
  const part = (dayKey: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("tr-TR", { ...options, timeZone: "UTC" }).format(new Date(`${dayKey}T12:00:00Z`));
  const last = part(days.to, { day: "numeric", month: "long", year: "numeric" });
  if (days.from.slice(0, 7) === days.to.slice(0, 7)) return `${part(days.from, { day: "numeric" })}-${last}`;
  const sameYear = days.from.slice(0, 4) === days.to.slice(0, 4);
  const first = part(days.from, { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" as const }) });
  return `${first} - ${last}`;
}

/** "Diyarbakır DT" → "Diyarbakır Devlet Tiyatrosu": people search for the name, not the abbreviation. */
function venueName(venue: SeoVenue): string {
  // The venue page's name: one spelling per venue, abbreviations spelled out.
  return venueDisplayName(venue.name);
}

/** The venue, with the city added when its name doesn't already say it. */
function placeText(venue: SeoVenue | null): string {
  if (!venue) return CITY;
  const name = venueName(venue);
  return name.toLocaleLowerCase("tr-TR").includes(CITY.toLocaleLowerCase("tr-TR")) ? name : `${name}, ${CITY}`;
}

/** Some sources repeat the start as the end when they have no real one. */
function realEndAt(event: Pick<SeoEvent, "start_at" | "end_at">): string | null {
  return event.end_at && event.end_at > event.start_at ? event.end_at : null;
}

/**
 * Sources without a real description often repeat the title there, and
 * bubilet's is a "Sanatçılar: …" line that is either a placeholder
 * ("Sanatçı") or the artist the title already names. Neither is worth a
 * search result's 160 characters.
 */
function realDescription(event: Pick<SeoEvent, "title" | "description">): string | null {
  const title = event.title.toLocaleLowerCase("tr-TR");
  const text = (event.description ?? "")
    .split("\n")
    .filter((line) => {
      const artists = line.match(/^\s*Sanatçılar:\s*(.*)$/u)?.[1];
      if (artists === undefined) return true;
      return artists
        .split(",")
        .map((name) => name.trim().toLocaleLowerCase("tr-TR"))
        .some((name) => name && !/^sanatçı(lar)?$/u.test(name) && !title.includes(name));
    })
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  return text && text !== event.title.trim() ? text : null;
}

/**
 * A concert's name the way people search for it: "Evgeny Grinko" and
 * "Rewşan Konseri" both become "… Diyarbakır Konseri". Search Console's
 * top queries are all "<artist> diyarbakır konseri", which the bare title
 * never contained. Null when the title already names the city or isn't a
 * plain artist/concert name we can safely extend.
 */
function concertSearchName(title: string): string | null {
  if (title.toLocaleLowerCase("tr-TR").includes("diyarbakır")) return null;
  const named = title.match(/^(.+?) +Konseri$/iu);
  if (named) return `${named[1]} Diyarbakır Konseri`;
  return /konser/iu.test(title) ? null : `${title} Diyarbakır Konseri`;
}

/**
 * "Hep Yek – 2 Ekim 2026, Diyarbakır Devlet Tiyatrosu", or for a concert
 * "Evgeny Grinko Diyarbakır Konseri – 2 Ekim 2026, Sezai Karakoç …" (the
 * layout adds " | Diyarbakır Etkinlik").
 */
export function eventPageTitle(event: SeoEvent): string {
  const { title } = splitEventTitle(event.title);
  const date = dateText(event);
  const concert = event.category?.slug === "konser" ? concertSearchName(title) : null;
  if (concert) {
    // The city is in the name now; the venue doesn't need it appended.
    return event.venue ? `${concert} – ${date}, ${venueName(event.venue)}` : `${concert} – ${date}`;
  }
  return `${title} – ${date}, ${placeText(event.venue)}`;
}

/**
 * Date, time, place and price first, then as much of the description as
 * fits. An event without an hour gives its day or days and no time.
 */
export function eventMetaDescription(event: SeoEvent): string {
  const { title, subtitle } = splitEventTitle(event.title);
  const hour = formatEventHour(event);
  const when = hour ? `${dateText(event, true)} ${hour}` : dateText(event, true);
  const price = event.price?.trim();
  const parts = [
    `${title}${subtitle ? ` (${subtitle})` : ""}: ${when}, ${placeText(event.venue)}.`,
    price ? `Bilet: ${price}.` : null,
    realDescription(event),
  ].filter(Boolean);
  const text = parts.join(" ");
  return text.length <= MAX_DESCRIPTION ? text : `${text.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…`;
}

/**
 * "Valora Events - Özbilek Garden Etkinlikleri, Diyarbakır" (the layout adds
 * the site's name). The city follows a comma rather than a dash so that it
 * is not a part Google can drop from the result (see lib/category-pages.ts).
 */
export function venuePageTitle(name: string): string {
  return name.toLocaleLowerCase("tr-TR").includes(CITY.toLocaleLowerCase("tr-TR"))
    ? `${name} Etkinlikleri`
    : `${name} Etkinlikleri, ${CITY}`;
}

/**
 * A venue page's description names what is actually on: "… yaklaşan
 * etkinlikler: Sıla (23 Ocak), Emir Can İğrek (3 Şubat) ve 4 etkinlik
 * daha." People searching a venue's name want to know what is on there, and
 * a sentence that is the same for every venue tells them nothing. Each show
 * once, at its first date, soonest first, as many as fit.
 */
export function venueMetaDescription(name: string, events: Pick<SeoEvent, "title" | "start_at">[]): string {
  const place = name.toLocaleLowerCase("tr-TR").includes(CITY.toLocaleLowerCase("tr-TR")) ? name : `${name} (${CITY})`;
  const shows = new Map<string, string>();
  for (const event of [...events].sort((a, b) => a.start_at.localeCompare(b.start_at))) {
    const { title } = splitEventTitle(event.title);
    if (!shows.has(title)) shows.set(title, formatIstanbul(event.start_at, { day: "numeric", month: "long" }));
  }
  if (shows.size === 0) return `${place} etkinlik takvimi: tarih, fiyat ve bilet bağlantılarıyla.`;

  const head = `${place} yaklaşan etkinlikler: `;
  const tail = " Tarih, fiyat ve bilet bağlantılarıyla.";
  const names = [...shows].map(([title, date]) => `${title} (${date})`);
  // As many as fit; the first always goes in, cut short if it must be.
  let listed = 1;
  const text = (count: number) => {
    const rest = names.length - count;
    return `${head}${names.slice(0, count).join(", ")}${rest > 0 ? ` ve ${rest} etkinlik daha` : ""}.`;
  };
  while (listed < names.length && text(listed + 1).length <= MAX_DESCRIPTION) listed++;
  const list = text(listed);
  if (list.length > MAX_DESCRIPTION) return `${list.slice(0, MAX_DESCRIPTION - 1).trimEnd()}…`;
  return list.length + tail.length <= MAX_DESCRIPTION ? `${list}${tail}` : list;
}

/**
 * "2026-10-02T20:00:00+03:00": Istanbul wall-clock time with its offset,
 * which is what schema.org dates should carry. Turkey has had a fixed
 * UTC+3 with no DST since 2016.
 */
function istanbulIsoWithOffset(iso: string): string {
  const local = new Date(new Date(iso).getTime() + 3 * 60 * 60 * 1000);
  return `${local.toISOString().slice(0, 19)}+03:00`;
}

/**
 * Who performs, from what the sources actually say: the touring company of a
 * Devlet Tiyatroları listing (the title's suffix), bubilet's "Sanatçılar:
 * A, B" description, or an "X Konseri" title. Nothing is guessed beyond
 * those; with none of them the field is left out.
 */
function eventPerformers(event: SeoEvent): Performer[] {
  const { title, subtitle } = splitEventTitle(event.title);
  if (subtitle) return [{ "@type": "PerformingGroup", name: subtitle }];

  // bubilet writes "Sanatçılar: Sanatçı" when it has no names: a
  // placeholder, not a performer called "Sanatçı".
  const artists = (event.description?.match(/^Sanatçılar:\s*(.+)$/mu)?.[1] ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name && !/^sanatçı(lar)?$/iu.test(name));
  if (artists.length > 0) return artists.map((name) => ({ "@type": "Person", name }));

  const concert = title.match(/^(.+?)\s+Konseri$/iu)?.[1];
  return concert ? [{ "@type": "Person", name: concert.trim() }] : [];
}

type Performer = { "@type": "Person" | "PerformingGroup"; name: string };

export type EventJsonLd = {
  "@context": "https://schema.org";
  "@type": "Event";
  name: string;
  startDate: string;
  endDate: string;
  eventStatus: string;
  eventAttendanceMode: string;
  location: {
    "@type": "Place";
    name: string;
    address: { "@type": "PostalAddress"; streetAddress?: string; addressLocality: string; addressCountry: "TR" };
    geo?: { "@type": "GeoCoordinates"; latitude: number; longitude: number };
  };
  url: string;
  image?: string[];
  description?: string;
  performer?: Performer[];
  offers?: { "@type": "Offer"; price: number; priceCurrency: "TRY"; url?: string };
};

/** schema.org Event for one event page; `pageUrl` is the page's absolute URL. */
export function eventJsonLd(event: SeoEvent, pageUrl: string): EventJsonLd {
  const { title } = splitEventTitle(event.title);
  const endAt = realEndAt(event);
  // An event without an hour (lib/day-events.ts): schema.org takes a date
  // alone for one, and the stored midnight is not its hour.
  const days = dayEventDays(event);
  const performers = eventPerformers(event);
  const description = realDescription(event);
  const amount = parsePriceTL(event.price);
  const venue = event.venue;

  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: title,
    startDate: days ? days.from : istanbulIsoWithOffset(event.start_at),
    // Most sources give no end time. The start's Istanbul day alone ("ends
    // that day") holds for nearly every listing — evening shows — without
    // inventing a time; only a late show running past midnight is off, by a
    // day boundary, never by a made-up hour.
    endDate: days
      ? days.to
      : endAt
        ? istanbulIsoWithOffset(endAt)
        : istanbulIsoWithOffset(event.start_at).slice(0, 10),
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: {
      "@type": "Place",
      name: venue ? venueName(venue) : CITY,
      address: {
        "@type": "PostalAddress",
        ...(venue?.address ? { streetAddress: venue.address } : {}),
        addressLocality: CITY,
        addressCountry: "TR",
      },
      ...(venue?.lat != null && venue?.lng != null
        ? { geo: { "@type": "GeoCoordinates", latitude: venue.lat, longitude: venue.lng } }
        : {}),
    },
    url: pageUrl,
    ...(event.image_url ? { image: [event.image_url] } : {}),
    ...(description ? { description } : {}),
    ...(performers.length > 0 ? { performer: performers } : {}),
    ...(amount != null
      ? {
          offers: {
            "@type": "Offer",
            price: amount,
            priceCurrency: "TRY",
            ...(event.source_url ? { url: event.source_url } : {}),
          },
        }
      : {}),
  };
}

/**
 * JSON for a <script type="application/ld+json"> tag. Titles and
 * descriptions come from scraped third-party pages, so "<" is escaped:
 * otherwise a "</script>" in the text would end the tag and the rest would
 * run as HTML.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * Whether an event is over as of `floor` (midnight Istanbul today, from
 * getUpcomingFloor): it started before today and has no end time after it.
 * Matches what the listing shows, so a page drops out of the index the day
 * it drops off the listing.
 */
export function isPastEvent(event: Pick<SeoEvent, "start_at" | "end_at">, floor: string): boolean {
  const lastMoment = realEndAt(event) ?? event.start_at;
  return new Date(lastMoment).getTime() < new Date(floor).getTime();
}

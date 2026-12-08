/**
 * Venue pages (app/(public)/mekan/[slug], app/(public)/mekanlar): slugs and
 * display names derived from `venues.name`.
 *
 * There is no slug column. Sources spell the same venue differently
 * ("Diyarbakır Mordem Sanat Merkezi" / "Mordem Sanat Merkezi", "Sezai
 * Karakoç KKM" / "... Kültür ve Kongre Merkezi"), each spelling its own
 * `venues` row; deriving the slug from a normalised name puts those rows on
 * one page without touching the data. Rows that normalise differently stay
 * separate pages.
 */
import { shortVenueName } from "./format-event";

const TURKISH_FOLD: Record<string, string> = {
  ç: "c", Ç: "c", ğ: "g", Ğ: "g", ı: "i", I: "i", İ: "i", ö: "o", Ö: "o", ş: "s", Ş: "s", ü: "u", Ü: "u",
};

function slugify(input: string): string {
  return input
    .split("")
    .map((ch) => TURKISH_FOLD[ch] ?? ch)
    .join("")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** The name a venue page is titled with: abbreviations spelled out, the redundant city prefix dropped. */
export function venueDisplayName(name: string): string {
  // Shorten first: "Diyarbakır DT" must keep its city (it IS the name)
  // before DT is spelled out into two more words.
  return shortVenueName(name.replace(/\s+/g, " ").trim())
    .replace(/(^| )DT(?= |$)/u, "$1Devlet Tiyatrosu")
    .replace(/(^| )KKM(?= |$)/u, "$1Kültür ve Kongre Merkezi");
}

export function venueSlug(name: string): string {
  return slugify(venueDisplayName(name));
}

export type VenueGroup<T> = { slug: string; name: string; venues: T[] };

/**
 * Groups venue rows that share a slug. The group's name is its longest
 * spelling, which is the most complete one.
 */
export function groupVenues<T extends { name: string }>(venues: T[]): VenueGroup<T>[] {
  const groups = new Map<string, VenueGroup<T>>();
  for (const venue of venues) {
    const slug = venueSlug(venue.name);
    if (!slug) continue;
    const name = venueDisplayName(venue.name);
    const group = groups.get(slug);
    if (!group) groups.set(slug, { slug, name, venues: [venue] });
    else {
      group.venues.push(venue);
      if (name.length > group.name.length) group.name = name;
    }
  }
  return [...groups.values()];
}

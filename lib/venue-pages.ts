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

/**
 * Venues the sources spell too differently for normalisation alone: the
 * city's main hall arrives as "Sezai Karakoç KKM", "… Kongre ve Kültür
 * Merkezi", "ÇANDAMED/SEZAİ KARAKOÇ … MERKEZİ", under the municipality's
 * name for it and with a stage name appended — five pages for the venue
 * people search for most. A name containing `key` (compared slugified)
 * belongs to `name`; the first entry that fits wins, so a stage inside a
 * hall is listed before the hall. Add an entry only when the spellings are
 * certainly one place.
 *
 * `replaced` marks a key that is another name for the venue, or a
 * misspelling of it: nothing a visitor should read. An event's page, which
 * otherwise names its venue the way the source wrote it, shows the venue's
 * name for such a spelling (see eventPageVenueName). These keys are listed
 * before the venue's own, so that a spelling with both in it counts too.
 */
type KnownVenue = { key: string; name: string; replaced?: true };

const MAIN_HALL = "Sezai Karakoç Kültür ve Kongre Merkezi";

const KNOWN_VENUES: KnownVenue[] = [
  // The city theatre's stage, inside the main hall and named with it
  // ("Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi"), so it
  // has to come before the hall's entries. Only the theatre's own
  // productions play there; the touring shows are in the hall around it.
  { key: "mehmet-emin-yalcinkaya", name: "Büyükşehir Belediyesi Şehir Tiyatrosu" },
  // The municipality's own name for the main hall, on its event pages:
  // "Çand Amed Kültür ve Kongre Merkezi"; one seller writes both names,
  // "ÇANDAMED/SEZAİ KARAKOÇ …". It had a page of its own beside the hall's;
  // the hall keeps the name the ticket sellers use, which is the one people
  // search for (the project owner's choice, 2026-12-30).
  { key: "cand-amed", name: MAIN_HALL, replaced: true },
  { key: "candamed", name: MAIN_HALL, replaced: true },
  { key: "sezai-karakoc", name: MAIN_HALL },
  { key: "holly-stone", name: "Holly Stone Performance Hall" },
  // Misspelt on one of the ticket seller's event pages.
  { key: "moderm", name: "Mordem Sanat Merkezi", replaced: true },
  { key: "mordem", name: "Mordem Sanat Merkezi" },
  // The state theatre's three stages, as the ticket seller's event pages
  // name them. The main one is inside the Cahit Sıtkı Tarancı centre and is
  // what the city calls "Devlet Tiyatrosu": it stays on the theatre's page,
  // so it has to come before the centre's own entry. The one in Kayapınar is
  // in another district and must not read as the same place.
  { key: "orhan-asena", name: "Diyarbakır Devlet Tiyatrosu" },
  { key: "kayapinar-sahnesi", name: "Devlet Tiyatrosu Kayapınar Sahnesi" },
  { key: "oda-tiyatrosu-dt", name: "Devlet Tiyatrosu Oda Tiyatrosu" },
  // Spelled out in full by another seller, the city prefix was dropped and
  // the theatre had a second page, /mekan/devlet-tiyatrosu.
  { key: "diyarbakir-devlet-tiyatrosu", name: "Diyarbakır Devlet Tiyatrosu" },
  // Arrives as "Cahit Sıtkı", "DT Cahit Sıtkı Tarancı Kültür Merkezi" and with a hall name appended.
  { key: "cahit-sitki", name: "Cahit Sıtkı Tarancı Kültür Merkezi" },
  // Every faculty hall and campus stage: one page for the university.
  { key: "dicle-uni", name: "Dicle Üniversitesi" },
];

/**
 * A second name a venue goes by, for its page to mention: someone who knows
 * the place by that name can then tell it is the same one, and a search for
 * the name can find the page. `note` is the line the page shows. Keyed by
 * the venue's own name. A misspelling is not a second name.
 */
const OTHER_NAMES = new Map<string, { name: string; note: string }>([
  // The municipality's name for the building (see KNOWN_VENUES). The page
  // stays under the sellers' name and says this in a line: the project
  // owner's choice, 2026-12-30.
  [
    MAIN_HALL,
    {
      name: "Çand Amed Kültür ve Kongre Merkezi",
      note: "Belediye duyurularında Çand Amed Kültür ve Kongre Merkezi olarak geçer.",
    },
  ],
]);

function knownVenue(name: string): KnownVenue | undefined {
  const folded = slugify(name);
  return KNOWN_VENUES.find((venue) => folded.includes(venue.key));
}

/** The name a venue page is titled with: abbreviations spelled out, the redundant city prefix dropped. */
export function venueDisplayName(name: string): string {
  const known = knownVenue(name);
  if (known) return known.name;

  // Shorten first: "Diyarbakır DT" must keep its city (it IS the name)
  // before DT is spelled out into two more words.
  return shortVenueName(name.replace(/\s+/g, " ").trim())
    .replace(/(^| )DT(?= |$)/u, "$1Devlet Tiyatrosu")
    .replace(/(^| )KKM(?= |$)/u, "$1Kültür ve Kongre Merkezi");
}

export function venueSlug(name: string): string {
  return slugify(venueDisplayName(name));
}

/**
 * The second name of the venue this spelling belongs to, with the line its
 * page shows; null for a venue with one name.
 */
export function venueOtherName(name: string): { name: string; note: string } | null {
  return OTHER_NAMES.get(venueDisplayName(name)) ?? null;
}

/**
 * The venue as an event's own page names it: the way its source wrote it.
 * That says more than the venue page's name does: which hall of the main
 * hall, which stage of the theatre, and for the city theatre's stage, which
 * building it is in. A spelling that is only another name for the venue, or
 * a misspelling of it, says nothing more: the venue's name is shown instead.
 */
export function eventPageVenueName(name: string): string {
  const known = knownVenue(name);
  return known?.replaced ? known.name : name;
}

/**
 * Where a venue page's old address leads now, or null when the address is
 * right as it is, or is nobody's. An address is made from the venue's name,
 * so a spelling that is folded into another page leaves its address behind:
 * /mekan/cand-amed-kultur-ve-kongre-merkezi was in the sitemap until the
 * municipality's name for the main hall joined the hall's page. Only the
 * known venues are followed. A slug with one of their keys in it can be no
 * other venue's page, since any name that has the key is on theirs.
 */
export function movedVenueSlug(slug: string): string | null {
  const known = KNOWN_VENUES.find((venue) => slug.includes(venue.key));
  if (!known) return null;
  const current = slugify(known.name);
  return current === slug ? null : current;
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

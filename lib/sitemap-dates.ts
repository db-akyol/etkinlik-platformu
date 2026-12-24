/**
 * Last-modified dates for the sitemap (app/sitemap.ts).
 *
 * Google reads a sitemap's dates only while they prove accurate: it checks
 * them against what it finds on the page, and a sitemap whose dates are
 * always "now" is one it stops believing altogether. So each date the
 * sitemap gives is the last time that page really changed, as far as the
 * data can tell, and stays the same from one fetch of the sitemap to the
 * next.
 */

/**
 * When the markup of every page last changed in a way a crawler reads. On
 * 22 December 2026 the title, description, canonical link and icon moved
 * into <head>; they had been streamed into <body>, where Google ignored the
 * canonical. Pages that already existed carry this date, so that a crawler
 * which last read one in November knows to read it again.
 *
 * Move it forward when a template change alters what search engines read
 * from pages that already exist (their <head>, structured data, headings or
 * links). Not for styling, and not on every deploy.
 */
export const MARKUP_CHANGED_AT = "2026-12-22T13:40:00+03:00";

/** The latest of the given instants; missing and unreadable ones are skipped. */
export function latestDate(...values: (string | Date | null | undefined)[]): Date | undefined {
  let latest: Date | undefined;
  for (const value of values) {
    if (!value) continue;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) continue;
    if (!latest || date > latest) latest = date;
  }
  return latest;
}

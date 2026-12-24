import type { MetadataRoute } from "next";
import { getUpcomingFloor } from "@/lib/event-filters";
import { getSiteUrl } from "@/lib/site-url";
import { latestDate, MARKUP_CHANGED_AT } from "@/lib/sitemap-dates";
import { createClient } from "@/lib/supabase/server";
import { venueSlug } from "@/lib/venue-pages";

// Same reason every public page carries this: the scraper cron writes straight
// to Supabase twice a day and never goes through Next, so a sitemap generated
// at build time would freeze at whatever events existed when the last deploy
// happened — which is exactly the content this file exists to advertise.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getSiteUrl();

  // The listing and its category pages (added below) are the only
  // non-event pages worth indexing. /giris and /kayit are
  // forms with no content, /favoriler needs a session, and /offline is a PWA
  // fallback — robots.ts tells crawlers to skip them rather than listing them
  // here with a low priority.
  const entries: MetadataRoute.Sitemap = [];

  // Upcoming events only — the same cut-off as the listing. Past events'
  // pages stay reachable but carry `noindex` (see isPastEvent in
  // lib/event-seo.ts); listing them here asked crawlers to spend their time
  // on shows that already happened, and by October 2026 those were half the
  // sitemap.
  const floor = getUpcomingFloor();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select("id, created_at, category:categories(slug), venue:venues(name)")
    .eq("status", "approved")
    .or(`start_at.gte.${floor},end_at.gte.${floor}`)
    .order("start_at", { ascending: true })
    .returns<{ id: string; created_at: string | null; category: { slug: string } | null; venue: { name: string } | null }[]>();

  const events = data ?? [];

  // Every `lastModified` below is a real time, never "now" (see
  // lib/sitemap-dates.ts for why). `created_at` is when an event first
  // appeared: `events` has no `updated_at` column (see 0001_init.sql) and
  // scrapers re-upsert rows in place, so a later change to a row goes
  // unseen. It is a hint to crawlers, not a guarantee.
  const newestOf = (rows: typeof events) => latestDate(...rows.map((event) => event.created_at));
  // A listing changes when an event is added, and each day when the events
  // that have passed drop off the top of it; `floor` is today's midnight.
  const listingModified = (rows: typeof events) => latestDate(newestOf(rows), floor, MARKUP_CHANGED_AT);

  entries.push({ url: base, lastModified: listingModified(events), changeFrequency: "hourly", priority: 1 });

  if (error) {
    // A sitemap that is missing its event URLs still beats a 500, which some
    // crawlers cache as "this site has no sitemap".
    console.error("[sitemap] approved event lookup failed:", error);
    return entries;
  }

  entries.push({
    url: `${base}/bu-hafta-sonu`,
    lastModified: listingModified(events),
    changeFrequency: "daily",
    priority: 0.9,
  });

  // One page per category that has something coming up — an empty category
  // page is nothing worth sending a crawler to.
  const categorySlugs = [...new Set(events.flatMap((event) => (event.category ? [event.category.slug] : [])))];
  for (const slug of categorySlugs.sort()) {
    entries.push({
      url: `${base}/kategori/${slug}`,
      lastModified: listingModified(events.filter((event) => event.category?.slug === slug)),
      changeFrequency: "daily",
      priority: 0.9,
    });
  }

  // Venue pages, likewise only for venues with something coming up. These
  // are dated by their newest event alone: most venues go weeks between
  // events, and saying each one changed today would not be true.
  const slugOf = (event: (typeof events)[number]) => (event.venue ? venueSlug(event.venue.name) : "");
  const venueSlugs = [...new Set(events.map(slugOf).filter(Boolean))];
  if (venueSlugs.length > 0) {
    entries.push({
      url: `${base}/mekanlar`,
      lastModified: latestDate(newestOf(events), MARKUP_CHANGED_AT),
      changeFrequency: "daily",
      priority: 0.7,
    });
  }
  for (const slug of venueSlugs.sort()) {
    entries.push({
      url: `${base}/mekan/${slug}`,
      lastModified: latestDate(newestOf(events.filter((event) => slugOf(event) === slug)), MARKUP_CHANGED_AT),
      changeFrequency: "daily",
      priority: 0.8,
    });
  }

  for (const event of events) {
    entries.push({
      url: `${base}/etkinlik/${event.id}`,
      lastModified: latestDate(event.created_at, MARKUP_CHANGED_AT),
      changeFrequency: "weekly",
      priority: 0.8,
    });
  }

  return entries;
}

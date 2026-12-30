/**
 * The public pages' shared reads — the active city, the categories, the
 * upcoming events, the Amedspor fixtures — served from Next's data cache.
 *
 * Every visitor sees the same rows here, and they change twice a day when
 * the scraper runs, yet each page view used to fetch them again over
 * several round trips to the database. They are now read at most once per
 * `PUBLIC_DATA_REVALIDATE_SECONDS`; a scrape shows up within that window,
 * and admin edits clear the cache at once (`revalidateTag` in
 * app/admin/actions.ts).
 *
 * Anything per visitor (the session, favorites) stays out of this file and
 * is still read on every request.
 *
 * The cache answers with what it holds while it refreshes, however old that
 * is, so what the scraper changes (events, fixtures, venues) is also bounded
 * by `PUBLIC_DATA_MAX_AGE_SECONDS`: a copy older than that is not served and
 * the database is asked directly (see lib/bounded-read.ts). The city and the
 * categories change only by hand and are left as they are.
 *
 * The functions throw on a failed query, so a failure is never cached;
 * callers turn that into their own error state.
 */
import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { EventWithRelations } from "@/components/EventCard";
import { boundedRead, type TimedCopy } from "@/lib/bounded-read";
import { isStillUpcoming } from "@/lib/day-events";
import type { Category, City, Database, Match, Venue } from "@/lib/supabase/types";

export const PUBLIC_DATA_TAG = "public-data";
export const PUBLIC_DATA_REVALIDATE_SECONDS = 300;
/**
 * The oldest copy a visitor is shown. An hour keeps a page that is opened
 * now and then as fast as the cache makes it, while one nobody has opened
 * for days is read afresh; the scraper runs twice a day.
 */
export const PUBLIC_DATA_MAX_AGE_SECONDS = 3600;

// Keep this in sync with EventWithRelations in components/EventCard.tsx.
const EVENT_SELECT =
  "*, venue:venues(id, name, address, lat, lng), category:categories(id, name, slug)" as const;

/**
 * A client with no session: these reads are the anonymous visitor's, and a
 * cached function must not read cookies.
 */
function publicClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}

const cacheOptions = { revalidate: PUBLIC_DATA_REVALIDATE_SECONDS, tags: [PUBLIC_DATA_TAG] };

/**
 * `read` from the cache, but never a copy older than
 * `PUBLIC_DATA_MAX_AGE_SECONDS`. The cached value carries the time it was
 * read; `key` names the entry and must be the reader's own, because the
 * function the cache sees is the same wrapper for every reader.
 */
function cachedWithin<Args extends unknown[], T>(read: (...args: Args) => Promise<T>, key: string) {
  const cached = unstable_cache(
    async (...args: Args): Promise<TimedCopy<T>> => ({ value: await read(...args), readAt: Date.now() }),
    [key, "timed"],
    cacheOptions,
  );
  return boundedRead(cached, read, PUBLIC_DATA_MAX_AGE_SECONDS * 1000);
}

export type ActiveCity = Pick<City, "id" | "name">;

export const getActiveCity = unstable_cache(
  async (): Promise<ActiveCity | null> => {
    const { data, error } = await publicClient()
      .from("cities")
      .select<"id, name", ActiveCity>("id, name")
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  ["active-city"],
  cacheOptions,
);

export const getCategories = unstable_cache(
  async (): Promise<Category[]> => {
    const { data, error } = await publicClient()
      .from("categories")
      .select<"id, name, slug", Category>("id, name, slug")
      .order("name", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },
  ["categories"],
  cacheOptions,
);

/**
 * A city's approved events starting at or after `floor` (an ISO instant,
 * see `getUpcomingFloor`), soonest first. `floor` is part of the cache key,
 * so the list rolls over with the day.
 *
 * Also the events without an hour that began before `floor` and are not
 * over: a symposium on its second day (lib/day-events.ts). The query asks
 * for everything that ends at or after `floor` to find them; `isStillUpcoming`
 * then drops the rest of those, a night that ran past midnight for one.
 */
export const getUpcomingEvents = cachedWithin(
  async (cityId: string, floor: string): Promise<EventWithRelations[]> => {
    const { data, error } = await publicClient()
      .from("events")
      .select<typeof EVENT_SELECT, EventWithRelations>(EVENT_SELECT)
      .eq("status", "approved")
      .eq("city_id", cityId)
      .or(`start_at.gte.${floor},end_at.gte.${floor}`)
      .order("start_at", { ascending: true });
    if (error) throw error;
    return (data ?? []).filter((event) => isStillUpcoming(event, floor));
  },
  "upcoming-events",
);

/**
 * One approved event with its venue and category, or null. Each event is its
 * own cache entry, and most are opened rarely: this is the read the age
 * limit matters for most.
 */
export const getApprovedEvent = cachedWithin(
  async (id: string): Promise<EventWithRelations | null> => {
    const { data, error } = await publicClient()
      .from("events")
      .select<typeof EVENT_SELECT, EventWithRelations>(EVENT_SELECT)
      .eq("id", id)
      .eq("status", "approved")
      .maybeSingle();
    if (error) throw error;
    return data;
  },
  "approved-event",
);

export type BannerMatch = Pick<
  Match,
  "home_team" | "away_team" | "is_home" | "start_at" | "stadium" | "city" | "competition" | "tentative" | "source_url"
> & {
  /** The match's own event page, for home matches the scraper also lists as events. */
  eventId: string | null;
};

/**
 * Amedspor fixtures kicking off after `since` (an ISO instant), soonest
 * first. Callers pass a coarse `since` — it is part of the cache key.
 */
export const getMatchesSince = cachedWithin(
  async (since: string, limit: number): Promise<BannerMatch[]> => {
    const supabase = publicClient();
    const { data, error } = await supabase
      .from("matches")
      .select("home_team, away_team, is_home, start_at, stadium, city, competition, tentative, source_url")
      .gt("start_at", since)
      .order("start_at", { ascending: true })
      .limit(limit)
      .returns<Omit<BannerMatch, "eventId">[]>();
    if (error) throw error;

    const matches = data ?? [];
    const homeUrls = matches.filter((match) => match.is_home).map((match) => match.source_url);
    const eventIdByUrl = new Map<string, string>();
    if (homeUrls.length > 0) {
      const { data: events } = await supabase
        .from("events")
        .select("id, source_url")
        .eq("status", "approved")
        .in("source_url", homeUrls)
        .returns<{ id: string; source_url: string | null }[]>();
      for (const event of events ?? []) {
        if (event.source_url) eventIdByUrl.set(event.source_url, event.id);
      }
    }

    return matches.map((match) => ({ ...match, eventId: eventIdByUrl.get(match.source_url) ?? null }));
  },
  "matches-since",
);

/** Awaits a cached read without throwing: `{ data, error }`, as the Supabase client returns. */
export async function settle<T>(read: Promise<T>): Promise<{ data: T | null; error: unknown }> {
  try {
    return { data: await read, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

export type CityVenue = Pick<Venue, "id" | "name" | "address" | "lat" | "lng">;

/** The scraper adds a row for every new spelling of a venue, so these are bounded like the events. */
export const getCityVenues = cachedWithin(
  async (cityId: string): Promise<CityVenue[]> => {
    const { data, error } = await publicClient()
      .from("venues")
      .select("id, name, address, lat, lng")
      .eq("city_id", cityId)
      .returns<CityVenue[]>();
    if (error) throw error;
    return data ?? [];
  },
  "city-venues",
);

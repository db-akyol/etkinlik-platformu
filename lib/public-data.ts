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
 * The functions throw on a failed query, so a failure is never cached;
 * callers turn that into their own error state.
 */
import { unstable_cache } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import type { EventWithRelations } from "@/components/EventCard";
import type { Category, City, Database, Match, Venue } from "@/lib/supabase/types";

export const PUBLIC_DATA_TAG = "public-data";
export const PUBLIC_DATA_REVALIDATE_SECONDS = 300;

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
 */
export const getUpcomingEvents = unstable_cache(
  async (cityId: string, floor: string): Promise<EventWithRelations[]> => {
    const { data, error } = await publicClient()
      .from("events")
      .select<typeof EVENT_SELECT, EventWithRelations>(EVENT_SELECT)
      .eq("status", "approved")
      .eq("city_id", cityId)
      .gte("start_at", floor)
      .order("start_at", { ascending: true });
    if (error) throw error;
    return data ?? [];
  },
  ["upcoming-events"],
  cacheOptions,
);

/** One approved event with its venue and category, or null. */
export const getApprovedEvent = unstable_cache(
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
  ["approved-event"],
  cacheOptions,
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
export const getMatchesSince = unstable_cache(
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
  ["matches-since"],
  cacheOptions,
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

export const getCityVenues = unstable_cache(
  async (cityId: string): Promise<CityVenue[]> => {
    const { data, error } = await publicClient()
      .from("venues")
      .select("id, name, address, lat, lng")
      .eq("city_id", cityId)
      .returns<CityVenue[]>();
    if (error) throw error;
    return data ?? [];
  },
  ["city-venues"],
  cacheOptions,
);

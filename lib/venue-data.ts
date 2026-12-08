/**
 * Data access for the venue pages: the active city's venues grouped by slug
 * (see lib/venue-pages.ts), with each group's upcoming events.
 */
import type { EventWithRelations } from "@/components/EventCard";
import { getUpcomingFloor } from "@/lib/event-filters";
import { createClient } from "@/lib/supabase/server";
import type { City, Venue } from "@/lib/supabase/types";
import { groupVenues, type VenueGroup } from "@/lib/venue-pages";

// Keep this in sync with EventWithRelations in components/EventCard.tsx.
const EVENT_SELECT =
  "*, venue:venues(id, name, address, lat, lng), category:categories(id, name, slug)" as const;

export type VenueRow = Pick<Venue, "id" | "name" | "address" | "lat" | "lng">;

export type VenueWithEvents = VenueGroup<VenueRow> & { events: EventWithRelations[] };

/**
 * Every venue group in the active city with its upcoming approved events,
 * soonest first. Throws on a failed query: callers render an error state
 * rather than "no venues".
 */
export async function getVenuesWithEvents(): Promise<VenueWithEvents[]> {
  const supabase = await createClient();
  const { data: city, error: cityError } = await supabase
    .from("cities")
    .select<"id", Pick<City, "id">>("id")
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();
  if (cityError) throw cityError;
  if (!city) return [];

  const [{ data: venues, error: venuesError }, { data: events, error: eventsError }] = await Promise.all([
    supabase.from("venues").select("id, name, address, lat, lng").eq("city_id", city.id).returns<VenueRow[]>(),
    supabase
      .from("events")
      .select<typeof EVENT_SELECT, EventWithRelations>(EVENT_SELECT)
      .eq("status", "approved")
      .eq("city_id", city.id)
      .not("venue_id", "is", null)
      .gte("start_at", getUpcomingFloor())
      .order("start_at", { ascending: true }),
  ]);
  if (venuesError) throw venuesError;
  if (eventsError) throw eventsError;

  return groupVenues(venues ?? []).map((group) => {
    const ids = new Set(group.venues.map((venue) => venue.id));
    return { ...group, events: (events ?? []).filter((event) => event.venue_id && ids.has(event.venue_id)) };
  });
}

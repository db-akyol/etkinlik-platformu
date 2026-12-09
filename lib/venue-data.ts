/**
 * Data access for the venue pages: the active city's venues grouped by slug
 * (see lib/venue-pages.ts), with each group's upcoming events.
 */
import type { EventWithRelations } from "@/components/EventCard";
import { getUpcomingFloor } from "@/lib/event-filters";
import { getActiveCity, getCityVenues, getUpcomingEvents } from "@/lib/public-data";
import type { Venue } from "@/lib/supabase/types";
import { groupVenues, type VenueGroup } from "@/lib/venue-pages";

export type VenueRow = Pick<Venue, "id" | "name" | "address" | "lat" | "lng">;

export type VenueWithEvents = VenueGroup<VenueRow> & { events: EventWithRelations[] };

/**
 * Every venue group in the active city with its upcoming approved events,
 * soonest first. Throws on a failed query: callers render an error state
 * rather than "no venues".
 */
export async function getVenuesWithEvents(): Promise<VenueWithEvents[]> {
  const city = await getActiveCity();
  if (!city) return [];

  const [venues, events] = await Promise.all([getCityVenues(city.id), getUpcomingEvents(city.id, getUpcomingFloor())]);

  return groupVenues(venues).map((group) => {
    const ids = new Set(group.venues.map((venue) => venue.id));
    return { ...group, events: events.filter((event) => event.venue_id && ids.has(event.venue_id)) };
  });
}

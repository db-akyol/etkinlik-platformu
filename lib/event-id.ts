/**
 * Whether `id` has the shape of an event's id, a UUID as the database
 * writes it.
 *
 * Anything else in /etkinlik/<id> — a link cut short, "undefined", a guess —
 * can never be an event. The database will not even compare it: it answers
 * with an error, not with "no such row", which the page takes for an outage.
 */
export function isEventId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
}

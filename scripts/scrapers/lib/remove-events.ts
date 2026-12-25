/**
 * Deletes events from the site: the one place the scrape run does.
 *
 * Used for the events their source has stopped listing (see withdrawn.ts
 * for how those are found and when they are due). They are deleted rather
 * than hidden: upsert-event.ts never touches the status of a row it
 * updates, so a hidden row would stay hidden if its source listed the same
 * session again, while a deleted one is simply stored anew. Deleting an
 * event also deletes the favourites pointing at it (on delete cascade).
 */
import type { SupabaseAdminClient } from "./supabase-admin";

/**
 * Deletes the events with these ids, each only while it is still what the
 * check judged: a scraped, published event that has not begun. Answers with
 * the ids that were actually deleted.
 */
export async function removeEvents(
  supabase: SupabaseAdminClient,
  ids: string[],
  now: Date = new Date(),
): Promise<{ removed: string[] } | { error: unknown }> {
  if (ids.length === 0) return { removed: [] };

  const { data, error } = await supabase
    .from("events")
    .delete()
    .in("id", ids)
    .eq("source_type", "scraped")
    .eq("status", "approved")
    .gt("start_at", now.toISOString())
    .select("id");
  if (error) return { error };

  return { removed: (data ?? []).map((row) => row.id as string) };
}

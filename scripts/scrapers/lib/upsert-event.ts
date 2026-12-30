/**
 * Upserts one scraped event, enforcing two MVP-critical rules from
 * docs/plan.md no matter what a parser passes in:
 *
 *  1. `source_type` is always forced to `"scraped"` here — never trust a
 *     parser to set it correctly, since a bug that let scraped data in as
 *     `"manual"` would skip moderation entirely.
 *  2. `status` is always forced to `"approved"` — the project owner decided
 *     a manual approve/reject queue serves no purpose for these sources: all
 *     current parsers (biletinial.ts, biletix.ts) pull from official ticket
 *     vendors, there's no realistic reason to reject one of their listings,
 *     and requiring a click per event just to publish ~100+ real events
 *     twice a day is pure toil. `admin_users`-gated RLS write access (see
 *     supabase/migrations/0002_...) is still the actual security boundary
 *     here, not this approval step.
 *     NOTE for future low-trust sources (e.g. the Instagram-based scraping
 *     mentioned in docs/plan.md): unlike an official vendor's structured
 *     feed, a scraped Instagram caption is much more likely to be
 *     garbled/wrong/spam, so blanket-approving THOSE the same way would
 *     defeat the point of moderation — that source should force
 *     `status: "pending"` explicitly rather than reuse this default as-is.
 *
 * --- Dedup key: (title, start_at) only — NOT venue_id ---------------------
 *
 * The dedup key used to be (title, start_at, venue_id) via an expression
 * index (`coalesce(venue_id, <sentinel>)`, to make null venue_ids collide
 * instead of being treated as distinct). That caught duplicates WITHIN one
 * source, but the same real event scraped from biletinial.com AND
 * biletix.com kept landing as two rows, because each site spells the same
 * venue's name slightly differently ("... Kültür ve Kongre Merkezi" vs
 * "... KKM") — resolve-refs.ts's exact-match venue resolution then creates
 * two different `venues` rows, i.e. two different venue_ids, for what is
 * unambiguously the same event. Confirmed empirically: well over a dozen
 * biletinial/biletix pairs matched exactly on title AND start_at (down to
 * the second) and differed ONLY in venue_id. See
 * supabase/migrations/0003_dedup_by_title_start_at.sql.
 *
 * Dropping venue_id from the key accepts a vanishingly small risk (two
 * genuinely different events sharing both an exact title string and the
 * exact same start timestamp, in the same city) in exchange for actually
 * fixing those duplicate listings. It does NOT solve the harder problem of
 * two sites wording the same event's TITLE differently (e.g. "Dedublüman"
 * vs "Dedublüman Konseri") — that's real fuzzy matching, deliberately still
 * out of scope; every source observed so far has used the same plain title
 * text, so this hasn't come up in practice yet.
 *
 * (title, start_at) is also now a plain, non-expression unique index, so a
 * real atomic `ON CONFLICT` upsert is possible — but deliberately NOT used
 * here: PostgREST's `.upsert()` would set every payload column (including
 * `status`) on conflict, which would silently undo an admin's manual
 * "reject" on the next re-scrape (see the comment below). The manual
 * select-then-insert-or-update below trades a small amount of non-atomicity
 * (acceptable for an MVP cron running twice a day, not at higher
 * concurrency) for the ability to leave `status` alone on update.
 *
 * --- Fallback lookup: same start_at, normalized title ----------------------
 *
 * The exact-match lookup above still misses the "worded differently" case
 * this file used to only warn about hypothetically — adding bubilet.ts made
 * it a real, visible bug: "Büyük Afrika Sirki" (biletix) and "Büyük Afrika
 * Sirki Oyunu" (bubilet) at the identical start_at listed as two cards on
 * the live site (confirmed 2026-09-16). When the exact match finds nothing,
 * a second query fetches every row at that same `start_at` (small — one
 * timestamp, not a table scan) and compares `normalizeTitleForDedup(title)`
 * for equality or containment (handles a source appending extra context,
 * e.g. "Mustafa Keser Sizlerle" vs "...Sizlerle - Diyarbakır"). This is
 * still not real fuzzy matching — two unrelated events that happen to share
 * both a normalized-equal title AND the exact same start_at would collide,
 * but that's the same accepted risk the plain (title, start_at) key already
 * carries, just extended slightly.
 *
 * --- Third fallback: same calendar day, different source ------------------
 *
 * The `start_at`-bucketed fallback above still missed real duplicates where
 * two sources report the SAME event at DIFFERENT clock times — confirmed
 * live on 2026-09-16: "Dedublüman" (biletix) / "Dedublüman Konseri"
 * (bubilet) 60 minutes apart, "Büyük Afrika Sirki" (biletinial vs. biletix)
 * 120 minutes apart, several more. Sources disagree about doors-vs-showtime
 * or just round differently; they don't disagree about the date. So when
 * the same-start_at fallback also finds nothing, a third query fetches every
 * row on the same Istanbul calendar day and looks for a fuzzy title match
 * from a DIFFERENT source_url — see `sameDayCrossSourceMatch` in
 * normalize.ts for why "different source" is required (a single source's own
 * page can legitimately list two real same-day sessions, e.g. a matinee and
 * an evening show, which must NOT collapse into one row).
 */
import type { EventRow } from "../../../lib/supabase/types";
import {
  istanbulCalendarDate,
  istanbulCalendarDayRangeUtc,
  sameDayCrossSourceMatch,
  titlesMatchForDedup,
} from "./normalize";
import type { SupabaseAdminClient } from "./supabase-admin";

export type UpsertScrapedEventInput = Omit<EventRow, "id" | "created_at" | "status">;

export type UpsertScrapedEventResult =
  | { action: "inserted" | "updated"; id: string }
  | { action: "error"; error: unknown };

const written = new Set<string>();
const listed = new Set<string>();

/**
 * The ids of the event rows written so far in this process, by any source.
 * Once every source has run, run-all.ts compares them with the stored
 * events: an upcoming one that nothing wrote is one its source has stopped
 * listing (see lib/withdrawn.ts). Kept here because every write of a scraped
 * event comes through this file, whichever source it is for.
 */
export function writtenEventIds(): ReadonlySet<string> {
  return written;
}

/**
 * The event pages the sources have listed so far in this process: the
 * `source_url` of everything handed to upsertScrapedEvent, whichever row it
 * ended up in. For a source whose scraper stores one date per event, the
 * page still being listed is all that is known about its other sessions.
 */
export function listedSourceUrls(): ReadonlySet<string> {
  return listed;
}

/**
 * Finds an existing row matching `title`/`start_at`, exact first, then
 * falling back to a normalized-title comparison among rows at the same
 * `start_at` — see the file header's "Fallback lookup" section.
 *
 * `startAt` is given for a row found under another start than the one asked
 * for (the same-day fallback): that row's own.
 */
async function findExistingEvent(
  supabase: SupabaseAdminClient,
  title: string,
  startAt: string,
  sourceUrl: string | null,
): Promise<{ id: string; startAt?: string } | null | { error: unknown }> {
  const { data: exact, error: exactError } = await supabase
    .from("events")
    .select("id")
    .eq("title", title)
    .eq("start_at", startAt)
    .maybeSingle();

  if (exactError) return { error: exactError };
  if (exact) return exact;

  const { data: sameTime, error: sameTimeError } = await supabase
    .from("events")
    .select("id, title")
    .eq("start_at", startAt);

  if (sameTimeError) return { error: sameTimeError };

  const fuzzyMatch = (sameTime ?? []).find((row) => titlesMatchForDedup(title, row.title as string));
  if (fuzzyMatch) return { id: fuzzyMatch.id as string };

  const day = istanbulCalendarDate(startAt);
  const { start, end } = istanbulCalendarDayRangeUtc(day);
  const { data: sameDay, error: sameDayError } = await supabase
    .from("events")
    .select("id, title, start_at, source_url")
    .gte("start_at", start)
    .lte("start_at", end);

  if (sameDayError) return { error: sameDayError };

  const crossSourceMatch = (sameDay ?? []).find((row) =>
    sameDayCrossSourceMatch(
      { title, start_at: startAt, source_url: sourceUrl },
      {
        title: row.title as string,
        start_at: row.start_at as string,
        source_url: row.source_url as string | null,
      },
    ),
  );

  return crossSourceMatch
    ? { id: crossSourceMatch.id as string, startAt: crossSourceMatch.start_at as string }
    : null;
}

export async function upsertScrapedEvent(
  supabase: SupabaseAdminClient,
  event: UpsertScrapedEventInput,
): Promise<UpsertScrapedEventResult> {
  const payload: Omit<EventRow, "id" | "created_at"> = {
    ...event,
    source_type: "scraped",
    status: "approved",
  };

  if (payload.source_url) listed.add(payload.source_url);

  // Manual select-then-insert-or-update on the same (title, start_at) key
  // events_dedup_idx dedupes on — see the file header for why this doesn't
  // use a DB-level `.upsert()` despite a matching plain index now existing.
  const existing = await findExistingEvent(supabase, payload.title, payload.start_at, payload.source_url);

  if (existing && "error" in existing) {
    return { action: "error", error: existing.error };
  }

  if (existing) {
    // Deliberately NOT `status` here: an admin may have hand-rejected this
    // exact row (bad data, a duplicate they spotted, whatever) via /admin's
    // reject action. Re-scraping the same title/start_at/venue on the next
    // cron run must refresh its content (price/description/image can
    // legitimately change) WITHOUT silently resurrecting it as "approved"
    // and undoing that decision.
    //
    // Also NOT `title`: a fuzzy match (see findExistingEvent) can find a row
    // whose title is a *different* string from this run's — overwriting it
    // would make the displayed title flip-flop between sources depending on
    // scrape order. Whichever source's wording was inserted first wins
    // permanently. (For an exact match this is a no-op: the strings are
    // already identical.)
    //
    // And nothing this source left empty: an empty field is a source that
    // does not say, not one that says "none". Every source that lists the
    // event writes the same row, in the order run-all.ts runs them, so the
    // last one would otherwise wipe what an earlier one knew. Seen
    // 2026-12-30: the municipality gives no price and no end time for its
    // plays and runs after the ticket seller that gives both, and every run
    // ended with them gone again.
    //
    // One empty field is still written: the end time, when the row was found
    // under another start. The stored end came with the start it replaces
    // and could fall before the new one.
    const { status: _status, title: _title, ...content } = payload;
    const startMoved =
      existing.startAt !== undefined && Date.parse(existing.startAt) !== Date.parse(payload.start_at);
    const updateFields = Object.fromEntries(
      Object.entries(content).filter(([field, value]) => value !== null || (field === "end_at" && startMoved)),
    ) as Partial<typeof content>;
    const { error: updateError } = await supabase
      .from("events")
      .update(updateFields)
      .eq("id", existing.id);

    if (updateError) return { action: "error", error: updateError };
    written.add(existing.id);
    return { action: "updated", id: existing.id };
  }

  const { data: inserted, error: insertError } = await supabase
    .from("events")
    .insert(payload)
    .select("id")
    .single();
  if (insertError) return { action: "error", error: insertError };

  const id = inserted.id as string;
  written.add(id);
  return { action: "inserted", id };
}

/**
 * Finds the stored events their source has stopped listing.
 *
 * A source that moves a show to another day, or cancels it, simply lists
 * the new session and drops the old one. The scraper stores what it is
 * shown, so the old session stayed on the site beside the new one, for a
 * date nobody could attend. Nothing here changes a row: it only says which
 * rows those are, once every source has run (see run-all.ts).
 *
 * "Listed" means written during this run by any source (upsert-event.ts
 * remembers the rows it writes): two sources selling the same show share
 * one row, which carries the link of whichever stored it first, and the
 * other one still listing it is enough.
 *
 * How much a source's silence says depends on how its scraper reads it.
 * Where every session is read, a session that was not written is gone.
 * Where one date is read for each event, it may only be hidden behind an
 * earlier date of the same event, so nothing is said until the event's
 * page has left the listing altogether.
 */

/** A stored event, as far as this check needs to know it. */
export interface StoredEvent {
  id: string;
  title: string;
  start_at: string;
  source_url: string | null;
}

/** A source whose whole listing was read this run. */
export interface JudgedSource {
  name: string;
  /** The hosts its events link to; a subdomain of one counts as that host. */
  hosts: string[];
  /**
   * True when a run reads every session the source lists; false when it
   * reads one date for each event, so that only an event whose page is gone
   * from the listing can be called withdrawn.
   */
  everySession: boolean;
}

/** What the sources showed in this run (kept by upsert-event.ts). */
export interface SeenThisRun {
  /** The rows that were written, by any source. */
  eventIds: ReadonlySet<string>;
  /** The event pages that were listed, whichever row they were written to. */
  sourceUrls: ReadonlySet<string>;
}

export interface WithdrawnReport {
  /** Upcoming events no source listed this run, soonest first. */
  withdrawn: { source: string; event: StoredEvent }[];
  /** Sources with so many missing that their answer is doubted instead. */
  doubted: { source: string; missing: number; stored: number }[];
}

/**
 * How many of a source's `stored` upcoming events may be missing before the
 * listing is doubted rather than the events: a quarter, and never fewer
 * than three. Shows are moved and cancelled a few at a time; a source that
 * loses a third of them between two runs has more likely answered with
 * half a page.
 */
const believableMissing = (stored: number) => Math.max(3, Math.floor(stored / 4));

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

const isOn = (host: string, sourceHost: string) => host === sourceHost || host.endsWith(`.${sourceHost}`);

/**
 * Of the `stored` events, those that are still to come, link to one of the
 * `judged` sources and were not `seen` this run.
 *
 * Only pass in as `judged` the sources that answered in full: a source that
 * could not be reached, crashed or failed to store some of its events has
 * proved nothing by not listing one.
 */
export function findWithdrawn(
  stored: StoredEvent[],
  seen: SeenThisRun,
  judged: JudgedSource[],
  now: Date = new Date(),
): WithdrawnReport {
  const report: WithdrawnReport = { withdrawn: [], doubted: [] };
  // Once a session has begun, its source drops it from the listing.
  const upcoming = stored.filter((event) => new Date(event.start_at) > now);

  for (const source of judged) {
    const own = upcoming.filter((event) => {
      const host = hostOf(event.source_url);
      return host !== null && source.hosts.some((sourceHost) => isOn(host, sourceHost));
    });
    const missing = own.filter(
      (event) =>
        !seen.eventIds.has(event.id) && (source.everySession || !seen.sourceUrls.has(event.source_url ?? "")),
    );

    if (missing.length > believableMissing(own.length)) {
      report.doubted.push({ source: source.name, missing: missing.length, stored: own.length });
    } else {
      report.withdrawn.push(...missing.map((event) => ({ source: source.name, event })));
    }
  }

  report.withdrawn.sort((a, b) => a.event.start_at.localeCompare(b.event.start_at));
  return report;
}

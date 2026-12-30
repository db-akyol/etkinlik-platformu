/**
 * Finds the stored events their source has stopped listing.
 *
 * A source that moves a show to another day, or cancels it, simply lists
 * the new session and drops the old one. The scraper stores what it is
 * shown, so the old session stayed on the site beside the new one, for a
 * date nobody could attend. This file says which rows those are, once every
 * source has run, and which of them have been missing long enough to be
 * removed; it changes no row itself (run-all.ts does, through
 * remove-events.ts).
 *
 * "Listed" means written during this run by any source (upsert-event.ts
 * remembers the rows it writes): two sources listing the same show share
 * one row, which carries the link of one of them only (upsert-event.ts says
 * which), and the other one still listing it is enough.
 *
 * How much a source's silence says depends on how its scraper reads it,
 * and there are two things a run can fail to see. A session of an event
 * whose page was listed: that one is gone only where every session of an
 * event is read; where one date is read for each event, it may just be
 * hidden behind an earlier date. And an event whose page was not listed at
 * all: that one is gone only where a run is sure to have seen the whole
 * listing.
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
   * True when a run reads every session of the events it is shown; false
   * when it reads one date for each, so that a session which was not
   * written says nothing while its event's page is still listed.
   */
  everySession: boolean;
  /**
   * True when a run that went well has seen every event the source lists;
   * false when part of the listing can go missing unnoticed, so that an
   * event whose page was not listed says nothing.
   */
  wholeListing: boolean;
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
    const missing = own.filter((event) => {
      if (seen.eventIds.has(event.id)) return false;
      const pageListed = seen.sourceUrls.has(event.source_url ?? "");
      return pageListed ? source.everySession : source.wholeListing;
    });

    if (missing.length > believableMissing(own.length)) {
      report.doubted.push({ source: source.name, missing: missing.length, stored: own.length });
    } else {
      report.withdrawn.push(...missing.map((event) => ({ source: source.name, event })));
    }
  }

  report.withdrawn.sort((a, b) => a.event.start_at.localeCompare(b.event.start_at));
  return report;
}

/**
 * How long an event must have gone unlisted before it is removed: this many
 * hours, across two runs. The scheduled runs are half a day apart; two runs
 * started by hand minutes apart would only see the same hiccup twice.
 */
export const HOURS_MISSING_BEFORE_REMOVAL = 6;

/**
 * Decides which of the events reported as `withdrawn` this run are removed
 * now. `since` holds, by event id, when each event the previous run reported
 * was first missed.
 *
 * With `automatic`, an event is removed once this run and the one before it
 * have both missed it and its first miss is HOURS_MISSING_BEFORE_REMOVAL old.
 * An event in `named` (ids given by hand) is removed without that wait.
 * Either way only an event this run reports can be removed: a name alone
 * removes nothing.
 *
 * The `since` handed back is for the next run and covers every event
 * reported now, the ones in `remove` included: drop those once they are
 * actually gone.
 */
export function planRemoval(
  withdrawn: WithdrawnReport["withdrawn"],
  since: Readonly<Record<string, string>>,
  now: Date,
  ask: { automatic: boolean; named?: ReadonlySet<string> },
): { remove: WithdrawnReport["withdrawn"]; since: Record<string, string> } {
  const remove: WithdrawnReport["withdrawn"] = [];
  const next: Record<string, string> = {};

  for (const reported of withdrawn) {
    const { id } = reported.event;
    const firstMissed = Date.parse(since[id] ?? "");
    const known = !Number.isNaN(firstMissed);
    next[id] = known ? since[id] : now.toISOString();

    const waitedEnough = known && now.getTime() - firstMissed >= HOURS_MISSING_BEFORE_REMOVAL * 3_600_000;
    if (ask.named?.has(id) || (ask.automatic && waitedEnough)) remove.push(reported);
  }

  return { remove, since: next };
}

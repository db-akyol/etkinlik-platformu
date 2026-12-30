/**
 * A limit on how old a cached read may be when it is served.
 *
 * Next's data cache answers with the entry it holds and refreshes it in the
 * background, however old that entry is. On a page that is opened every few
 * minutes this is what you want; on one nobody has opened since last week,
 * the next visitor gets last week's copy and only the visitor after that the
 * current one. Seen on 2026-12-30: events removed four days earlier still
 * opened as full pages on the first request, and one event showed the venue
 * and price of a run four days back. A crawler is usually that first visitor.
 *
 * So each cached value carries the time it was read, and one older than the
 * limit is not served: the database is asked directly instead (the cache
 * refreshes itself alongside). Kept free of Next imports so it can be tested
 * on its own; lib/public-data.ts puts it around `unstable_cache`.
 */

/** A cached value and when it was read from the database (ms since the epoch). */
export interface TimedCopy<T> {
  value: T;
  readAt: number;
}

function isTimedCopy<T>(copy: unknown): copy is TimedCopy<T> {
  return (
    typeof copy === "object" &&
    copy !== null &&
    "value" in copy &&
    typeof (copy as { readAt?: unknown }).readAt === "number"
  );
}

/**
 * `cached` served as long as its copy is at most `maxAgeMs` old, `read`
 * otherwise. When `read` then fails, the old copy is served after all: an
 * old page is better than an error page, and it is what the visitor got
 * before this limit existed. A copy stored without its time (the cache's
 * entries from before they carried one) counts as too old.
 *
 * A failing `cached` is not caught here: it means there is no copy and the
 * database did not answer, which the caller turns into its error state.
 */
export function boundedRead<Args extends unknown[], T>(
  cached: (...args: Args) => Promise<TimedCopy<T>>,
  read: (...args: Args) => Promise<T>,
  maxAgeMs: number,
  now: () => number = Date.now,
): (...args: Args) => Promise<T> {
  return async (...args: Args) => {
    const copy: unknown = await cached(...args);
    const usable = isTimedCopy<T>(copy);
    if (usable && now() - copy.readAt <= maxAgeMs) return copy.value;

    try {
      return await read(...args);
    } catch (error) {
      if (!usable) throw error;
      console.error("[bounded-read] fresh read failed, serving the old copy:", error);
      return copy.value;
    }
  };
}

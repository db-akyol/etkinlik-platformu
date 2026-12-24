/**
 * Fetches a post's posters before it is drawn.
 *
 * The pages used to fetch their own posters while they were being drawn.
 * Not every host answers every network: dicle.edu.tr does not answer
 * GitHub's runners, and a page waiting for such a poster never finished
 * loading, so one picture cost the whole post. Fetched here first, a poster
 * either arrives in time or is left out, and the pages need nothing more
 * from its host.
 *
 * Node fetches them, as itself, rather than the browser that draws:
 * biletix.com turns headless Chromium away, and its posters were silently
 * missing from every post, while it serves a plain request.
 */

/** How long each poster gets to arrive. They are fetched side by side, so this is also the longest wait in all. */
export const POSTER_WAIT_MS = 15_000;

export interface Posters {
  /** A poster's address → the picture itself, as a data URI a page can show without the network. */
  pictures: Map<string, string>;
  /** The posters that did not come, each with why. */
  missing: string[];
}

async function fetchPoster(url: string, fetcher: typeof fetch, waitMs: number): Promise<string> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(waitMs) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim();
  // A host's error page can come with a 200.
  if (!type.startsWith("image/")) throw new Error(`${type || "no content type"}, not a picture`);
  const bytes = Buffer.from(await response.arrayBuffer());
  return `data:${type};base64,${bytes.toString("base64")}`;
}

function why(reason: unknown): string {
  const { name, message, cause } = reason as { name?: string; message?: string; cause?: { code?: string } };
  if (name === "TimeoutError") return "no answer in time";
  return cause?.code ?? message ?? String(reason);
}

/** Fetches every poster, once each and side by side. A poster that cannot be had costs only itself. */
export async function fetchPosters(
  urls: string[],
  fetcher: typeof fetch = fetch,
  waitMs: number = POSTER_WAIT_MS,
): Promise<Posters> {
  const results = await Promise.allSettled(urls.map((url) => fetchPoster(url, fetcher, waitMs)));
  const posters: Posters = { pictures: new Map(), missing: [] };
  results.forEach((result, i) => {
    if (result.status === "fulfilled") posters.pictures.set(urls[i], result.value);
    else posters.missing.push(`${urls[i]} (${why(result.reason)})`);
  });
  return posters;
}

# Scrapers

Framework for pulling events from external sources into the `events` table.
The scrapers are the project's **primary** data source — manual admin entry
exists only as a fallback for what they can't reach. See `docs/plan.md` for
overall project context.

## Layout

### Shared

- `lib/supabase-admin.ts` — service-role Supabase client for Node scripts (bypasses RLS). Throws `MissingSupabaseConfigError` when env vars are absent, so callers can tell "not set up yet" apart from a real failure.
- `lib/types.ts` — `ScrapedEventInput` (what a parser must produce) and `ScrapeRunResult`.
- `lib/resolve-refs.ts` — resolves venue/category *names* to ids, creating rows as needed.
- `lib/normalize.ts` — `normalizeText`, `parseIstanbulLocalTime`, `stripDateTimeOffset`, `formatPriceTL`, `normalizeTitleForDedup`/`titlesMatchForDedup`, `istanbulCalendarDate`/`istanbulCalendarDayRangeUtc`/`sameDayCrossSourceMatch`. Read this before touching any date handling or the dedup fallback.
- `lib/upsert-event.ts` — dedup + upsert into `events`, forcing `source_type: "scraped"` and `status: "approved"`. Matches exact `(title, start_at)` first, falls back to a normalized-title comparison among rows at the same `start_at`, then falls back again to a normalized-title comparison across the whole Istanbul calendar day for rows from a DIFFERENT source (catches two vendors reporting the same event at different clock times, e.g. doors vs. showtime) — read its header before touching dedup behavior. An update writes only what the source says: a field it leaves empty keeps the value another source gave, so the order the sources run in no longer costs an event its price, venue or end time. The link is the button on the event's page, so a source whose page sells no tickets (`DETAILS_ONLY_HOSTS`: the municipality, the university) leaves the link of a show a ticket seller has listed earlier in the same run.
- `lib/withdrawn.ts` — finds the stored upcoming events that no source listed in this run: sessions a source moved to another day or cancelled, which stay on the site because the scraper only ever adds what it is shown. `upsert-event.ts` remembers the rows it writes and the pages it is handed for this. Also decides when such an event is due for removal (`planRemoval`): once two runs at least six hours apart have both missed it, or at once when it is named by hand and this run misses it too.
- `lib/remove-events.ts` — the one place a scrape run deletes events: by id, and only while each is still a scraped, published event that has not begun.
- `run-all.ts` — runs every active parser in sequence, prints a summary, exits non-zero on any error. A parser that throws outright doesn't stop the others. After the parsers it reports the events no longer listed (above) as a warning on the run, for the sources registered as `judged` that answered in full, and removes the ones that are due when `REMOVE_WITHDRAWN=true` (set in the workflow; a local run has no state file, so it never removes on its own). biletinial.com lists every session, so a session it stops listing counts; biletix.com is stored one date per event, so only an event that has left its listing altogether does. bubilet.com.tr is the other way round: every date of an event it shows is read, so a session gone from an event that is still listed counts, but a category the source refuses is skipped and the rest stored, so an event that was not listed at all does not. A source that could not be read at all (no answer, or bubilet.com.tr refusing its whole listing) is not an error for the first few runs: the runs are counted, the fourth in a row fails, and after that one a week (`trackUnreachable`). A source another machine reads as well is left out of that count (`readElsewhere`: the university, which answers only from inside the country).

### Active parsers

- `biletinial.ts` — biletinial.com's Diyarbakır listing, via the same JSON endpoint the city page calls client-side, plus a per-event detail-page fetch for price/description/end time and the hall. The listing's venue field names whoever the seller files the event under (a touring show came under the city theatre's name, a concert under the choir's), so each session's hall is read from the event's own page (`sessionVenue`), with the listing's name as the fallback. The page's coordinates are not used: they are wrong too often (0,0, one shared point for halls in two districts).
- `biletix.ts` — biletix.com's Diyarbakır search, via Playwright (the Solr endpoint needs the page's own Queue-it session) plus two public `bxcached` JSON APIs for price and event rules.
- `diyarbakir-belediye.ts` — the municipality's own events page, read out of the Next.js RSC payload embedded in the (robots-allowed) page HTML.
- `bubilet.ts` — bubilet.com.tr's Diyarbakır listings. **The one exception to this project's "don't build around a source's bot protection" rule** (see below) — the actual HTTP fetching happens in a separate Python subprocess, `bubilet_fetch.py`, using `curl_cffi` (`cloudscraper` until 2026-12-30) to get past bubilet's Cloudflare bot-challenge. This was an explicit, informed decision by the project owner, made after that rule was raised again for this specific case — see `docs/session-handoff.md`. `bubilet.ts` itself only maps the raw JSON that subprocess produces into the normal pipeline, one event for each date an item lists (`sessionDates`); read its header before touching it. The subprocess also writes which categories the source refused (HTTP 403 from its bot protection, for one): refused altogether, the run takes the source as unreachable rather than as empty (`refusalOf`); refused in part, the rest is stored and the run carries a warning. Nothing here tries again or tries another way in. `bubilet_fetch.py` also filters out events whose venue isn't actually in Diyarbakır — bubilet's own `city/{id}` URL filter isn't reliable for nationally-touring events.
- `dicle-universitesi.ts` — Dicle Üniversitesi's public events from the JSON API its own site reads. Dates are days; the hour and room are parsed from the hand-written body text ("Saat: 13.00 / Yer: …"). An activity with no stated hour (the multi-day symposiums) is kept by its days rather than given a made-up time: stored from 00:00 of its first day to 23:59 of its last, which the site shows as days with no hour (`lib/day-events.ts`). Each activity is one page, so its row is looked for by that page before the fuzzy lookups (`pageIsTheEvent`).
- `amedspor-tff.ts` — Amedspor's next home matches from tff.org (the season's fixture list, then each upcoming match's own page for date, time and stadium). Matches are keyed by their TFF match URL, not (title, start_at), because TFF moves kick-off times. Tickets are on Passo, which is linked to but never scraped: it sits behind a Cloudflare challenge and is the official ticketing system, so the bubilet exception does not extend to it.

### Maintenance (one-off, not part of the cron)

- `merge-duplicate-events.ts` — finds and (with `--apply`) deletes existing near-duplicate `events` rows using the same `sameDayCrossSourceMatch` the live fallback uses, keeping the oldest row per cluster. For cleaning up rows inserted before that fallback existed. Dry run by default; see its header.

## Adding a real parser

1. Check the source's `robots.txt` and terms first, and record what you found in a comment at the top of the parser (all three active parsers do this, with the date checked). Prefer an official API/RSS/JSON feed if one exists.
2. Actually open the target site in a browser and inspect its network traffic. All three active sources turned out to have a JSON endpoint or an embedded payload behind the rendered page — none of them needed HTML selector scraping.
3. Write `<source-name>.ts` exporting `run(): Promise<ScrapeRunResult>`. Model it on `diyarbakir-belediye.ts` (simplest) or `biletinial.ts` (with detail-page enrichment).
4. Parse times with `parseIstanbulLocalTime`, never a bare `new Date(...)` — see the "Time handling" section below.
5. Import and add its `run` export to the `PARSERS` array in `run-all.ts`. If its page for an event sells no tickets, put it after the ticket sellers there and add its host to `DETAILS_ONLY_HOSTS` in `lib/upsert-event.ts`, or every show it shares with a seller ends up linking to it. Give it `judged` only if it stores each row through `upsertScrapedEvent`: that is what lets an event it stops listing be reported as gone. Set `everySession` to whether the parser reads every session of an event (rather than one date per event), and `wholeListing` to whether a run that went well is sure to have seen every event the source lists, which means it fails loudly when part of the listing cannot be read.
6. Add unit tests for whatever pure extraction/mapping functions it has, and register the file in `scripts.test` in `package.json` (a test guards that you did).
7. Run it standalone (`npx tsx scripts/scrapers/<source-name>.ts`) against a configured `.env.local` and check the resulting `events` rows before relying on the cron.

## Running

```bash
npm run scrape           # run-all.ts — every active real parser
npm test                 # unit tests (no network, no database)
```

Needs `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
(the service role key, not the anon key — see `lib/supabase-admin.ts`). Without
it, parsers still fetch/parse fine and log "would upsert: ..." instead of
crashing.

`bubilet.ts` additionally needs Python 3 on `PATH` (as `python3` or `python`)
with `pip install -r scripts/scrapers/requirements.txt` run once — see that
parser's header. Every other parser is plain Node/TypeScript.

In CI: `.github/workflows/scrape.yml` runs `run-all.ts` twice a day and on
manual dispatch from the Actions tab.

A manual run takes an optional `remove` input: the ids of events to remove at
once, copied from the "No longer listed by their source" lines of an earlier
run. Each is removed only if this run, too, finds its source no longer lists
it; a name alone removes nothing. Without the input, such an event goes on
its own after two runs at least six hours apart have both missed it.

## Time handling

Every event time is stored as UTC and displayed as Turkey local time
(UTC+3, no DST since 2016). Two things bite here, and both have already
caused a live 3-hour display bug:

- `new Date("2026-09-18T20:00:00")` — an offset-less string is read in the
  **runtime's** timezone, which is UTC on Vercel and GitHub Actions. Use
  `parseIstanbulLocalTime` instead.
- Sources lie about offsets. biletinial's `SeanceDate` carries a trailing
  "Z" on some rows and not others for the same Turkey wall-clock time. Use
  `stripDateTimeOffset` before comparing two timestamps from a source, not
  just before parsing one.

`lib/normalize.test.ts` and `lib/istanbul-time.test.ts` pin both of these,
and deliberately run in a non-Turkey, DST-observing timezone so a regression
fails there rather than in production.

## Status and moderation

Scraped events are inserted as `status: "approved"` and go live immediately.
The approval queue was dropped once every active source turned out to be an
official ticket vendor or the municipality itself — there was no realistic
reason to reject a listing, and approving ~100 real events by hand twice a
day was pure toil. The actual security boundary is the `admin_users`-gated
RLS write access (see `supabase/migrations/0002_*.sql`), not this step.

Two consequences worth remembering:

- Re-scraping an event an admin **did** reject by hand refreshes its content
  but leaves `status` alone, so the rejection isn't silently undone.
- A lower-trust source (e.g. the Instagram-based scraping in `docs/plan.md`)
  should set `status: "pending"` explicitly rather than inherit this default
  — a scraped Instagram caption is far more likely to be garbled or spam
  than a vendor's structured feed.

## Ethics / ground rules (see docs/plan.md)

- Respect each source's `robots.txt` and terms of use.
- Keep request volume low — the cron runs twice a day, not more; parsers run in sequence, not in parallel, and pace themselves between requests.
- Prefer an official API/RSS/JSON feed over HTML scraping when a source offers one.
- Always populate `source_url` so every event links back to its origin.
- Don't build around a source's bot protection. If a site has actively blocked automated access, the default answer is to ask them, not to defeat it — `bubilet.ts`/`bubilet_fetch.py` is a deliberate, explicit exception the project owner chose to make for that one source (see that section above and `docs/session-handoff.md`), not a precedent to reuse casually for the next blocked source.
- `dicle-universitesi.ts` may go out through a proxy in Turkey (`SCRAPE_TR_PROXY_URL`, see `lib/proxy-fetch.ts`). The university drops every connection from abroad, and the cron's runners are abroad; the request itself is the same single public GET its own events page makes. Also the project owner's decision for that one source: the site serves people in Turkey, and so does the university's.

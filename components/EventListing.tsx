/**
 * The public event listing. See EventListing below for what it renders.
 */
import ListingLink from "@/components/ListingLink";
import CalendarPanel from "@/components/CalendarPanel";
import EventCard, { type EventWithRelations } from "@/components/EventCard";
import { EVENT_GRID_CLASS } from "@/components/EventCardSkeleton";
import EventMap, { type MapMarker } from "@/components/EventMap";
import { ListIcon, MapPinIcon } from "@/components/icons";
import {
  DateStrip,
  FilterChips,
  PRICE_FILTERS,
  SideFilters,
  type CategoryOption,
} from "@/components/ListingFilters";
import { eventDayKeys, isOnDay, listingDayKey } from "@/lib/day-events";
import { groupSessions, type SessionGroup } from "@/lib/event-groups";
import {
  buildListingHref,
  calendarStartMonth,
  getUpcomingFloor,
  matchesPriceFilter,
  matchesSearch,
  parseDayParam,
  type ListingParams,
} from "@/lib/event-filters";
import { formatDayLong, formatEventWhen, listingSection, splitEventTitle } from "@/lib/format-event";
import { istanbulTodayDateString } from "@/lib/istanbul-time";
import { getActiveCity, getCategories, getUpcomingEvents, settle } from "@/lib/public-data";
import { createClient } from "@/lib/supabase/server";

export type SearchParams = { [key: string]: string | string[] | undefined };

/** One card: a show, opened at the session that fits the current filters. */
type ListingItem = { group: SessionGroup<EventWithRelations>; session: EventWithRelations };

const stringParam = (value: string | string[] | undefined) =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;

/** Reads the listing's filters out of a page's search params, dropping invalid values. */
export function parseListingParams(raw: SearchParams): ListingParams {
  return {
    q: stringParam(raw.q),
    kategori: stringParam(raw.kategori),
    gun: parseDayParam(stringParam(raw.gun)),
    fiyat: PRICE_FILTERS.some((f) => f.value && f.value === raw.fiyat) ? (raw.fiyat as string) : undefined,
    gorunum: raw.gorunum === "harita" ? "harita" : undefined,
  };
}

/**
 * The event listing — calendar, filters and the card grid — shared by the
 * home page and the category pages (app/(public)/kategori/[slug]). Those
 * differ only in `params.kategori`, the heading and the intro: a category
 * page passes one, the home page none.
 */
export default async function EventListing({
  params,
  heading,
  intro,
  banner,
}: {
  params: ListingParams;
  /** Shown above the heading, e.g. the Amedspor match banner. */
  banner?: React.ReactNode;
  /** The H1 when no single day is selected. */
  heading: string;
  /** One sentence under the heading, shown on the unfiltered view. */
  intro?: string;
}) {
  const { q, kategori, gun, fiyat } = params;
  // The category isn't a filter to clear: on a category page it is the page.
  const hasFilters = Boolean(q || gun || fiyat);
  const todayKey = istanbulTodayDateString();

  const supabase = await createClient();

  // The city, categories and events are the same for every visitor and come
  // from the cache (lib/public-data.ts). Only the session and the visitor's
  // favorites are read per request.
  const [
    {
      data: { user },
    },
    { data: activeCity, error: activeCityError },
    { data: categories, error: categoriesError },
  ] = await Promise.all([supabase.auth.getUser(), settle(getActiveCity()), settle(getCategories())]);

  // Every upcoming event, filtered below in memory: the calendar needs to
  // know which days have events even while one day is selected, and the
  // whole city is a few hundred rows at most.
  const [{ data: favoriteRows, error: favoriteRowsError }, { data: upcoming, error: eventsError }] =
    await Promise.all([
      user
        ? supabase
            .from("favorites")
            .select("event_id")
            .eq("user_id", user.id)
            .returns<{ event_id: string }[]>()
        : Promise.resolve({ data: null, error: null }),
      activeCity
        ? settle(getUpcomingEvents(activeCity.id, getUpcomingFloor(todayKey)))
        : Promise.resolve({ data: null, error: null }),
    ]);

  if (activeCityError) console.error("[public/page] active city lookup failed:", activeCityError);
  if (categoriesError) console.error("[public/page] categories lookup failed:", categoriesError);
  if (favoriteRowsError) console.error("[public/page] favorites lookup failed:", favoriteRowsError);
  if (eventsError) console.error("[public/page] events query failed:", eventsError);

  const favoriteEventIds = new Set((favoriteRows ?? []).map((row) => row.event_id));
  const events: EventWithRelations[] = upcoming ?? [];

  // Search and price are properties of a single session, so they filter
  // before grouping. Category and day are then applied per show, each
  // leaving the other out where the UI needs it: the calendar marks days
  // within the selected category, and category counts are for the selected
  // day.
  const groups = groupSessions(
    events.filter((event) => matchesPriceFilter(event.price, fiyat) && matchesSearch(event, q)),
  );
  const inCategory = (group: SessionGroup<EventWithRelations>) =>
    !kategori || group.sessions[0].category?.slug === kategori;
  // An event without an hour is on each of its days, not only the first
  // (lib/day-events.ts): a day picked in the calendar finds it, and the
  // calendar marks all of them that are still ahead.
  const sessionOnDay = (group: SessionGroup<EventWithRelations>) =>
    gun ? group.sessions.find((session) => isOnDay(session, gun)) : group.sessions[0];

  const eventDays = [
    ...new Set(groups.filter(inCategory).flatMap((group) => group.sessions.flatMap((s) => eventDayKeys(s)))),
  ]
    .filter((day) => day >= todayKey)
    .sort();

  const groupsOnDay = groups.filter((group) => sessionOnDay(group));
  const categoryOptions: CategoryOption[] = (categories ?? []).map((category) => ({
    ...category,
    count: groupsOnDay.filter((group) => group.sessions[0].category?.slug === category.slug).length,
  }));

  const items: ListingItem[] = groupsOnDay
    .filter(inCategory)
    .map((group) => ({ group, session: sessionOnDay(group)! }))
    .sort((a, b) => a.session.start_at.localeCompare(b.session.start_at));

  // Items are already in start order, so sections come out in order too.
  // One that began before today and is still on (no hour, several days) is
  // first in that order and goes under today.
  const sections = new Map<string, { title: string; detail: string; items: ListingItem[] }>();
  for (const item of items) {
    const section = listingSection(listingDayKey(item.session, todayKey), todayKey);
    const existing = sections.get(section.key);
    if (existing) existing.items.push(item);
    else sections.set(section.key, { title: section.title, detail: section.detail, items: [item] });
  }

  // Categories/favorites failures degrade gracefully (an empty filter list,
  // no highlighted hearts) — only a failed city or event lookup blocks the
  // page, since without either of those there is nothing real to show, and
  // rendering "no events found" over a transient PostgREST failure is
  // exactly the bug this branch exists to avoid.
  const hasError = Boolean(activeCityError) || Boolean(eventsError);
  const isMap = params.gorunum === "harita";

  const markers: MapMarker[] = items
    .filter(({ session }) => session.venue?.lat != null && session.venue?.lng != null)
    .map(({ session }) => ({
      id: session.id,
      lat: session.venue!.lat!,
      lng: session.venue!.lng!,
      title: splitEventTitle(session.title).title,
      subtitle: `${formatEventWhen(session)} · ${session.venue!.name}`,
      href: `/etkinlik/${session.id}`,
    }));

  const clearHref = buildListingHref({ kategori, gorunum: params.gorunum });
  let cardIndex = 0;
  const renderCard = ({ group, session }: ListingItem, dateShownAbove: boolean) => (
    <EventCard
      key={session.id}
      event={session}
      sessionCount={group.sessions.length}
      dateShownAbove={dateShownAbove}
      isLoggedIn={!!user}
      isFavorited={favoriteEventIds.has(session.id)}
      // The first row is the page's LCP element, so it loads eagerly while
      // everything below stays lazy.
      priority={cardIndex++ < 4}
    />
  );

  return (
    <div className="mx-auto w-full max-w-[90rem] 2xl:max-w-[104rem] flex-1 px-4 sm:px-6 lg:px-8">
      <div className="md:grid md:grid-cols-[15rem_minmax(0,1fr)] md:gap-10 md:py-8">
        <aside
          aria-label="Filtreler"
          className="hidden md:sticky md:top-24 md:flex md:max-h-[calc(100vh-7rem)] md:flex-col md:gap-7 md:self-start md:overflow-y-auto"
        >
          <CalendarPanel
            key={calendarStartMonth(eventDays, todayKey, gun)}
            eventDays={eventDays}
            todayKey={todayKey}
            params={params}
          />
          <SideFilters categories={categoryOptions} totalCount={groupsOnDay.length} params={params} />
        </aside>

        <div className="min-w-0 pb-10">
          <DateStrip todayKey={todayKey} eventDays={eventDays} params={params} />
          <FilterChips categories={categoryOptions} totalCount={groupsOnDay.length} params={params} />
          {banner && <div className="pt-3 md:pt-0">{banner}</div>}

          <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3 pt-2 md:pt-0">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-balance md:text-3xl">
                {gun ? formatDayLong(gun) : heading}
              </h1>
              {!hasError && (
                <p className="text-sm text-muted tabular-nums">{items.length} etkinlik</p>
              )}
              {hasFilters && (
                <ListingLink
                  href={clearHref}
                  scroll={false}
                  className="rounded-full bg-surface-muted px-3 py-1 text-[13px] font-semibold transition-colors hover:bg-line-strong"
                >
                  Filtreleri temizle
                </ListingLink>
              )}
            </div>
            {/* Desktop only: on phones the tab bar's Keşfet/Harita do this. */}
            <nav
              aria-label="Görünüm"
              className="ml-auto hidden shrink-0 rounded-full border border-line bg-surface p-0.5 text-sm font-semibold md:flex"
            >
              <ListingLink
                href={buildListingHref(params, { gorunum: undefined })}
                scroll={false}
                aria-current={!isMap ? "page" : undefined}
                className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-muted aria-[current=page]:bg-dicle aria-[current=page]:text-on-dicle"
              >
                <ListIcon size={16} />
                Liste
              </ListingLink>
              <ListingLink
                href={buildListingHref(params, { gorunum: "harita" })}
                scroll={false}
                aria-current={isMap ? "page" : undefined}
                className="flex items-center gap-1.5 rounded-full px-3 py-1.5 text-muted aria-[current=page]:bg-dicle aria-[current=page]:text-on-dicle"
              >
                <MapPinIcon size={16} />
                Harita
              </ListingLink>
            </nav>
          </div>

          {intro && !gun && !q && !fiyat && (
            // The one paragraph of plain text on a category page: tells a
            // first-time visitor (and a search engine) what this list is.
            <p className="-mt-3 mb-6 max-w-2xl text-sm text-muted">{intro}</p>
          )}

          {hasError ? (
            <div
              role="alert"
              className="rounded-2xl border border-red-300 bg-red-50 p-6 text-sm text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
            >
              <p className="font-semibold">Etkinlikler şu anda yüklenemiyor.</p>
              <p>Lütfen birazdan tekrar deneyin.</p>
            </div>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">
              {hasFilters ? (
                <>
                  <p className="font-semibold text-foreground">Bu seçime uyan etkinlik yok.</p>
                  <p>Başka bir gün ya da kategori seçin veya filtreleri temizleyin.</p>
                  <ListingLink
                    href={clearHref}
                    className="mt-1 rounded-full bg-dicle px-4 py-2 font-semibold text-on-dicle transition-colors hover:bg-dicle-dim"
                  >
                    Filtreleri temizle
                  </ListingLink>
                </>
              ) : kategori ? (
                <>
                  <p>Bu kategoride şu anda yaklaşan etkinlik yok.</p>
                  <ListingLink
                    href="/"
                    className="mt-1 rounded-full bg-dicle px-4 py-2 font-semibold text-on-dicle transition-colors hover:bg-dicle-dim"
                  >
                    Tüm etkinliklere bak
                  </ListingLink>
                </>
              ) : activeCity ? (
                <p>Şu anda yayında olan etkinlik yok. Yeni etkinlikler eklendikçe burada görünecek.</p>
              ) : (
                <p>Etkinlikler şu anda hazırlanıyor.</p>
              )}
            </div>
          ) : isMap ? (
            markers.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">
                <p>Bu etkinliklerin hiçbirinin konum bilgisi yok.</p>
                <ListingLink
                  href={buildListingHref(params, { gorunum: undefined })}
                  className="rounded-full bg-dicle px-4 py-2 font-semibold text-on-dicle transition-colors hover:bg-dicle-dim"
                >
                  Liste görünümüne dön
                </ListingLink>
              </div>
            ) : (
              <EventMap markers={markers} className="h-[32rem] w-full rounded-2xl md:h-[calc(100vh-12rem)]" />
            )
          ) : gun ? (
            // One day selected: the page heading already names it.
            <div className={EVENT_GRID_CLASS}>{items.map((item) => renderCard(item, true))}</div>
          ) : (
            <div className="flex flex-col gap-10">
              {[...sections.entries()].map(([key, section]) => (
                <section key={key} aria-labelledby={`bolum-${key}`} className="flex flex-col gap-4">
                  <h2 id={`bolum-${key}`} className="flex items-baseline gap-2.5 border-b border-line pb-2.5">
                    <span className="font-display text-xl font-extrabold tracking-tight">{section.title}</span>
                    {section.detail && <span className="text-sm text-muted">{section.detail}</span>}
                    <span className="ml-auto text-[13px] text-muted tabular-nums">
                      {section.items.length} etkinlik
                    </span>
                  </h2>
                  <div className={EVENT_GRID_CLASS}>
                    {/* Today's and tomorrow's headings name the day; the
                     * wider sections leave the date on each card. */}
                    {section.items.map((item) => renderCard(item, key === "bugun" || key === "yarin"))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

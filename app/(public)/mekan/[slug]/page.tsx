import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EventCard from "@/components/EventCard";
import { EVENT_GRID_CLASS } from "@/components/EventCardSkeleton";
import EventMap from "@/components/EventMap";
import { ChevronLeftIcon } from "@/components/icons";
import { groupSessions } from "@/lib/event-groups";
import { serializeJsonLd, venueMetaDescription, venuePageTitle } from "@/lib/event-seo";
import { getSiteUrl } from "@/lib/site-url";
import { createClient } from "@/lib/supabase/server";
import { getVenuesWithEvents } from "@/lib/venue-data";
import { venueOtherName } from "@/lib/venue-pages";

// The scraper writes straight to Supabase, so every request reads current data.
export const dynamic = "force-dynamic";

type PageParams = { slug: string };

async function getVenue(slug: string) {
  const venues = await getVenuesWithEvents();
  return venues.find((venue) => venue.slug === slug) ?? null;
}

/**
 * One venue's upcoming events, for searches by venue name ("sezai karakoç
 * kültür merkezi etkinlikleri"). A venue with nothing upcoming keeps its
 * page (old links work) but drops out of the index and the sitemap.
 */
export async function generateMetadata({ params }: { params: Promise<PageParams> }): Promise<Metadata> {
  const { slug } = await params;
  const venue = await getVenue(decodeURIComponent(slug)).catch(() => null);
  if (!venue) return { title: "Mekân bulunamadı" };

  const title = venuePageTitle(venue.name);
  const description = venueMetaDescription(venue.name, venue.events);
  const path = `/mekan/${venue.slug}`;
  return {
    title,
    description,
    alternates: { canonical: path },
    ...(venue.events.length === 0 ? { robots: { index: false, follow: true } } : {}),
    // Repeated in full: Next merges metadata shallowly.
    openGraph: {
      type: "website",
      locale: "tr_TR",
      siteName: "Diyarbakır Etkinlik",
      url: path,
      title,
      description,
      images: [{ url: "/og-default.png", width: 1200, height: 630, alt: "Diyarbakır Etkinlik" }],
    },
    twitter: { card: "summary_large_image", title, description, images: ["/og-default.png"] },
  };
}

export default async function VenuePage({ params }: { params: Promise<PageParams> }) {
  const { slug } = await params;
  const venue = await getVenue(decodeURIComponent(slug));
  if (!venue) notFound();

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  let favoriteIds = new Set<string>();
  if (user && venue.events.length > 0) {
    const { data } = await supabase
      .from("favorites")
      .select("event_id")
      .eq("user_id", user.id)
      .returns<{ event_id: string }[]>();
    favoriteIds = new Set((data ?? []).map((row) => row.event_id));
  }

  // One card per show, opened at its first session, as on the listing.
  const groups = groupSessions(venue.events);
  const address = venue.venues.find((row) => row.address)?.address ?? null;
  const located = venue.venues.find((row) => row.lat != null && row.lng != null);
  const otherName = venueOtherName(venue.name);

  return (
    <div className="mx-auto w-full max-w-[90rem] flex-1 px-4 pb-10 sm:px-6 lg:px-8 2xl:max-w-[104rem]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd({
            "@context": "https://schema.org",
            "@type": "EventVenue",
            name: venue.name,
            ...(otherName ? { alternateName: otherName.name } : {}),
            url: `${getSiteUrl()}/mekan/${venue.slug}`,
            address: {
              "@type": "PostalAddress",
              ...(address ? { streetAddress: address } : {}),
              addressLocality: "Diyarbakır",
              addressCountry: "TR",
            },
            ...(located
              ? { geo: { "@type": "GeoCoordinates", latitude: located.lat, longitude: located.lng } }
              : {}),
          }),
        }}
      />
      <div className="flex flex-col gap-2 py-5 md:py-8">
        <Link
          href="/mekanlar"
          className="-ml-1 inline-flex items-center gap-1 self-start text-sm font-semibold text-muted transition-colors hover:text-foreground"
        >
          <ChevronLeftIcon size={18} />
          Tüm mekânlar
        </Link>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-balance md:text-4xl">
          {venue.name} etkinlikleri
        </h1>
        <p className="text-sm text-muted">
          {address && <>{address} · </>}
          <span className="tabular-nums">{groups.length} yaklaşan etkinlik</span>
        </p>
        <p className="max-w-2xl text-sm text-muted">
          {venue.name}, Diyarbakır&apos;da yaklaşan konserler, oyunlar ve gösteriler. Liste günde iki kez
          güncellenir.
        </p>
        {otherName && <p className="max-w-2xl text-sm text-muted">{otherName.note}</p>}
      </div>

      {groups.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">
          <p>Bu mekânda şu anda yaklaşan bir etkinlik yok.</p>
          <Link
            href="/"
            className="mt-1 rounded-full bg-dicle px-4 py-2 font-semibold text-on-dicle transition-colors hover:bg-dicle-dim"
          >
            Tüm etkinliklere bak
          </Link>
        </div>
      ) : (
        <div className={EVENT_GRID_CLASS}>
          {groups.map((group, index) => (
            <EventCard
              key={group.sessions[0].id}
              event={group.sessions[0]}
              sessionCount={group.sessions.length}
              isLoggedIn={!!user}
              isFavorited={favoriteIds.has(group.sessions[0].id)}
              priority={index < 4}
            />
          ))}
        </div>
      )}

      {located && (
        <EventMap
          markers={[{ id: located.id, lat: located.lat!, lng: located.lng!, title: venue.name }]}
          className="mt-10 h-64 w-full rounded-2xl"
        />
      )}
    </div>
  );
}

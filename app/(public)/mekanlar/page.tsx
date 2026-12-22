import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeftIcon } from "@/components/icons";
import { groupSessions } from "@/lib/event-groups";
import { getVenuesWithEvents } from "@/lib/venue-data";

// The scraper writes straight to Supabase, so every request reads current data.
export const dynamic = "force-dynamic";

// One phrase, so that no part of it can be dropped from the search result
// (see lib/category-pages.ts).
const TITLE = "Diyarbakır'daki Etkinlik Mekânları, Konser ve Tiyatro Salonları";
const DESCRIPTION =
  "Diyarbakır'da etkinlik düzenlenen mekânlar: konser salonları, tiyatrolar ve kültür merkezleri, her birinin yaklaşan etkinlikleriyle.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/mekanlar" },
  // Repeated in full: Next merges metadata shallowly.
  openGraph: {
    type: "website",
    locale: "tr_TR",
    siteName: "Diyarbakır Etkinlik",
    url: "/mekanlar",
    title: TITLE,
    description: DESCRIPTION,
    images: [{ url: "/og-default.png", width: 1200, height: 630, alt: "Diyarbakır Etkinlik" }],
  },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-default.png"] },
};

/** Every venue with something coming up, busiest first: the way in to the venue pages. */
export default async function VenuesPage() {
  const venues = (await getVenuesWithEvents())
    .map((venue) => ({ ...venue, count: groupSessions(venue.events).length }))
    .filter((venue) => venue.count > 0)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));

  return (
    <div className="mx-auto w-full max-w-5xl flex-1 px-4 pb-10 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-2 py-5 md:py-8">
        <Link
          href="/"
          className="-ml-1 inline-flex items-center gap-1 self-start text-sm font-semibold text-muted transition-colors hover:text-foreground"
        >
          <ChevronLeftIcon size={18} />
          Tüm etkinlikler
        </Link>
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-balance md:text-4xl">
          Diyarbakır etkinlik mekânları
        </h1>
        <p className="max-w-2xl text-sm text-muted">
          Diyarbakır&apos;da yaklaşan etkinliği olan konser salonları, tiyatrolar ve kültür merkezleri. Bir
          mekâna tıklayınca o mekândaki tüm etkinlikler listelenir.
        </p>
      </div>

      {venues.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong px-6 py-12 text-center text-sm text-muted">
          Şu anda yaklaşan etkinliği olan bir mekân yok.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {venues.map((venue) => (
            <li key={venue.slug}>
              <Link
                href={`/mekan/${venue.slug}`}
                className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-surface px-5 py-4 transition-colors hover:bg-surface-muted"
              >
                <span className="min-w-0">
                  <span className="font-display block truncate text-lg font-bold tracking-tight">{venue.name}</span>
                  {venue.venues.find((row) => row.address)?.address && (
                    <span className="block truncate text-[13px] text-muted">
                      {venue.venues.find((row) => row.address)!.address}
                    </span>
                  )}
                </span>
                <span className="shrink-0 rounded-full bg-dicle-soft px-3 py-1 text-[13px] font-semibold tabular-nums">
                  {venue.count} etkinlik
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import AmedsporBanner from "@/components/AmedsporBanner";
import EventListing, { parseListingParams, type SearchParams } from "@/components/EventListing";
import { buildListingHref, listingIndexing } from "@/lib/event-filters";
import { serializeJsonLd } from "@/lib/event-seo";
import { organizationJsonLd, webSiteJsonLd } from "@/lib/site-identity";
import { getSiteUrl } from "@/lib/site-url";

// Rendered per request: the page depends on the visitor's session and
// favorites and on the filters in the URL. The event rows themselves come
// from a short-lived cache, see lib/public-data.ts.
export const dynamic = "force-dynamic";

// A price filter or the map view (?fiyat=, ?gorunum=) is the same list
// again, so it points back to the bare listing instead of competing with it
// for the same search results; a single day or a search stays out of the
// index (see `listingIndexing`). Categories have their own pages,
// /kategori/<slug>.
//
// Nothing else is set: Next merges metadata shallowly, so re-declaring
// `openGraph` here just to add a `url` would discard the image, title and
// description the root layout supplies.
export async function generateMetadata({ searchParams }: { searchParams: Promise<SearchParams> }): Promise<Metadata> {
  return listingIndexing(parseListingParams(await searchParams), "/");
}

export default async function Home({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = parseListingParams(await searchParams);

  // ?kategori=<slug> is where category filters used to live; links to it
  // (and search engines that indexed it) move to the category's own page.
  if (params.kategori) permanentRedirect(buildListingHref(params));

  // The site's name for its search results, and the accounts elsewhere that
  // are its own: see lib/site-identity.ts. Google reads both from the home
  // page alone.
  const siteUrl = getSiteUrl();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(webSiteJsonLd(siteUrl)) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(organizationJsonLd(siteUrl)) }}
      />
      <EventListing
        params={params}
        // Only on the plain listing: a search or a picked day is a narrower
        // question than "what's on".
        banner={!params.q && !params.gun && !params.fiyat ? <AmedsporBanner /> : undefined}
        heading="Diyarbakır etkinlikleri"
        intro="Diyarbakır'daki konser, tiyatro, stand-up ve çocuk etkinlikleri tek yerde. Liste Biletinial, Biletix, Bubilet ve Büyükşehir Belediyesi'nden günde iki kez güncellenir."
      />
    </>
  );
}

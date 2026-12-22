import type { Metadata } from "next";
import { notFound } from "next/navigation";
import AmedsporBanner from "@/components/AmedsporBanner";
import EventListing, { parseListingParams, type SearchParams } from "@/components/EventListing";
import { categoryPageCopy } from "@/lib/category-pages";
import { listingIndexing } from "@/lib/event-filters";
import { getCategories, settle } from "@/lib/public-data";

// Rendered per request, as the home page is; the event rows come from the
// cache in lib/public-data.ts.
export const dynamic = "force-dynamic";

type PageParams = { slug: string };

async function getCategory(slug: string) {
  const { data, error } = await settle(getCategories());
  if (error) console.error(`[kategori/${slug}] category lookup failed:`, error);
  return { category: data?.find((category) => category.slug === slug) ?? null, error };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<PageParams>;
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { category } = await getCategory(decodeURIComponent(slug));
  if (!category) return { title: "Kategori bulunamadı" };

  const copy = categoryPageCopy(category.slug, category.name);
  const path = `/kategori/${category.slug}`;
  // Filtered views of this page point back to it or stay out of the index,
  // as the home page's do (see `listingIndexing`). `openGraph` and `twitter`
  // are repeated in full because Next merges metadata shallowly.
  return {
    title: copy.title,
    description: copy.description,
    ...listingIndexing(parseListingParams(await searchParams), path),
    openGraph: {
      type: "website",
      locale: "tr_TR",
      siteName: "Diyarbakır Etkinlik",
      url: path,
      title: copy.title,
      description: copy.description,
      images: [{ url: "/og-default.png", width: 1200, height: 630, alt: "Diyarbakır Etkinlik" }],
    },
    twitter: {
      card: "summary_large_image",
      title: copy.title,
      description: copy.description,
      images: ["/og-default.png"],
    },
  };
}

export default async function CategoryPage({
  params,
  searchParams,
}: {
  params: Promise<PageParams>;
  searchParams: Promise<SearchParams>;
}) {
  const { slug } = await params;
  const { category, error } = await getCategory(decodeURIComponent(slug));
  // As on the event page: a failed lookup is an outage, not a missing page.
  if (error) throw error;
  if (!category) notFound();

  const copy = categoryPageCopy(category.slug, category.name);
  return (
    <EventListing
      params={{ ...parseListingParams(await searchParams), kategori: category.slug }}
      banner={category.slug === "spor" ? <AmedsporBanner /> : undefined}
      heading={copy.heading}
      intro={copy.description}
    />
  );
}

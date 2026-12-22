import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  const base = getSiteUrl();

  // Preview deployments resolve getSiteUrl() to the PRODUCTION domain (see
  // lib/site-url.ts), so without this guard a preview would serve an
  // allow-everything robots.txt pointing at a sitemap for a host that isn't
  // itself — and would happily let crawlers index the preview's own URL.
  // VERCEL_ENV is unset locally, where robots.txt is irrelevant anyway.
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // /admin is already gated by middleware, but keeping crawlers out of
        // it saves them the redirect. The rest have nothing to index:
        // /favoriler needs a session, /giris and /kayit are bare forms, and
        // /offline is the service worker's fallback page.
        //
        // Searches (?q=) are endless and never worth a visit; `q` always
        // comes first in a listing URL (see `buildListingHref`), so one
        // pattern covers them without also catching other URLs that carry a
        // "&q=", as an optimised image's does.
        //
        // The other filtered views (?gun=, ?fiyat=, ?gorunum=) are
        // deliberately NOT blocked, though from November 2026 they were, by
        // a "/*?" rule: Google had indexed dozens of them, and a blocked
        // page can never be seen to redirect or to name its canonical, so
        // those copies stayed in the results with whatever they showed in
        // November while the real pages sat behind them. (The same rule
        // kept Google from fetching the site's icon, whose URL carries a
        // version after a "?".) Left crawlable, a past day redirects
        // (middleware.ts), an upcoming one is noindex and the rest name
        // their canonical; the links to them are nofollow so no new ones
        // are found (see `listingLinkRel`).
        disallow: ["/admin", "/favoriler", "/giris", "/kayit", "/offline", "/*?q="],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}

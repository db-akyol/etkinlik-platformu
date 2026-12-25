/**
 * Who the site is, for search engines: its name, and the accounts elsewhere
 * that are its own. Rendered as JSON-LD on the home page
 * (app/(public)/page.tsx); the footer links the same account.
 */

const SITE_NAME = "Diyarbakır Etkinlik";

/** The site's account on Instagram, where the weekly posts go (scripts/social). */
export const INSTAGRAM_URL = "https://www.instagram.com/diyarbakiretkinlik2112/";

/**
 * Gives search engines the site's name for its results. The host is the last
 * alternative on purpose: Google showed the results under "Vercel", the name
 * of the domain this subdomain sits on, and its site-name guide says to
 * offer the site's own host as the fallback for when it will not use the
 * name.
 */
export function webSiteJsonLd(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: SITE_NAME,
    alternateName: ["Diyarbakır Etkinlikleri", new URL(siteUrl).host],
    url: `${siteUrl}/`,
    inLanguage: "tr-TR",
  };
}

/**
 * Ties the site to its accounts elsewhere: `sameAs` is how a search engine
 * is told that a profile on another site belongs to this one. Google reads
 * this from the home page alone and asks that the name match the site name
 * above, and that the logo be at least 112 pixels square at an address it
 * may crawl.
 */
export function organizationJsonLd(siteUrl: string) {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: SITE_NAME,
    url: `${siteUrl}/`,
    logo: `${siteUrl}/icons/icon-512.png`,
    sameAs: [INSTAGRAM_URL],
  };
}

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test, { describe } from "node:test";

import { INSTAGRAM_URL, organizationJsonLd, webSiteJsonLd } from "./site-identity";

const SITE = "https://diyarbakiretkinlik.vercel.app";

describe("the site's name for search results", () => {
  test("offers the name, its plural and the host, in that order", () => {
    // The host is the last alternative on purpose: see the comment on webSiteJsonLd.
    assert.deepEqual(webSiteJsonLd(SITE), {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: "Diyarbakır Etkinlik",
      alternateName: ["Diyarbakır Etkinlikleri", "diyarbakiretkinlik.vercel.app"],
      url: "https://diyarbakiretkinlik.vercel.app/",
      inLanguage: "tr-TR",
    });
  });

  test("follows the site to another address", () => {
    const data = webSiteJsonLd("https://etkinlik.example");
    assert.equal(data.url, "https://etkinlik.example/");
    assert.equal(data.alternateName.at(-1), "etkinlik.example");
  });
});

describe("who is behind the site", () => {
  test("names the site's Instagram account as its own", () => {
    const data = organizationJsonLd(SITE);
    assert.equal(data["@type"], "Organization");
    assert.equal(data.url, "https://diyarbakiretkinlik.vercel.app/");
    assert.deepEqual(data.sameAs, [INSTAGRAM_URL]);
  });

  test("goes by the same name as the site", () => {
    // Google asks for the organization's name to match the site name it is given.
    assert.equal(organizationJsonLd(SITE).name, webSiteJsonLd(SITE).name);
  });

  test("links the account's profile page", () => {
    const url = new URL(INSTAGRAM_URL);
    assert.equal(url.origin, "https://www.instagram.com");
    assert.match(url.pathname, /^\/[a-z0-9._]+\/$/);
  });

  test("shows a logo that exists and is large enough for Google", () => {
    const logo = new URL(organizationJsonLd(SITE).logo);
    assert.equal(logo.origin, SITE);
    const png = readFileSync(fileURLToPath(new URL(`../public${logo.pathname}`, import.meta.url)));
    // A PNG states its width and height right after its signature and the IHDR tag.
    assert.equal(png.toString("latin1", 12, 16), "IHDR");
    const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    // Google's minimum for an organization's logo is 112 by 112 pixels.
    assert.ok(width >= 112 && height >= 112, `${width}x${height}`);
    assert.equal(width, height);
  });
});

// See lib/istanbul-time.test.ts for why the runtime timezone is pinned to a
// non-Turkey, DST-observing zone here. It matters especially for this file:
// the bug this guards against is date arithmetic that silently uses the
// runtime's calendar instead of Istanbul's.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  addCalendarDays,
  buildListingHref,
  calendarStartMonth,
  getUpcomingFloor,
  isFreePrice,
  isPastDay,
  listingIndexing,
  listingLinkRel,
  listingParamsFromUrl,
  matchesPriceFilter,
  matchesSearch,
  parseDayParam,
  parsePriceTL,
  weekendRange,
} from "./event-filters";

describe("getUpcomingFloor", () => {
  test("is midnight Istanbul (21:00 UTC the previous day)", () => {
    assert.equal(getUpcomingFloor("2026-09-18"), "2026-09-17T21:00:00.000Z");
  });
});

describe("addCalendarDays", () => {
  test("crosses a month boundary", () => {
    assert.equal(addCalendarDays("2026-09-28", 7), "2026-10-05");
  });

  test("crosses a year boundary", () => {
    assert.equal(addCalendarDays("2026-12-30", 3), "2027-01-02");
  });

  test("steps exactly one day across a US DST transition", () => {
    // The runtime is America/New_York, which springs forward on 2026-03-08.
    assert.equal(addCalendarDays("2026-03-07", 1), "2026-03-08");
    assert.equal(addCalendarDays("2026-03-08", 1), "2026-03-09");
  });
});

describe("calendarStartMonth", () => {
  const days = ["2026-10-01", "2026-10-04", "2026-11-12"];

  test("prefers the selected day's month", () => {
    assert.equal(calendarStartMonth(days, "2026-09-27", "2026-11-12"), "2026-11");
  });

  test("otherwise opens on the next event's month", () => {
    assert.equal(calendarStartMonth(days, "2026-09-27"), "2026-10");
  });

  test("falls back to this month when nothing is coming up", () => {
    assert.equal(calendarStartMonth([], "2026-09-27"), "2026-09");
  });
});

describe("parseDayParam", () => {
  test("accepts a real date", () => {
    assert.equal(parseDayParam("2026-09-26"), "2026-09-26");
  });

  test("rejects junk and impossible dates", () => {
    // ?gun= is user-controllable.
    assert.equal(parseDayParam(undefined), undefined);
    assert.equal(parseDayParam("yarin"), undefined);
    assert.equal(parseDayParam("2026-9-26"), undefined);
    assert.equal(parseDayParam("2026-02-30"), undefined);
  });

  test("rejects a day or month no calendar has, instead of failing on it", () => {
    // Date cannot read these at all: asking it for the day back used to throw,
    // and the listing answered such an address with an error page.
    assert.equal(parseDayParam("2026-12-32"), undefined);
    assert.equal(parseDayParam("2026-13-01"), undefined);
    assert.equal(parseDayParam("2026-00-10"), undefined);
    assert.equal(parseDayParam("9999-99-99"), undefined);
  });
});

describe("buildListingHref", () => {
  test("adds a param and keeps the others", () => {
    assert.equal(
      buildListingHref({ kategori: "konser" }, { gun: "2026-09-26" }),
      "/kategori/konser?gun=2026-09-26",
    );
  });

  test("removes a param set to undefined or empty", () => {
    assert.equal(buildListingHref({ kategori: "konser", gun: "2026-09-26" }, { gun: undefined }), "/kategori/konser");
    assert.equal(buildListingHref({ kategori: "konser", gun: "2026-09-26" }, { kategori: undefined }), "/?gun=2026-09-26");
    assert.equal(buildListingHref({ fiyat: "300" }, { fiyat: "" }), "/");
  });

  test("always emits keys in the same order", () => {
    assert.equal(
      buildListingHref({ gorunum: "harita", q: "caz", fiyat: "300" }, { gun: "2026-09-26" }),
      "/?q=caz&gun=2026-09-26&fiyat=300&gorunum=harita",
    );
  });

  test("encodes search text", () => {
    assert.equal(buildListingHref({}, { q: "Şehinşah & co" }), "/?q=%C5%9Eehin%C5%9Fah+%26+co");
  });

  test("puts the category in the path, on its own page", () => {
    assert.equal(buildListingHref({ q: "caz" }, { kategori: "stand-up" }), "/kategori/stand-up?q=caz");
  });
});

describe("isPastDay", () => {
  test("is true only for a real day before today", () => {
    assert.equal(isPastDay("2026-10-24", "2026-12-22"), true);
    assert.equal(isPastDay("2026-12-21", "2026-12-22"), true);
    // Today's page still has tonight's events on it.
    assert.equal(isPastDay("2026-12-22", "2026-12-22"), false);
    assert.equal(isPastDay("2027-01-01", "2026-12-22"), false);
  });

  test("is false without a day, or with one that is not a date", () => {
    assert.equal(isPastDay(null, "2026-12-22"), false);
    assert.equal(isPastDay(undefined, "2026-12-22"), false);
    assert.equal(isPastDay("dun", "2026-12-22"), false);
    assert.equal(isPastDay("2026-02-30", "2026-12-22"), false);
    assert.equal(isPastDay("2026-12-32", "2026-12-22"), false);
  });
});

describe("listingIndexing", () => {
  test("the bare listing, a price filter and the map view name the unfiltered page", () => {
    for (const params of [{}, { fiyat: "300" }, { gorunum: "harita" }, { kategori: "konser", fiyat: "ucretsiz" }]) {
      assert.deepEqual(listingIndexing(params, "/kategori/konser"), { alternates: { canonical: "/kategori/konser" } });
    }
  });

  test("a single day or a search stays out of the index, and claims no canonical", () => {
    for (const params of [{ gun: "2026-12-25" }, { q: "caz" }, { gun: "2026-12-25", fiyat: "300", gorunum: "harita" }]) {
      assert.deepEqual(listingIndexing(params, "/"), { robots: { index: false, follow: true } });
    }
  });
});

describe("listingLinkRel", () => {
  test("marks a filtered view nofollow and leaves a page of its own alone", () => {
    assert.equal(listingLinkRel("/?gun=2026-12-25"), "nofollow");
    assert.equal(listingLinkRel("/kategori/konser?fiyat=300&gorunum=harita"), "nofollow");
    assert.equal(listingLinkRel("/"), undefined);
    assert.equal(listingLinkRel("/kategori/konser"), undefined);
    assert.equal(listingLinkRel("/bu-hafta-sonu"), undefined);
  });
});

describe("listingParamsFromUrl", () => {
  test("reads the home page's search params", () => {
    assert.deepEqual(listingParamsFromUrl("/", new URLSearchParams("q=caz&gun=2026-09-26")), {
      q: "caz",
      gun: "2026-09-26",
    });
  });

  test("reads the category from a category page's path", () => {
    assert.deepEqual(listingParamsFromUrl("/kategori/konser", new URLSearchParams("fiyat=300")), {
      fiyat: "300",
      kategori: "konser",
    });
  });

  test("returns null off the listing", () => {
    assert.equal(listingParamsFromUrl("/etkinlik/abc", new URLSearchParams()), null);
    assert.equal(listingParamsFromUrl("/kategori/konser/x", new URLSearchParams()), null);
  });

  test("ignores a ?kategori= that contradicts the path", () => {
    assert.equal(listingParamsFromUrl("/kategori/konser", new URLSearchParams("kategori=tiyatro"))?.kategori, "konser");
  });
});

describe("parsePriceTL", () => {
  test("reads a plain amount", () => {
    assert.equal(parsePriceTL("600 TL"), 600);
  });

  test("treats '.' as a thousands separator", () => {
    assert.equal(parsePriceTL("1.000 TL"), 1000);
    assert.equal(parsePriceTL("₺1.250,00"), 1250);
  });

  test("drops kuruş", () => {
    assert.equal(parsePriceTL("150,50 TL"), 150);
  });

  test("takes the lowest end of a range", () => {
    assert.equal(parsePriceTL("300 - 500 TL"), 300);
  });

  test("returns 0 for free and null for unknown or no number", () => {
    assert.equal(parsePriceTL(null), null);
    assert.equal(parsePriceTL("  "), null);
    assert.equal(parsePriceTL("Ücretsiz"), 0);
    assert.equal(parsePriceTL("Kapıda satış"), null);
  });
});

describe("isFreePrice", () => {
  test("recognizes spelled-out free prices, but not a missing one", () => {
    assert.equal(isFreePrice(null), false);
    assert.equal(isFreePrice(""), false);
    assert.equal(isFreePrice("Ücretsiz giriş"), true);
    assert.equal(isFreePrice("75 TL"), false);
  });
});

describe("matchesSearch", () => {
  // The municipality's name for the main hall; the hall's page and the card
  // carry the ticket sellers' name (see KNOWN_VENUES in lib/venue-pages.ts).
  const play = {
    title: "Xewna Şeveke Havînê",
    description: "Şehir Tiyatrosu'nun yeni oyunu.",
    venue: { name: "Çand Amed Kültür ve Kongre Merkezi" },
  };

  test("finds an event by the name its venue's page carries", () => {
    assert.equal(matchesSearch(play, "sezai karakoç"), true);
  });

  test("still finds it by the name its source gave the venue", () => {
    assert.equal(matchesSearch(play, "çand amed"), true);
  });

  test("finds an event at the main hall by the hall's other name", () => {
    const concert = { title: "Konser", description: null, venue: { name: "Diyarbakır Sezai Karakoç KKM" } };
    assert.equal(matchesSearch(concert, "çand amed"), true);
    assert.equal(matchesSearch(concert, "ÇAND AMED KÜLTÜR"), true);
  });

  test("finds nothing at another venue by it", () => {
    const concert = { title: "Konser", description: null, venue: { name: "Mordem Sanat Merkezi" } };
    assert.equal(matchesSearch(concert, "çand amed"), false);
  });

  test("looks in the title and the description, ignoring case the Turkish way", () => {
    assert.equal(matchesSearch(play, "XEWNA"), true);
    assert.equal(matchesSearch(play, "ŞEHİR TİYATROSU"), true);
    assert.equal(matchesSearch(play, "konser"), false);
  });

  test("matches an event without a venue or a description on what it has", () => {
    const bare = { title: "Amedspor - Kocaelispor", description: null, venue: null };
    assert.equal(matchesSearch(bare, "amedspor"), true);
    assert.equal(matchesSearch(bare, "stadyum"), false);
  });

  test("no search text keeps everything", () => {
    assert.equal(matchesSearch(play, undefined), true);
    assert.equal(matchesSearch(play, ""), true);
  });
});

describe("matchesPriceFilter", () => {
  test("'ucretsiz' keeps only free events", () => {
    assert.equal(matchesPriceFilter("Ücretsiz", "ucretsiz"), true);
    assert.equal(matchesPriceFilter("70 TL", "ucretsiz"), false);
    assert.equal(matchesPriceFilter(null, "ucretsiz"), false);
  });

  test("'300' keeps free events and anything up to 300 TL", () => {
    assert.equal(matchesPriceFilter("Ücretsiz", "300"), true);
    assert.equal(matchesPriceFilter(null, "300"), false);
    assert.equal(matchesPriceFilter("300 TL", "300"), true);
    assert.equal(matchesPriceFilter("301 TL", "300"), false);
    assert.equal(matchesPriceFilter("1.000 TL", "300"), false);
  });

  test("'300' drops events whose price can't be read", () => {
    assert.equal(matchesPriceFilter("Kapıda satış", "300"), false);
  });

  test("no filter or an unknown value keeps everything", () => {
    assert.equal(matchesPriceFilter("1.000 TL", undefined), true);
    assert.equal(matchesPriceFilter("1.000 TL", "bedava"), true);
  });
});

describe("weekendRange", () => {
  // 2026-10-19 is a Monday.
  test("Monday to Thursday: the coming Friday to Sunday", () => {
    assert.deepEqual(weekendRange("2026-10-19"), { from: "2026-10-23", to: "2026-10-25" });
    assert.deepEqual(weekendRange("2026-10-22"), { from: "2026-10-23", to: "2026-10-25" });
  });

  test("during the weekend: from today to Sunday", () => {
    assert.deepEqual(weekendRange("2026-10-23"), { from: "2026-10-23", to: "2026-10-25" });
    assert.deepEqual(weekendRange("2026-10-24"), { from: "2026-10-24", to: "2026-10-25" });
    assert.deepEqual(weekendRange("2026-10-25"), { from: "2026-10-25", to: "2026-10-25" });
  });

  test("crosses a month boundary", () => {
    assert.deepEqual(weekendRange("2026-10-27"), { from: "2026-10-30", to: "2026-11-01" });
  });
});

/**
 * Tests for the search-engine metadata built for event pages: the <title>,
 * the meta description, the schema.org Event JSON-LD and the "has this
 * event ended" check that drops old events from the index.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { dayEventTimes } from "./day-events";
import {
  eventJsonLd,
  eventMetaDescription,
  eventPageTitle,
  isPastEvent,
  serializeJsonLd,
  venueMetaDescription,
  venuePageTitle,
} from "./event-seo";

const EVENT = {
  title: "Hep Yek - İSTANBUL DT - 22.DOA",
  description: "Bir aile komedisi.",
  // 20:00 Istanbul.
  start_at: "2026-10-02T17:00:00.000Z",
  end_at: null as string | null,
  price: "80 TL",
  image_url: "https://cdn.example.com/hep-yek.jpg",
  source_url: "https://biletinial.com/tr-tr/tiyatro/hep-yek",
  venue: { name: "Diyarbakır DT", address: "Ofis, Diyarbakır", lat: 37.91, lng: 40.23 },
};

describe("eventPageTitle", () => {
  test("names the show, the date and the venue", () => {
    assert.equal(eventPageTitle(EVENT), "Hep Yek – 2 Ekim 2026, Diyarbakır Devlet Tiyatrosu");
  });

  test("adds the city when the venue name lacks it", () => {
    const event = { ...EVENT, title: "Jurnal", venue: { ...EVENT.venue, name: "Holly Stone Performance Hall" } };
    assert.equal(eventPageTitle(event), "Jurnal – 2 Ekim 2026, Holly Stone Performance Hall, Diyarbakır");
  });

  test("names a concert the way people search for it", () => {
    const venue = { ...EVENT.venue, name: "Sezai Karakoç KKM" };
    const concert = { ...EVENT, venue, category: { slug: "konser" } };
    assert.equal(
      eventPageTitle({ ...concert, title: "Evgeny Grinko" }),
      "Evgeny Grinko Diyarbakır Konseri – 2 Ekim 2026, Sezai Karakoç Kültür ve Kongre Merkezi",
    );
    assert.equal(
      eventPageTitle({ ...concert, title: "Rewşan Konseri" }),
      "Rewşan Diyarbakır Konseri – 2 Ekim 2026, Sezai Karakoç Kültür ve Kongre Merkezi",
    );
  });

  test("leaves a concert title that already names the city, and non-concerts, alone", () => {
    const concert = { ...EVENT, category: { slug: "konser" } };
    assert.ok(eventPageTitle({ ...concert, title: "Diyarbakır Senfoni Konseri" }).startsWith("Diyarbakır Senfoni Konseri –"));
    assert.ok(eventPageTitle({ ...EVENT, title: "Jurnal", category: { slug: "tiyatro" } }).startsWith("Jurnal –"));
  });

  test("falls back to the city when there is no venue", () => {
    assert.equal(eventPageTitle({ ...EVENT, title: "Jurnal", venue: null }), "Jurnal – 2 Ekim 2026, Diyarbakır");
  });
});

describe("eventMetaDescription", () => {
  test("leads with the facts, then the source description", () => {
    assert.equal(
      eventMetaDescription(EVENT),
      "Hep Yek (İstanbul Devlet Tiyatrosu): 2 Ekim 2026 Cuma 20:00, Diyarbakır Devlet Tiyatrosu. Bilet: 80 TL. Bir aile komedisi.",
    );
  });

  test("skips an unknown price and stays within 160 characters", () => {
    const text = eventMetaDescription({ ...EVENT, price: null, description: "a".repeat(300) });
    assert.ok(!text.includes("Bilet"));
    assert.ok(text.length <= 160, `length ${text.length}`);
    assert.ok(text.endsWith("…"));
  });
});

describe("eventMetaDescription and artist lines", () => {
  const concert = { ...EVENT, price: null, venue: null, title: "Çelik Konseri" };

  test("drops an artist line that is a placeholder or repeats the title", () => {
    for (const description of ["Sanatçılar: Sanatçı", "Sanatçılar: Çelik"]) {
      assert.equal(eventMetaDescription({ ...concert, description }), "Çelik Konseri: 2 Ekim 2026 Cuma 20:00, Diyarbakır.");
    }
  });

  test("keeps artists the title does not name, and the text around the line", () => {
    assert.match(eventMetaDescription({ ...concert, description: "Sanatçılar: Çelik, Sıla" }), /Sanatçılar: Çelik, Sıla$/);
    assert.match(
      eventMetaDescription({ ...concert, description: "Sanatçılar: Sanatçı\nAçık havada." }),
      /Diyarbakır\. Açık havada\.$/,
    );
  });
});

describe("venue pages", () => {
  const show = (title: string, start_at: string) => ({ title, start_at });

  test("names the venue's city in the title unless its name already does", () => {
    assert.equal(venuePageTitle("Holly Stone Performance Hall"), "Holly Stone Performance Hall Etkinlikleri, Diyarbakır");
    assert.equal(venuePageTitle("Diyarbakır Devlet Tiyatrosu"), "Diyarbakır Devlet Tiyatrosu Etkinlikleri");
  });

  test("lists what is on, each show once at its first date, soonest first", () => {
    assert.equal(
      venueMetaDescription("Valora Events", [
        show("Emir Can İğrek Konseri", "2027-02-03T18:00:00.000Z"),
        show("Hep Yek - İSTANBUL DT - 22.DOA", "2027-01-24T17:00:00.000Z"),
        show("Hep Yek - İSTANBUL DT - 22.DOA", "2027-01-23T17:00:00.000Z"),
      ]),
      "Valora Events (Diyarbakır) yaklaşan etkinlikler: Hep Yek (23 Ocak), Emir Can İğrek Konseri (3 Şubat). Tarih, fiyat ve bilet bağlantılarıyla.",
    );
  });

  test("counts what does not fit and never passes 160 characters", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      show(`Uzun Adlı Bir Gösteri ${i + 1}`, `2027-01-${String(i + 10)}T17:00:00.000Z`),
    );
    const text = venueMetaDescription("Diyarbakır Devlet Tiyatrosu", many);
    assert.ok(text.length <= 160, `length ${text.length}`);
    assert.match(text, /^Diyarbakır Devlet Tiyatrosu yaklaşan etkinlikler: Uzun Adlı Bir Gösteri 1 \(10 Ocak\)/);
    assert.match(text, / ve \d+ etkinlik daha\./);
    assert.ok(venueMetaDescription("X", [show("a".repeat(300), "2027-01-10T17:00:00.000Z")]).length <= 160);
  });

  test("says so plainly when nothing is on", () => {
    assert.equal(venueMetaDescription("Babel Terrace", []), "Babel Terrace (Diyarbakır) etkinlik takvimi: tarih, fiyat ve bilet bağlantılarıyla.");
  });
});

describe("eventJsonLd", () => {
  const ld = eventJsonLd(EVENT, "https://site.example/etkinlik/1");

  test("is a schema.org Event with the required fields", () => {
    assert.equal(ld["@context"], "https://schema.org");
    assert.equal(ld["@type"], "Event");
    assert.equal(ld.name, "Hep Yek");
    assert.equal(ld.startDate, "2026-10-02T20:00:00+03:00");
    assert.equal(ld.eventAttendanceMode, "https://schema.org/OfflineEventAttendanceMode");
    assert.deepEqual(ld.location, {
      "@type": "Place",
      name: "Diyarbakır Devlet Tiyatrosu",
      address: {
        "@type": "PostalAddress",
        streetAddress: "Ofis, Diyarbakır",
        addressLocality: "Diyarbakır",
        addressCountry: "TR",
      },
      geo: { "@type": "GeoCoordinates", latitude: 37.91, longitude: 40.23 },
    });
  });

  test("offers a TRY price pointing at the ticket page", () => {
    assert.deepEqual(ld.offers, {
      "@type": "Offer",
      price: 80,
      priceCurrency: "TRY",
      url: "https://biletinial.com/tr-tr/tiyatro/hep-yek",
    });
  });

  test("prices a free event at 0 and leaves out an unknown price", () => {
    assert.equal(eventJsonLd({ ...EVENT, price: "Ücretsiz" }, "u").offers?.price, 0);
    assert.equal(eventJsonLd({ ...EVENT, price: null }, "u").offers, undefined);
  });

  test("uses a real end time", () => {
    assert.equal(eventJsonLd({ ...EVENT, end_at: "2026-10-02T19:00:00.000Z" }, "u").endDate, "2026-10-02T22:00:00+03:00");
  });

  test("without a real end time, ends on the start day with no time made up", () => {
    assert.equal(eventJsonLd({ ...EVENT, end_at: null }, "u").endDate, "2026-10-02");
    assert.equal(eventJsonLd({ ...EVENT, end_at: EVENT.start_at }, "u").endDate, "2026-10-02");
  });

  test("names the company of a Devlet Tiyatroları listing as the performer", () => {
    assert.deepEqual(ld.performer, [{ "@type": "PerformingGroup", name: "İstanbul Devlet Tiyatrosu" }]);
  });

  test("reads performers from a 'Sanatçılar:' description", () => {
    const event = { ...EVENT, title: "Jurnal", description: "Sanatçılar: Bülent Emrah, Barış" };
    assert.deepEqual(eventJsonLd(event, "u").performer, [
      { "@type": "Person", name: "Bülent Emrah" },
      { "@type": "Person", name: "Barış" },
    ]);
  });

  test("skips bubilet's 'Sanatçı' placeholder and falls back to the title", () => {
    const placeholder = { ...EVENT, title: "Dj Feyza Irmak Konseri", description: "Sanatçılar: Sanatçı" };
    assert.deepEqual(eventJsonLd(placeholder, "u").performer, [{ "@type": "Person", name: "Dj Feyza Irmak" }]);
    const nothingElse = { ...EVENT, title: "Çocuk Sirki", description: "Sanatçılar: Sanatçı" };
    assert.equal(eventJsonLd(nothingElse, "u").performer, undefined);
  });

  test("reads the performer from an 'X Konseri' title", () => {
    const event = { ...EVENT, title: "Rewşan Konseri", description: null };
    assert.deepEqual(eventJsonLd(event, "u").performer, [{ "@type": "Person", name: "Rewşan" }]);
  });

  test("leaves the performer out when nothing names one", () => {
    assert.equal(eventJsonLd({ ...EVENT, title: "Diyarbakır'da 3 Dev Eğlence", description: "Çocuk şenliği." }, "u").performer, undefined);
  });

  test("still has a location without a venue", () => {
    const location = eventJsonLd({ ...EVENT, venue: null }, "u").location;
    assert.equal(location.name, "Diyarbakır");
  });
});

describe("serializeJsonLd", () => {
  test("escapes '<' so scraped text can't close the script tag", () => {
    const json = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    assert.ok(!json.includes("<"));
    assert.deepEqual(JSON.parse(json), { name: "</script><script>alert(1)</script>" });
  });
});

describe("isPastEvent", () => {
  // Midnight Istanbul on 2026-10-03.
  const floor = "2026-10-02T21:00:00.000Z";

  test("an event that started before today is past", () => {
    assert.equal(isPastEvent({ start_at: "2026-10-02T17:00:00.000Z", end_at: null }, floor), true);
  });

  test("an event today is not past", () => {
    assert.equal(isPastEvent({ start_at: "2026-10-03T17:00:00.000Z", end_at: null }, floor), false);
  });

  test("a multi-day event still running is not past", () => {
    assert.equal(
      isPastEvent({ start_at: "2026-09-30T07:00:00.000Z", end_at: "2026-10-05T15:00:00.000Z" }, floor),
      false,
    );
  });
});

describe("an event without an hour", () => {
  // The university's symposium, listed by its days alone and stored from
  // 00:00 of the first to 23:59 of the last (lib/day-events.ts).
  const KURULTAY = {
    ...EVENT,
    title: "40. Ulusal Dilbilim Kurultayı",
    description: "40. Ulusal Dilbilim Kurultayı\n29-30 Nisan 2027\nDicle Üniversitesi / Diyarbakır",
    ...dayEventTimes("2027-04-29", "2027-04-30"),
    price: null,
    source_url: "https://dicle.edu.tr/etkinlikler/1279?lang=tr",
    venue: { name: "Dicle Üniversitesi", address: null, lat: null, lng: null },
  };
  const ONE_DAY = { ...KURULTAY, ...dayEventTimes("2027-04-29") };

  test("the title names its days", () => {
    assert.equal(
      eventPageTitle(KURULTAY),
      "40. Ulusal Dilbilim Kurultayı – 29-30 Nisan 2027, Dicle Üniversitesi, Diyarbakır",
    );
    assert.equal(
      eventPageTitle(ONE_DAY),
      "40. Ulusal Dilbilim Kurultayı – 29 Nisan 2027, Dicle Üniversitesi, Diyarbakır",
    );
    assert.equal(
      eventPageTitle({ ...KURULTAY, ...dayEventTimes("2027-04-30", "2027-05-02") }),
      "40. Ulusal Dilbilim Kurultayı – 30 Nisan - 2 Mayıs 2027, Dicle Üniversitesi, Diyarbakır",
    );
  });

  test("the description gives the days and no midnight hour", () => {
    const text = eventMetaDescription(KURULTAY);
    assert.ok(
      text.startsWith("40. Ulusal Dilbilim Kurultayı: 29-30 Nisan 2027, Dicle Üniversitesi, Diyarbakır."),
      text,
    );
    assert.equal(text.includes("00:00"), false);
    const oneDay = eventMetaDescription(ONE_DAY);
    assert.ok(
      oneDay.startsWith("40. Ulusal Dilbilim Kurultayı: 29 Nisan 2027 Perşembe, Dicle Üniversitesi, Diyarbakır."),
      oneDay,
    );
  });

  test("the structured data carries dates, not times", () => {
    const data = eventJsonLd(KURULTAY, "https://example.com/etkinlik/1");
    assert.equal(data.startDate, "2027-04-29");
    assert.equal(data.endDate, "2027-04-30");
    const oneDay = eventJsonLd(ONE_DAY, "https://example.com/etkinlik/1");
    assert.equal(oneDay.startDate, "2027-04-29");
    assert.equal(oneDay.endDate, "2027-04-29");
  });

  test("is not past until its last day is over", () => {
    const floorOf = (day: string) => new Date(`${day}T00:00+03:00`).toISOString();
    assert.equal(isPastEvent(KURULTAY, floorOf("2027-04-30")), false);
    assert.equal(isPastEvent(KURULTAY, floorOf("2027-05-01")), true);
  });
});

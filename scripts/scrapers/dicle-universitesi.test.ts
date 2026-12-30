/**
 * Tests for the Dicle Üniversitesi parser. Body texts are copied from real
 * API responses (https://dicle.edu.tr/api/activity, 2026-12-08).
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { activityToEvent, parseDayRange, parseHours, parseVenue, type DicleActivity } from "./dicle-universitesi";

function activity(title: string, html: string, overrides: Partial<DicleActivity> = {}): DicleActivity {
  return {
    id: 1421,
    localizations: [
      // Midnight Istanbul on 17 December.
      { languageCode: "tr", title, startDate: "2026-12-16T21:00:00.000Z", contentData: { data: html } },
    ],
    media: [{ url: "/minio/dicle/ETKINLIK/file-1.jpg" }],
    ...overrides,
  };
}

/** An activity with the days the API gives it: midnight Istanbul, as ISO instants. */
function onDays(title: string, html: string, startDate: string, endDate: string | null): DicleActivity {
  return {
    id: 1279,
    localizations: [{ languageCode: "tr", title, startDate, endDate, contentData: { data: html } }],
    media: [{ url: "/minio/dicle/ETKINLIK/file-2.jpg" }],
  };
}

// The three activities the API listed on 2026-12-30, none with an hour.
const KURULTAY_HTML =
  '<p style="text-align:center;">40. Ulusal Dilbilim Kurultayı</p><p style="text-align:center;">&nbsp;</p><p style="text-align:center;">29-30 Nisan 2027</p><p style="text-align:center;">Dicle Üniversitesi / Diyarbakır</p><p style="text-align:center;">&nbsp;</p><p style="text-align:center;">🔗 Detaylı bilgi için: https://www.udk40.com/</p>';
const TUNA_HTML =
  '<p style="text-align:center;">Tuna\'dan Dicle\'ye: Uluslararası Tarih ve Edebiyat Sempozyumu</p><p style="text-align:center;">6–7 Mayıs 2027&nbsp;</p><p style="text-align:center;">Dicle Üniversitesi, Diyarbakır/Türkiye</p><p style="text-align:center;">Özet gönderim son tarihi: 15 Ocak 2027</p>';
const MIMARLIK_HTML =
  '<p style="text-align:center;">5. Uluslararası Mimarlık Sempozyumu</p><p style="text-align:center;">Tarih: 14–15 Ekim 2027</p><p style="text-align:center;">Özet Gönderim Son Tarih: 15 Eylül 2027</p><p style="text-align:center;">Yer: Dicle Üniversitesi Kongre Merkezi</p>';

const CONCERT_HTML =
  '<p style="text-align:center;">Nostaljik Anadolu Rock Konseri – NART</p><p style="text-align:center;">Tarih: 17 Aralık 2026, Perşembe<br>Saat: 12.30–14.00<br>Yer: Dicle Üniversitesi 15 Temmuz Kültür ve Kongre Merkezi Ziya Gökalp Salonu</p>';

describe("parseHours", () => {
  test("reads the spellings the university uses", () => {
    assert.deepEqual(parseHours(["Saat: 13.00"]), { start: "13:00", end: null });
    assert.deepEqual(parseHours(["Saat 13:30"]), { start: "13:30", end: null });
    assert.deepEqual(parseHours(["Saat: 09.30 – 15.00"]), { start: "09:30", end: "15:00" });
    assert.deepEqual(parseHours(["Saat: 12.30–14.00"]), { start: "12:30", end: "14:00" });
  });

  test("returns null when no hour is stated", () => {
    assert.equal(parseHours(["Tarih: 14 Aralık 2026 Pazartesi", "11-12 Aralık 2026"]), null);
  });
});

describe("parseDayRange", () => {
  test("reads the spellings the university uses", () => {
    assert.deepEqual(parseDayRange(["29-30 Nisan 2027"]), { from: "2027-04-29", to: "2027-04-30" });
    assert.deepEqual(parseDayRange(["6–7 Mayıs 2027"]), { from: "2027-05-06", to: "2027-05-07" });
    assert.deepEqual(parseDayRange(["Tarih: 14–15 Ekim 2027"]), { from: "2027-10-14", to: "2027-10-15" });
  });

  test("takes the first line that is one", () => {
    assert.deepEqual(parseDayRange(["40. Ulusal Dilbilim Kurultayı", "29-30 Nisan 2027", "1-2 Mayıs 2027"]), {
      from: "2027-04-29",
      to: "2027-04-30",
    });
  });

  test("returns null for a single day, another date and a range that is no date", () => {
    assert.equal(parseDayRange(["Tarih: 17 Aralık 2026, Perşembe"]), null);
    assert.equal(parseDayRange(["Özet gönderim son tarihi: 15 Ocak 2027"]), null);
    assert.equal(parseDayRange(["30-29 Nisan 2027"]), null);
    assert.equal(parseDayRange(["30-31 Nisan 2027"]), null);
    assert.equal(parseDayRange(["Saat: 12.30–14.00"]), null);
  });
});

describe("parseVenue", () => {
  test("keeps a room that already names the university", () => {
    assert.equal(
      parseVenue(["Yer: Dicle Üniversitesi Hastanesi Başhekimlik Konferans Salonu"]),
      "Dicle Üniversitesi Hastanesi Başhekimlik Konferans Salonu",
    );
  });

  test("puts a bare room under the university", () => {
    assert.equal(parseVenue(["Yer: Resim Fuaye Alanı"]), "Dicle Üniversitesi Resim Fuaye Alanı");
    assert.equal(
      parseVenue(["Yer:15 Temmuz Kongre ve Kültür Merkezi – Orhan Asena Salonu"]),
      "Dicle Üniversitesi 15 Temmuz Kongre ve Kültür Merkezi – Orhan Asena Salonu",
    );
  });

  test("falls back to the university when no place is given", () => {
    assert.equal(parseVenue(["Saat: 13.00"]), "Dicle Üniversitesi");
  });
});

describe("activityToEvent", () => {
  test("builds an event with Istanbul times from the day plus the stated hours", () => {
    assert.deepEqual(activityToEvent(activity("Nostaljik Anadolu Rock Konseri – NART", CONCERT_HTML)), {
      title: "Nostaljik Anadolu Rock Konseri – NART",
      description:
        "Nostaljik Anadolu Rock Konseri – NART\nTarih: 17 Aralık 2026, Perşembe\nSaat: 12.30–14.00\nYer: Dicle Üniversitesi 15 Temmuz Kültür ve Kongre Merkezi Ziya Gökalp Salonu",
      start_at: "2026-12-17T09:30:00.000Z",
      end_at: "2026-12-17T11:00:00.000Z",
      venue_name: "Dicle Üniversitesi 15 Temmuz Kültür ve Kongre Merkezi Ziya Gökalp Salonu",
      category_name: "Konser",
      price: null,
      source_url: "https://dicle.edu.tr/etkinlikler/1421?lang=tr",
      image_url: "https://dicle.edu.tr/minio/dicle/ETKINLIK/file-1.jpg",
    });
  });

  test("keeps an activity with no stated hour by its days, from midnight to 23:59", () => {
    const event = activityToEvent(
      onDays("40. Ulusal Dilbilim Kurultayı", KURULTAY_HTML, "2027-04-28T21:00:00.000Z", "2027-04-29T21:00:00.000Z"),
    );
    assert.deepEqual(event, {
      title: "40. Ulusal Dilbilim Kurultayı",
      description:
        "40. Ulusal Dilbilim Kurultayı\n29-30 Nisan 2027\nDicle Üniversitesi / Diyarbakır\n🔗 Detaylı bilgi için: https://www.udk40.com/",
      // 29 April 00:00 to 30 April 23:59, Istanbul: see lib/day-events.ts.
      start_at: "2027-04-28T21:00:00.000Z",
      end_at: "2027-04-30T20:59:00.000Z",
      venue_name: "Dicle Üniversitesi",
      category_name: "Seminer",
      price: null,
      source_url: "https://dicle.edu.tr/etkinlikler/1279?lang=tr",
      image_url: "https://dicle.edu.tr/minio/dicle/ETKINLIK/file-2.jpg",
    });
  });

  test("takes the last day from the text when it and the end date disagree", () => {
    // The API's end date said 8 May; the announcement itself says 6–7 May.
    const event = activityToEvent(
      onDays(
        "Tuna'dan Dicle'ye: Uluslararası Tarih ve Edebiyat Sempozyumu",
        TUNA_HTML,
        "2027-05-05T21:00:00.000Z",
        "2027-05-07T21:00:00.000Z",
      ),
    );
    assert.equal(event?.start_at, "2027-05-05T21:00:00.000Z");
    assert.equal(event?.end_at, "2027-05-07T20:59:00.000Z");
  });

  test("keeps the API's days when the text's range starts on another day", () => {
    const html = "<p>1-2 Nisan 2027</p><p>Yer: Kongre Merkezi</p>";
    const event = activityToEvent(onDays("Bahar Şenliği", html, "2027-04-28T21:00:00.000Z", "2027-04-29T21:00:00.000Z"));
    assert.equal(event?.start_at, "2027-04-28T21:00:00.000Z");
    assert.equal(event?.end_at, "2027-04-30T20:59:00.000Z");
  });

  test("is one day long with no end date and no range in the text", () => {
    const event = activityToEvent(onDays("Kariyer Günü", "<p>Yer: Kongre Merkezi</p>", "2027-04-28T21:00:00.000Z", null));
    assert.equal(event?.start_at, "2027-04-28T21:00:00.000Z");
    assert.equal(event?.end_at, "2027-04-29T20:59:00.000Z");
    assert.equal(event?.venue_name, "Dicle Üniversitesi Kongre Merkezi");
  });

  test("reads the place of an activity without an hour too", () => {
    const event = activityToEvent(
      onDays("5. Uluslararası Mimarlık Sempozyumu", MIMARLIK_HTML, "2027-10-13T21:00:00.000Z", "2027-10-14T21:00:00.000Z"),
    );
    assert.equal(event?.venue_name, "Dicle Üniversitesi Kongre Merkezi");
    assert.equal(event?.end_at, "2027-10-15T20:59:00.000Z");
  });

  test("still goes by the stated hour when there is one, whatever the end date", () => {
    const event = activityToEvent(
      onDays("Söyleşi", "<p>Saat: 10.00</p>", "2026-12-16T21:00:00.000Z", "2026-12-17T21:00:00.000Z"),
    );
    assert.equal(event?.start_at, "2026-12-17T07:00:00.000Z");
    assert.equal(event?.end_at, null);
  });

  test("skips an activity that is unpublished or has no date", () => {
    const unpublished = onDays("Söyleşi", "<p>Saat: 10.00</p>", "2026-12-16T21:00:00.000Z", null);
    unpublished.localizations[0].isPublished = false;
    assert.equal(activityToEvent(unpublished), null);
    const undated = onDays("Söyleşi", "<p>Saat: 10.00</p>", "2026-12-16T21:00:00.000Z", null);
    undated.localizations[0].startDate = null;
    assert.equal(activityToEvent(undated), null);
  });

  test("files talks as Seminer and strips quotes from the title", () => {
    const event = activityToEvent(
      activity("“Akıllı Ulaşım Sistemleri (AUS)”", "<p>Saat: 14.00</p><p>Yer: Mühendislik Fakültesi</p>"),
    );
    assert.equal(event?.title, "Akıllı Ulaşım Sistemleri (AUS)");
    assert.equal(event?.category_name, "Seminer");
  });

  test("reads contentData delivered as a JSON string", () => {
    const base = activity("Söyleşi", "");
    base.localizations[0].contentData = JSON.stringify({ data: "<p>Saat: 10.00</p>" });
    assert.equal(activityToEvent(base)?.start_at, "2026-12-17T07:00:00.000Z");
  });
});

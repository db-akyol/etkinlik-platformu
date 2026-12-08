/**
 * Tests for the Dicle Üniversitesi parser. Body texts are copied from real
 * API responses (https://dicle.edu.tr/api/activity, 2026-12-08).
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { activityToEvent, parseHours, parseVenue, type DicleActivity } from "./dicle-universitesi";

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

  test("skips an activity with no stated hour, such as a multi-day symposium", () => {
    const html = "<p>40. Ulusal Dilbilim Kurultayı</p><p>29-30 Nisan 2027</p><p>Dicle Üniversitesi / Diyarbakır</p>";
    assert.equal(activityToEvent(activity("40. Ulusal Dilbilim Kurultayı", html)), null);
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

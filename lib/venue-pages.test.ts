/**
 * Tests for venue page slugs: different spellings of one venue must land on
 * one page, and Turkish letters must fold to plain ASCII.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  eventPageVenueName,
  groupVenues,
  movedVenueSlug,
  venueDisplayName,
  venueOtherName,
  venueSlug,
} from "./venue-pages";

describe("venueSlug", () => {
  test("folds Turkish letters", () => {
    assert.equal(venueSlug("Sezai Karakoç Kültür ve Kongre Merkezi"), "sezai-karakoc-kultur-ve-kongre-merkezi");
  });

  test("gives different spellings of a venue the same slug", () => {
    assert.equal(venueSlug("Diyarbakır Mordem Sanat Merkezi"), venueSlug("Mordem Sanat Merkezi"));
    assert.equal(venueSlug("Cahit Sıtkı"), venueSlug("DT Cahit Sıtkı Tarancı Kültür Merkezi"));
    assert.equal(
      venueDisplayName("Cahit Sıtkı Tarancı Kültür Merkezi Koro Salonu"),
      "Cahit Sıtkı Tarancı Kültür Merkezi",
    );
    assert.equal(venueSlug("Diyarbakır Sezai Karakoç KKM"), venueSlug("Sezai Karakoç Kültür ve Kongre Merkezi"));
  });

  test("spells out DT and keeps the city when it is the name", () => {
    assert.equal(venueDisplayName("Diyarbakır DT"), "Diyarbakır Devlet Tiyatrosu");
    assert.equal(venueSlug("Diyarbakır DT"), "diyarbakir-devlet-tiyatrosu");
    assert.equal(venueDisplayName("Diyarbakır Stadyumu"), "Diyarbakır Stadyumu");
  });
});

describe("known venues", () => {
  test("every spelling of the main hall is one page", () => {
    const slug = "sezai-karakoc-kultur-ve-kongre-merkezi";
    assert.equal(venueSlug("ÇANDAMED/SEZAİ KARAKOÇ KÜLTÜR VE KONGRE MERKEZİ"), slug);
    assert.equal(venueSlug("Sezai Karakoç Kongre ve Kültür Merkezi"), slug);
    assert.equal(venueSlug("Diyarbakır Sezai Karakoç KKM"), slug);
    assert.equal(venueDisplayName("ÇANDAMED/SEZAİ KARAKOÇ KÜLTÜR VE KONGRE MERKEZİ"), "Sezai Karakoç Kültür ve Kongre Merkezi");
  });

  test("Holly Stone's two spellings are one page", () => {
    assert.equal(venueSlug("Holly Stone Diyarbakır"), venueSlug("Holly Stone Performance Hall Diyarbakır"));
  });
});

// The ticket seller's event pages name the hall (see sessionVenue in
// scripts/scrapers/biletinial.ts), and the state theatre has three.
describe("the state theatre's stages", () => {
  test("its main stage stays on the theatre's own page", () => {
    // Inside the Cahit Sıtkı Tarancı centre, and what the city calls "Devlet Tiyatrosu".
    assert.equal(venueDisplayName("Cahit Sıtkı Tarancı K M Orhan Asena Sahnesi"), "Diyarbakır Devlet Tiyatrosu");
    assert.equal(venueSlug("Cahit Sıtkı Tarancı K M Orhan Asena Sahnesi"), venueSlug("Diyarbakır DT"));
  });

  test("spelled out by another seller, it is still the one theatre", () => {
    // Seen live 2026-12-30: /mekan/devlet-tiyatrosu held two performances of a
    // play whose other dates were on /mekan/diyarbakir-devlet-tiyatrosu.
    assert.equal(venueDisplayName("Diyarbakır Devlet Tiyatrosu"), "Diyarbakır Devlet Tiyatrosu");
    assert.equal(venueSlug("Diyarbakır Devlet Tiyatrosu"), venueSlug("Diyarbakır DT"));
  });

  test("the other halls of that centre stay on the centre's page", () => {
    assert.equal(venueDisplayName("Cahit Sıtkı Tarancı KSM KoroSalonu"), "Cahit Sıtkı Tarancı Kültür Merkezi");
    assert.equal(
      venueDisplayName("Diyarbakır DT Cahit Sıtkı Tarancı  Kültür Merkezi"),
      "Cahit Sıtkı Tarancı Kültür Merkezi",
    );
  });

  test("its stage in Kayapınar is a place of its own, foyer included", () => {
    assert.equal(venueDisplayName("Kayapınar Sahnesi"), "Devlet Tiyatrosu Kayapınar Sahnesi");
    assert.equal(venueSlug("Kayapınar Sahnesi Fuaye"), venueSlug("Kayapınar Sahnesi"));
    assert.notEqual(venueSlug("Kayapınar Sahnesi"), venueSlug("Diyarbakır DT"));
  });

  test("its chamber stage is named as the theatre's", () => {
    // Arrives as "Oda Tiyatrosu DT Genç Sahne": spelled out word for word that
    // read "Oda Tiyatrosu Devlet Tiyatrosu Genç Sahne".
    assert.equal(venueDisplayName("Oda Tiyatrosu DT Genç Sahne"), "Devlet Tiyatrosu Oda Tiyatrosu");
  });
});

// Only the city theatre's own productions play on this stage (50 and 75 TL,
// the same plays the municipality lists as its theatre's); the touring shows
// are in the main hall around it.
describe("the city theatre's stage", () => {
  test("stays on the city theatre's page, though it is inside the main hall", () => {
    const stage = "Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi";
    assert.equal(venueDisplayName(stage), "Büyükşehir Belediyesi Şehir Tiyatrosu");
    assert.equal(venueSlug(stage), venueSlug("Diyarbakır Büyükşehir Belediyesi Şehir Tiyatrosu"));
  });
});

describe("spellings the event pages bring", () => {
  test("a hall of the main hall is the main hall", () => {
    const hall = "Sezai Karakoç Kültür ve Kongre Merkezi";
    assert.equal(venueDisplayName("Diyarbakır Sezai Karakoç Kültür Merkezi-Küçük Salon"), hall);
    assert.equal(venueDisplayName("Diyarbakır Sezai Karakoç Kültür ve KM"), hall);
    assert.equal(venueDisplayName("Diyarbakır Sezai Karakoç KM Küçük Salon"), hall);
  });

  test("a misspelt Mordem is Mordem", () => {
    assert.equal(venueDisplayName("Moderm Sanat Merkezi"), "Mordem Sanat Merkezi");
    assert.equal(venueSlug("Moderm Sanat Merkezi"), venueSlug("Kayapınar Mordem Sanat Merkezi"));
  });
});

// The municipality has its own name for the main hall: its event pages say
// "Çand Amed Kültür ve Kongre Merkezi" where the ticket sellers say "Sezai
// Karakoç". One building, and since 2026-12-30 one page, under the name the
// sellers use (the project owner's choice).
describe("the main hall under the municipality's name", () => {
  const hall = "Sezai Karakoç Kültür ve Kongre Merkezi";

  test("is on the main hall's page, under the sellers' name", () => {
    assert.equal(venueDisplayName("Çand Amed Kültür ve Kongre Merkezi"), hall);
    assert.equal(venueDisplayName("ÇAND AMED KÜLTÜR VE KONGRE MERKEZİ"), hall);
    assert.equal(venueSlug("Çand Amed Kültür ve Kongre Merkezi"), venueSlug(hall));
  });

  test("written as one word, it is the same hall", () => {
    assert.equal(venueDisplayName("Çandamed Kongre Merkezi"), hall);
  });

  test("the city theatre's stage inside it stays the theatre's", () => {
    assert.equal(
      venueDisplayName("Çand Amed Kültür ve Kongre Merkezi - Mehmet Emin Yalçınkaya Sahnesi"),
      "Büyükşehir Belediyesi Şehir Tiyatrosu",
    );
  });

  test("its rows join the sellers' rows in one group", () => {
    const groups = groupVenues([
      { id: "a", name: "Diyarbakır Sezai Karakoç Kültür ve Kongre Merkezi" },
      { id: "b", name: "Çand Amed Kültür ve Kongre Merkezi" },
    ]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].name, hall);
    assert.deepEqual(groups[0].venues.map((v) => v.id), ["a", "b"]);
  });
});

// An event's own page names its venue the way the source wrote it. That says
// more than the venue page's name does: which hall of the main hall, which
// stage of the theatre, and for the city theatre's stage, which building it
// is in. A spelling that is only another name for the venue, or a
// misspelling of it, says nothing more, and is shown as the venue's name.
describe("eventPageVenueName", () => {
  const hall = "Sezai Karakoç Kültür ve Kongre Merkezi";

  test("keeps the source's wording where it names a hall or a stage", () => {
    const names = [
      "Diyarbakır Sezai Karakoç Kültür Merkezi-Küçük Salon",
      "Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi",
      "Çand Amed Kültür ve Kongre Merkezi - Mehmet Emin Yalçınkaya Sahnesi",
      "Cahit Sıtkı Tarancı K M Orhan Asena Sahnesi",
      "Cahit Sıtkı Tarancı Kültür Merkezi Koro Salonu",
      "Kayapınar Sahnesi Fuaye",
      "Oda Tiyatrosu DT Genç Sahne",
    ];
    for (const name of names) assert.equal(eventPageVenueName(name), name, name);
  });

  test("keeps the source's wording for a venue it has nothing on", () => {
    assert.equal(eventPageVenueName("Babel Terrace"), "Babel Terrace");
    assert.equal(eventPageVenueName("Diyarbakır Stadyumu"), "Diyarbakır Stadyumu");
  });

  test("names the main hall where the source wrote the municipality's name for it", () => {
    assert.equal(eventPageVenueName("Çand Amed Kültür ve Kongre Merkezi"), hall);
    assert.equal(eventPageVenueName("Çandamed Kongre Merkezi"), hall);
  });

  test("names the main hall where the source wrote both names", () => {
    assert.equal(eventPageVenueName("ÇANDAMED/SEZAİ KARAKOÇ KÜLTÜR VE KONGRE MERKEZİ"), hall);
    assert.equal(eventPageVenueName("Çand Amed / Sezai Karakoç Kültür ve Kongre Merkezi"), hall);
  });

  test("names a misspelt venue rightly", () => {
    assert.equal(eventPageVenueName("Moderm Sanat Merkezi"), "Mordem Sanat Merkezi");
  });
});

// The main hall goes by two names: the ticket sellers', which its page
// carries, and the municipality's. The page says so in a line (the project
// owner's choice, 2026-12-30), so that someone who knows the building by the
// other name can tell it is the same one, and a search for that name can
// find the page.
describe("venueOtherName", () => {
  const other = "Çand Amed Kültür ve Kongre Merkezi";

  test("gives the main hall the municipality's name for it", () => {
    assert.equal(venueOtherName("Sezai Karakoç Kültür ve Kongre Merkezi")?.name, other);
  });

  test("gives it for any spelling of the hall", () => {
    assert.equal(venueOtherName("Diyarbakır Sezai Karakoç KKM")?.name, other);
    assert.equal(venueOtherName("ÇANDAMED/SEZAİ KARAKOÇ KÜLTÜR VE KONGRE MERKEZİ")?.name, other);
  });

  test("comes with a sentence for the page, which says the name", () => {
    assert.ok(venueOtherName("Sezai Karakoç Kültür ve Kongre Merkezi")?.note.includes(other));
  });

  test("gives nothing for a venue with one name", () => {
    assert.equal(venueOtherName("Babel Terrace"), null);
    assert.equal(venueOtherName("Holly Stone Performance Hall Diyarbakır"), null);
  });

  test("does not take a misspelling for a name", () => {
    assert.equal(venueOtherName("Moderm Sanat Merkezi"), null);
    assert.equal(venueOtherName("Mordem Sanat Merkezi"), null);
  });

  test("gives nothing for the city theatre's stage inside the hall", () => {
    assert.equal(venueOtherName("Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi"), null);
  });
});

// A page's address is made from its venue's name, so when a spelling is
// folded into another page its old address leads nowhere. It was in the
// sitemap until then; it should lead to where the venue is now.
describe("movedVenueSlug", () => {
  test("sends the municipality's name for the main hall to the hall's page", () => {
    assert.equal(movedVenueSlug("cand-amed-kultur-ve-kongre-merkezi"), "sezai-karakoc-kultur-ve-kongre-merkezi");
  });

  test("sends any other spelling's address to the page the venue is on", () => {
    assert.equal(movedVenueSlug("sezai-karakoc-kkm"), "sezai-karakoc-kultur-ve-kongre-merkezi");
    assert.equal(movedVenueSlug("diyarbakir-mordem-sanat-merkezi"), "mordem-sanat-merkezi");
    assert.equal(
      movedVenueSlug("sezai-karakoc-kultur-merkezi-mehmet-emin-yalcinkaya-sahnesi"),
      "buyuksehir-belediyesi-sehir-tiyatrosu",
    );
  });

  test("leaves a venue's own page where it is", () => {
    const names = [
      "Sezai Karakoç Kültür ve Kongre Merkezi",
      "Çand Amed Kültür ve Kongre Merkezi",
      "Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi",
      "Holly Stone Performance Hall Diyarbakır",
      "Moderm Sanat Merkezi",
      "Diyarbakır DT Orhan Asena Sahnesi",
      "Devlet Tiyatrosu Kayapınar Sahnesi",
      "Diyarbakır Devlet Tiyatrosu Oda Tiyatrosu DT",
      "Diyarbakır Devlet Tiyatrosu",
      "Diyarbakır DT",
      "Cahit Sıtkı Tarancı Kültür Merkezi Koro Salonu",
      "Dicle Üniversitesi Kongre Merkezi",
      "Babel Terrace",
      "Diyarbakır Stadyumu",
    ];
    for (const name of names) assert.equal(movedVenueSlug(venueSlug(name)), null, name);
  });

  test("leaves an address it knows nothing about", () => {
    assert.equal(movedVenueSlug("babel-terrace"), null);
    assert.equal(movedVenueSlug("boyle-bir-mekan-yok"), null);
    assert.equal(movedVenueSlug(""), null);
  });
});

describe("groupVenues", () => {
  test("merges rows with one slug under the fullest name", () => {
    const groups = groupVenues([
      { id: "a", name: "Mordem Sanat Merkezi" },
      { id: "b", name: "Diyarbakır Mordem Sanat Merkezi" },
      { id: "c", name: "Babel Terrace" },
    ]);
    assert.equal(groups.length, 2);
    assert.deepEqual(groups[0].venues.map((v) => v.id), ["a", "b"]);
    assert.equal(groups[0].name, "Mordem Sanat Merkezi");
  });
});

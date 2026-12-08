/**
 * Tests for venue page slugs: different spellings of one venue must land on
 * one page, and Turkish letters must fold to plain ASCII.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { groupVenues, venueDisplayName, venueSlug } from "./venue-pages";

describe("venueSlug", () => {
  test("folds Turkish letters", () => {
    assert.equal(venueSlug("Sezai Karakoç Kültür ve Kongre Merkezi"), "sezai-karakoc-kultur-ve-kongre-merkezi");
  });

  test("gives different spellings of a venue the same slug", () => {
    assert.equal(venueSlug("Diyarbakır Mordem Sanat Merkezi"), venueSlug("Mordem Sanat Merkezi"));
    assert.equal(venueSlug("Diyarbakır Sezai Karakoç KKM"), venueSlug("Sezai Karakoç Kültür ve Kongre Merkezi"));
  });

  test("spells out DT and keeps the city when it is the name", () => {
    assert.equal(venueDisplayName("Diyarbakır DT"), "Diyarbakır Devlet Tiyatrosu");
    assert.equal(venueSlug("Diyarbakır DT"), "diyarbakir-devlet-tiyatrosu");
    assert.equal(venueDisplayName("Diyarbakır Stadyumu"), "Diyarbakır Stadyumu");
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

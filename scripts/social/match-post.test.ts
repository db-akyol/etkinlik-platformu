/**
 * Unit tests for the match-day post. Run with `npm test`.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { buildMatchCaption, buildMatchPost, type MatchRow } from "./match-post";

const MATCH: MatchRow = {
  home_team: "Amedspor",
  away_team: "Bodrum FK",
  is_home: true,
  // 19:00 Istanbul, a Sunday.
  start_at: "2026-12-27T16:00:00.000Z",
  stadium: "Diyarbakır Stadyumu",
  city: "Diyarbakır",
  competition: "1. Lig",
};

describe("buildMatchPost", () => {
  test("is a match day on the day and the next match before it", () => {
    assert.equal(buildMatchPost(MATCH, "2026-12-27").headline, "Maç günü");
    assert.equal(buildMatchPost(MATCH, "2026-12-25").headline, "Sıradaki maç");
  });

  test("reads the day and hour in Istanbul", () => {
    // 23:30 UTC on the 26th is already the 27th in Diyarbakır.
    const post = buildMatchPost({ ...MATCH, start_at: "2026-12-26T23:30:00.000Z" }, "2026-12-27");
    assert.equal(post.date, "27 Aralık Pazar");
    assert.equal(post.time, "02:30");
    assert.equal(post.headline, "Maç günü");
  });

  test("names the city of an away ground only", () => {
    assert.equal(buildMatchPost(MATCH, "2026-12-27").place, "Diyarbakır Stadyumu");
    const away = { ...MATCH, home_team: "Bodrum FK", away_team: "Amedspor", is_home: false, stadium: "Bodrum İlçe Stadı", city: "Muğla" };
    assert.equal(buildMatchPost(away, "2026-12-27").place, "Bodrum İlçe Stadı, Muğla");
    assert.equal(buildMatchPost({ ...away, stadium: null, city: null }, "2026-12-27").place, null);
  });
});

test("the caption gives the facts, the site and the club's account", () => {
  const caption = buildMatchCaption(buildMatchPost(MATCH, "2026-12-27"));
  assert.match(caption, /^Maç günü: Amedspor – Bodrum FK\n\n27 Aralık Pazar, 19:00\nDiyarbakır Stadyumu\n1\. Lig\n/);
  assert.match(caption, /@amedskofficial/);
  assert.ok(!buildMatchCaption(buildMatchPost({ ...MATCH, competition: null }, "2026-12-27")).includes("null"));
});

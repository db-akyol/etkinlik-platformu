// See lib/istanbul-time.test.ts for why the runtime timezone is pinned.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  buildCaption,
  buildWeekendPost,
  paginate,
  parseOccasion,
  posterUrls,
  venueAccounts,
  withPosters,
  POST_TEXTS,
  ROWS_PER_SLIDE,
  type PostEvent,
  type WeekendPost,
} from "./weekend-post";

const event = (title: string, start_at: string, extra: Partial<PostEvent> = {}): PostEvent => ({
  image_url: null,
  source_url: null,
  title,
  start_at,
  price: null,
  venue_id: "v1",
  venue: { name: "Sezai Karakoç KKM" },
  ...extra,
});

describe("buildWeekendPost", () => {
  test("lists each day's shows in start order, in display spelling", () => {
    const post = buildWeekendPost(
      [
        event("Soner Sarıkabadayı", "2026-12-13T18:00:00.000Z", { price: "1.500 TL" }),
        event("KEŞİF", "2026-12-12T12:00:00.000Z", { price: "Ücretsiz" }),
        event("Babetna Konseri", "2026-12-12T18:00:00.000Z", { venue_id: "v2", venue: { name: "Zaz Bistro Diyarbakır" } }),
      ],
      "2026-12-12",
      "2026-12-13",
    );
    assert.equal(post.range, "12 – 13 Aralık");
    assert.equal(post.total, 3);
    assert.deepEqual(
      post.days.map((day) => [day.label, day.items.map((item) => `${item.time} ${item.title}`)]),
      [
        ["12 Aralık Cumartesi", ["15:00 Keşif", "21:00 Babetna Konseri"]],
        ["13 Aralık Pazar", ["21:00 Soner Sarıkabadayı"]],
      ],
    );
    assert.equal(post.days[0].items[0].venue, "Sezai Karakoç Kültür ve Kongre Merkezi");
    assert.equal(post.days[0].items[0].free, true);
    assert.equal(post.days[1].items[0].price, "1.500 TL");
  });

  // The line used to give the first hour only: the New Year post of
  // 2026-12-30 was about to say "15:00 Nalınlar" for a day with a 20:00
  // performance as well.
  test("shows a play with two sessions on a day once, with both hours", () => {
    const post = buildWeekendPost(
      [event("Pinokyo", "2026-12-13T13:00:00.000Z"), event("Pinokyo", "2026-12-13T10:00:00.000Z")],
      "2026-12-12",
      "2026-12-13",
    );
    assert.deepEqual(post.days.map((day) => day.items.map((item) => item.time)), [["13:00 · 16:00"]]);
    assert.equal(post.total, 1);
  });

  test("keeps the hours of another day off the line", () => {
    const post = buildWeekendPost(
      [event("Pinokyo", "2026-12-12T10:00:00.000Z"), event("Pinokyo", "2026-12-13T13:00:00.000Z")],
      "2026-12-12",
      "2026-12-13",
    );
    assert.deepEqual(post.days.map((day) => day.items.map((item) => item.time)), [["13:00"], ["16:00"]]);
  });
});

describe("match rows", () => {
  const tff = "https://www.tff.org/Default.aspx?pageID=29&macId=317922";
  const itemOf = (extra: Partial<PostEvent>) =>
    buildWeekendPost([event("Amedspor – Göztepe", "2026-12-18T17:00:00.000Z", extra)], "2026-12-18", "2026-12-20")
      .days[0].items[0];

  test("marks an Amedspor match, which is drawn with the crest", () => {
    assert.equal(itemOf({ source_url: tff }).match, true);
  });

  test("mentions the club under the post", () => {
    const post = buildWeekendPost(
      [event("Amedspor – Göztepe", "2026-12-18T17:00:00.000Z", { source_url: tff })],
      "2026-12-18",
      "2026-12-20",
    );
    assert.deepEqual(venueAccounts(post), ["amedskofficial"]);
  });

  test("leaves other events and matches with a poster alone", () => {
    assert.equal(itemOf({ source_url: "https://www.bubilet.com.tr/x" }).match, false);
    assert.equal(itemOf({ source_url: tff, image_url: "https://example.com/a.jpg" }).match, false);
  });
});

describe("posters that do not arrive", () => {
  const dicle = "https://dicle.edu.tr/minio/afis.jpg";
  const bubilet = "https://cdn.bubilet.com.tr/files/oyun.jpg";
  const tff = "https://www.tff.org/Default.aspx?pageID=29&macId=317922";
  const build = () =>
    buildWeekendPost(
      [
        event("Nanomalzemeler Semineri", "2026-12-25T08:00:00.000Z", { image_url: dicle }),
        event("Palyaço Bar", "2026-12-25T17:00:00.000Z", { image_url: bubilet }),
        event("Söyleşi", "2026-12-26T11:00:00.000Z"),
        event("Amedspor – Göztepe", "2026-12-26T14:00:00.000Z", { source_url: tff }),
        // The same play on a second evening, with the same poster.
        event("Palyaço Bar", "2026-12-27T17:00:00.000Z", { image_url: bubilet }),
      ],
      "2026-12-25",
      "2026-12-27",
    );
  const images = (post: WeekendPost) => post.days.flatMap((day) => day.items.map((item) => item.image));

  test("lists each poster once, in the order the events are shown", () => {
    assert.deepEqual(posterUrls(build()), [dicle, bubilet]);
    assert.deepEqual(posterUrls(postOf([3, 2])), []);
  });

  const picture = "data:image/jpeg;base64,AAAA";

  test("shows the picture fetched for a poster, and an event whose poster did not come as one without", () => {
    const post = build();
    const shown = withPosters(post, new Map([[bubilet, picture]]));
    // The play's two evenings get the very same picture: the reel shows a repeated one once.
    assert.deepEqual(images(shown), [null, picture, null, null, picture]);
    // Nothing else about the post changes: the same events, in the same words.
    assert.equal(shown.total, post.total);
    assert.equal(buildCaption(shown), buildCaption(post));
    assert.deepEqual(
      shown.days.map((day) => day.items.map((item) => ({ ...item, image: null }))),
      post.days.map((day) => day.items.map((item) => ({ ...item, image: null }))),
    );
  });

  test("keeps the crest for a match and does not give one to anything else", () => {
    const shown = withPosters(build(), new Map());
    assert.deepEqual(
      shown.days.flatMap((day) => day.items.map((item) => item.match)),
      [false, false, false, true, false],
    );
  });

  test("leaves the post it was given untouched", () => {
    const post = build();
    withPosters(post, new Map());
    assert.deepEqual(images(post), [dicle, bubilet, null, null, bubilet]);
  });
});

const postOf = (counts: number[]): WeekendPost => {
  const days = counts.map((count, d) => ({
    key: `2026-12-1${d}`,
    label: `Gün ${d + 1}`,
    items: Array.from({ length: count }, (_, i) => ({
      image: null,
      match: false,
      time: "20:00",
      title: `Etkinlik ${d + 1}.${i + 1}`,
      venue: "Mekân",
      price: null,
      free: false,
    })),
  }));
  return {
    kind: "weekend",
    texts: POST_TEXTS.weekend,
    range: "12 – 13 Aralık",
    days,
    total: counts.reduce((a, b) => a + b, 0),
  };
};

describe("paginate", () => {
  test("repeats a day's heading when it runs over a slide", () => {
    const { lists, left } = paginate(postOf([6]));
    assert.equal(left, 0);
    assert.deepEqual(
      lists.map((rows) => rows.map((row) => (row.kind === "day" ? `# ${row.label}${row.continued ? " +" : ""}` : row.item.title))),
      [
        ["# Gün 1", "Etkinlik 1.1", "Etkinlik 1.2", "Etkinlik 1.3", "Etkinlik 1.4"],
        ["# Gün 1 +", "Etkinlik 1.5", "Etkinlik 1.6"],
      ],
    );
  });

  test("never ends a slide on a heading", () => {
    // Four rows used by day one: day two's heading alone would fit, its first event would not.
    const { lists } = paginate(postOf([3, 2]));
    for (const rows of lists) {
      assert.ok(rows.length <= ROWS_PER_SLIDE);
      assert.equal(rows[rows.length - 1].kind, "item");
    }
    assert.equal(lists.length, 2);
  });

  test("stops at the slide limit and counts what is left", () => {
    const { lists, left } = paginate(postOf([20]), 2);
    assert.equal(lists.length, 2);
    assert.equal(left, 20 - 8);
  });
});

describe("buildCaption", () => {
  test("names the weekend, lists the events and points to the site", () => {
    const caption = buildCaption(postOf([2, 1]));
    assert.match(caption, /^Bu hafta sonu Diyarbakır'da ne var\? \(12 – 13 Aralık\)/);
    assert.match(caption, /• 20:00 Etkinlik 1\.2 — Mekân/);
    assert.match(caption, /diyarbakiretkinlik\.vercel\.app/);
    assert.match(caption, /#diyarbakır/);
  });

  test("mentions each venue's account once, and only venues it knows", () => {
    const post = buildWeekendPost(
      [
        event("Keşif", "2026-12-12T12:00:00.000Z"),
        event("Yağmur", "2026-12-12T16:00:00.000Z"),
        event("Pinokyo", "2026-12-13T10:00:00.000Z", { venue_id: "v2", venue: { name: "Diyarbakır DT" } }),
        event("Babetna", "2026-12-13T18:00:00.000Z", { venue_id: "v3", venue: { name: "Zaz Bistro Diyarbakır" } }),
      ],
      "2026-12-12",
      "2026-12-13",
    );
    assert.match(buildCaption(post), /\nEtiketler: @diyarbakirbld @diyarbakirdt\n/);
    assert.doesNotMatch(buildCaption(postOf([1])), /Etiketler/);
  });

  // The halls as the ticket seller's event pages name them. The state
  // theatre's main stage is inside the Cahit Sıtkı Tarancı centre, whose
  // other hall takes touring plays that are not the theatre's.
  test("mentions a theatre for its own stages, not for the hall next door", () => {
    const at = (title: string, hour: string, venue: string) =>
      event(title, `2026-12-12T${hour}:00:00.000Z`, { venue_id: venue, venue: { name: venue } });
    const mentions = (venue: string) =>
      venueAccounts(buildWeekendPost([at("Oyun", "12", venue)], "2026-12-12", "2026-12-13"));

    assert.deepEqual(mentions("Cahit Sıtkı Tarancı K M Orhan Asena Sahnesi"), ["diyarbakirdt"]);
    assert.deepEqual(mentions("Kayapınar Sahnesi Fuaye"), ["diyarbakirdt"]);
    assert.deepEqual(mentions("Oda Tiyatrosu DT Genç Sahne"), ["diyarbakirdt"]);
    assert.deepEqual(mentions("Cahit Sıtkı Tarancı Kültür Merkezi Koro Salonu"), []);
    assert.deepEqual(mentions("Sezai Karakoç Kültür Merkezi - Mehmet Emin Yalçınkaya Sahnesi"), ["dbstsehirtiyatrosu"]);
    assert.deepEqual(mentions("Sezai Karakoç Kongre ve Kültür Merkezi"), ["diyarbakirbld"]);
  });

  test("stays under Instagram's limit and says how many are left out", () => {
    const caption = buildCaption(postOf([80, 80]));
    assert.ok(caption.length <= 2200, `caption is ${caption.length} characters`);
    assert.match(caption, /… ve \d+ etkinlik daha\./);
  });
});

describe("the free-events post", () => {
  const events = [
    event("Söyleşi", "2026-12-12T11:00:00.000Z", { price: "Ücretsiz" }),
    event("Konser", "2026-12-12T17:00:00.000Z", { price: "600 TL" }),
    event("Sergi", "2026-12-13T11:00:00.000Z"),
  ];

  test("keeps only events whose price says free; an unknown price is not free", () => {
    const post = buildWeekendPost(events, "2026-12-12", "2026-12-18", "free");
    assert.equal(post.kind, "free");
    assert.deepEqual(
      post.days.flatMap((day) => day.items.map((item) => item.title)),
      ["Söyleşi"],
    );
    assert.equal(buildWeekendPost(events, "2026-12-12", "2026-12-18").total, 3);
  });

  test("asks its own question in the caption, with its own hashtags", () => {
    const caption = buildCaption(buildWeekendPost(events, "2026-12-12", "2026-12-18", "free"));
    assert.match(caption, /^Bu hafta Diyarbakır'da ücretsiz ne var\? \(/);
    assert.match(caption, /#ücretsizetkinlik/);
    assert.ok(!caption.includes("#haftasonu"));
  });
});

describe("a post for an occasion", () => {
  const asked = { from: "2026-12-31", to: "2027-01-03", headline: "Yılbaşı haftasında" };
  const today = "2026-12-25";

  test("covers the days asked for, under the occasion's own question", () => {
    const occasion = parseOccasion({ ...asked, headline: "  Yılbaşı haftasında " }, today);
    assert.equal(occasion.from, "2026-12-31");
    assert.equal(occasion.to, "2027-01-03");
    assert.deepEqual(occasion.texts.title, [
      { text: "Yılbaşı haftasında" },
      { text: "Diyarbakır'da", em: true },
      { text: "ne var?" },
    ]);
    assert.equal(occasion.texts.period, "Yılbaşı haftasında");
    assert.equal(occasion.texts.unit, "etkinlik");
  });

  test("lists every event of those days, across the turn of the year", () => {
    const occasion = parseOccasion(asked, today);
    const post = buildWeekendPost(
      [
        event("Yılbaşı Konseri", "2026-12-31T17:00:00.000Z", { price: "5.000 TL" }),
        event("Pinokyo", "2027-01-03T10:00:00.000Z"),
        // The evening before, and the Monday after: outside what was asked for.
        event("Erken Gelen", "2026-12-30T17:00:00.000Z"),
        event("Geç Kalan", "2027-01-04T17:00:00.000Z"),
      ],
      occasion.from,
      occasion.to,
      "weekend",
      occasion.texts,
    );
    assert.equal(post.range, "31 Aralık – 3 Ocak");
    assert.deepEqual(
      post.days.map((day) => [day.label, day.items.map((item) => item.title)]),
      [
        ["31 Aralık Perşembe", ["Yılbaşı Konseri"]],
        ["3 Ocak Pazar", ["Pinokyo"]],
      ],
    );
  });

  test("asks its question in the caption, with its hashtags in place of the weekend's", () => {
    const occasion = parseOccasion({ ...asked, hashtags: "yılbaşı, #YeniYıl  #yılbaşı" }, today);
    const caption = buildCaption(
      buildWeekendPost([event("Yılbaşı Konseri", "2026-12-31T17:00:00.000Z")], occasion.from, occasion.to, "weekend", occasion.texts),
    );
    assert.match(caption, /^Yılbaşı haftasında Diyarbakır'da ne var\? \(31 Aralık – 3 Ocak\)\n/);
    assert.match(caption, /#diyarbakır #diyarbakıretkinlik .*#yılbaşı #yeniyıl /);
    assert.equal(caption.match(/#yılbaşı(?!\p{L})/gu)?.length, 1);
    assert.ok(!caption.includes("#haftasonu"));
  });

  test("leaves the weekend post's words alone", () => {
    const post = buildWeekendPost([event("Keşif", "2026-12-12T12:00:00.000Z")], "2026-12-12", "2026-12-13");
    assert.equal(post.texts, POST_TEXTS.weekend);
    assert.equal(buildWeekendPost([], "2026-12-12", "2026-12-18", "free").texts, POST_TEXTS.free);
  });

  test("starts from today once the occasion has begun", () => {
    assert.equal(parseOccasion(asked, "2027-01-02").from, "2027-01-02");
    assert.equal(parseOccasion(asked, "2027-01-03").from, "2027-01-03");
  });

  test("refuses days that are over, backwards, impossible or too many", () => {
    assert.throws(() => parseOccasion(asked, "2027-01-04"), /is over/);
    assert.throws(() => parseOccasion({ ...asked, from: "2027-01-05" }, today), /before/);
    assert.throws(() => parseOccasion({ ...asked, from: "2026-12-32" }, today), /YYYY-MM-DD/);
    assert.throws(() => parseOccasion({ ...asked, to: "3 Ocak" }, today), /YYYY-MM-DD/);
    assert.throws(() => parseOccasion({ ...asked, to: undefined }, today), /YYYY-MM-DD/);
    assert.throws(() => parseOccasion({ ...asked, to: "2027-01-14" }, today), /14 days/);
    // Exactly fourteen days is still allowed.
    assert.equal(parseOccasion({ ...asked, to: "2027-01-13" }, today).to, "2027-01-13");
  });

  test("refuses a missing or overlong headline, and a hashtag that is not one word", () => {
    assert.throws(() => parseOccasion({ ...asked, headline: "   " }, today), /headline/);
    assert.throws(() => parseOccasion({ ...asked, headline: undefined }, today), /headline/);
    assert.throws(() => parseOccasion({ ...asked, headline: "Yılbaşı ve yeni yılın ilk hafta sonunda" }, today), /headline/);
    assert.throws(() => parseOccasion({ ...asked, hashtags: "#yıl-başı" }, today), /hashtag/);
    assert.throws(() => parseOccasion({ ...asked, hashtags: "#a #b #c #d #e #f" }, today), /hashtag/);
  });

  test("needs no hashtags of its own", () => {
    const { hashtags } = parseOccasion(asked, today).texts;
    assert.equal(hashtags, "#diyarbakır #diyarbakıretkinlik #amed #diyarbakırkonser #diyarbakırtiyatro #etkinlik #konser #tiyatro");
  });
});

describe("an event without an hour", () => {
  // The university's symposium: listed by its days alone and stored from
  // 00:00 of the first to 23:59 of the last (lib/day-events.ts).
  const symposium = event("40. Ulusal Dilbilim Kurultayı", "2026-12-11T21:00:00.000Z", {
    end_at: "2026-12-13T20:59:00.000Z",
    venue_id: "v9",
    venue: { name: "Dicle Üniversitesi" },
  });
  const concert = event("Babetna Konseri", "2026-12-12T18:00:00.000Z");

  test("is listed on each of its days, with no hour", () => {
    const post = buildWeekendPost([symposium, concert], "2026-12-12", "2026-12-13");
    assert.deepEqual(
      post.days.map((day) => [day.label, day.items.map((item) => [item.time, item.title])]),
      [
        ["12 Aralık Cumartesi", [["", "40. Ulusal Dilbilim Kurultayı"], ["21:00", "Babetna Konseri"]]],
        ["13 Aralık Pazar", [["", "40. Ulusal Dilbilim Kurultayı"]]],
      ],
    );
  });

  test("the caption gives its line without a midnight hour", () => {
    const caption = buildCaption(buildWeekendPost([symposium, concert], "2026-12-12", "2026-12-13"));
    assert.ok(caption.includes("• 40. Ulusal Dilbilim Kurultayı — Dicle Üniversitesi"), caption);
    assert.equal(caption.includes("00:00"), false);
    assert.ok(caption.includes("• 21:00 Babetna Konseri"), caption);
  });
});

// See lib/istanbul-time.test.ts for why the runtime timezone is pinned.
process.env.TZ = "America/New_York";

import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  buildCaption,
  buildWeekendPost,
  paginate,
  posterUrls,
  venueAccounts,
  withPosters,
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

  test("shows a play with two sessions on a day once, at its first hour", () => {
    const post = buildWeekendPost(
      [event("Pinokyo", "2026-12-13T13:00:00.000Z"), event("Pinokyo", "2026-12-13T10:00:00.000Z")],
      "2026-12-12",
      "2026-12-13",
    );
    assert.deepEqual(post.days.map((day) => day.items.map((item) => item.time)), [["13:00"]]);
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
  return { kind: "weekend", range: "12 – 13 Aralık", days, total: counts.reduce((a, b) => a + b, 0) };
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
        event("Pinokyo", "2026-12-13T10:00:00.000Z", { venue_id: "v2", venue: { name: "DT Cahit Sıtkı Tarancı Kültür Merkezi" } }),
        event("Babetna", "2026-12-13T18:00:00.000Z", { venue_id: "v3", venue: { name: "Zaz Bistro Diyarbakır" } }),
      ],
      "2026-12-12",
      "2026-12-13",
    );
    assert.match(buildCaption(post), /\nEtiketler: @diyarbakirbld @diyarbakirdt\n/);
    assert.doesNotMatch(buildCaption(postOf([1])), /Etiketler/);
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

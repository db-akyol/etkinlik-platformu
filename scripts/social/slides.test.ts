import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { postSlides, reelScenes } from "./slides";
import { parseOccasion, POST_TEXTS, type PostTexts, type WeekendPost } from "./weekend-post";

/** A post of one day with `count` events. */
const postOf = (count: number, texts: PostTexts): WeekendPost => ({
  kind: "weekend",
  texts,
  range: "31 Aralık – 3 Ocak",
  days: [
    {
      key: "2026-12-31",
      label: "31 Aralık Perşembe",
      items: Array.from({ length: count }, (_, i) => ({
        image: null,
        match: false,
        time: "20:00",
        title: `Etkinlik ${i + 1}`,
        venue: "Mekân",
        price: null,
        free: false,
      })),
    },
  ],
  total: count,
});

const occasion = parseOccasion({ from: "2026-12-31", to: "2027-01-03", headline: "Yılbaşı haftasında" }, "2026-12-25").texts;

describe("the words on the slides", () => {
  test("the cover asks the post's own question, with its coloured line", () => {
    const [cover] = postSlides(postOf(2, occasion));
    assert.ok(cover.includes("Yılbaşı haftasında <em>Diyarbakır'da</em> ne&nbsp;var?"), cover.slice(-600));
    assert.ok(cover.includes("31 Aralık – 3 Ocak"));
    assert.ok(cover.includes("2 etkinlik"));
    assert.ok(!cover.includes("Bu hafta sonu"));
  });

  test("the question's closing words are not split over two lines", () => {
    // The lines before it wrap where they must: a headline can be wider than the slide.
    const [cover] = postSlides({ ...postOf(2, POST_TEXTS.free), kind: "free" });
    assert.ok(cover.includes("Bu hafta Diyarbakır'da <em>ücretsiz</em> ne&nbsp;var?"), cover.slice(-600));
  });

  test("the reel opens with the same question, a line each", () => {
    const [cover] = reelScenes(postOf(2, occasion));
    assert.ok(cover.html.includes("Yılbaşı haftasında<br><em>Diyarbakır'da</em><br>ne&nbsp;var?"));
  });

  test("the closing slide counts what did not fit in the post's own words", () => {
    // Eight list slides of four events each is all a post holds.
    const slides = postSlides(postOf(35, occasion));
    assert.ok(slides[slides.length - 1].includes("Yılbaşı haftasında 3 etkinlik daha var. "));
    const scenes = reelScenes(postOf(35, occasion));
    assert.ok(scenes[scenes.length - 1].html.includes("Yılbaşı haftasında 3 etkinlik daha var. "));
  });

  test("a headline is drawn as typed, whatever characters it has", () => {
    const typed = parseOccasion(
      { from: "2026-12-31", to: "2027-01-03", headline: "Rock & Blues <günlerinde>" },
      "2026-12-25",
    ).texts;
    const slides = postSlides(postOf(35, typed));
    assert.ok(slides[0].includes("Rock &amp; Blues &lt;günlerinde&gt; <em>Diyarbakır'da</em>"), slides[0].slice(-600));
    assert.ok(
      slides[slides.length - 1].includes("Rock &amp; Blues &lt;günlerinde&gt; 3 etkinlik daha var. "),
      slides[slides.length - 1].slice(-700),
    );
    const scenes = reelScenes(postOf(35, typed));
    assert.ok(scenes[scenes.length - 1].html.includes("Rock &amp; Blues &lt;günlerinde&gt; 3 etkinlik daha var. "));
  });

  test("a weekend post still asks about the weekend", () => {
    const slides = postSlides(postOf(35, POST_TEXTS.weekend));
    assert.ok(slides[0].includes("Bu hafta sonu <em>Diyarbakır'da</em> ne&nbsp;var?"));
    assert.ok(slides[slides.length - 1].includes("Bu hafta sonu 3 etkinlik daha var. "));
  });

  test("a free-events post counts free events", () => {
    const slides = postSlides({ ...postOf(35, POST_TEXTS.free), kind: "free" });
    assert.ok(slides[0].includes("35 ücretsiz etkinlik"));
    assert.ok(slides[slides.length - 1].includes("Bu hafta 3 ücretsiz etkinlik daha var. "));
  });
});

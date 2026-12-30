import assert from "node:assert/strict";
import test, { describe } from "node:test";

import type Anthropic from "@anthropic-ai/sdk";

import {
  buildExtractionPrompt,
  extractEventFromImage,
  parseExtractionResponse,
  EMPTY_EXTRACTED_FIELDS,
} from "./instagram-extract";
import { istanbulTodayDateString } from "./istanbul-time";

describe("parseExtractionResponse", () => {
  test("parses a full valid JSON response", () => {
    const raw = JSON.stringify({
      title: "Dodan Konseri",
      description: "Akustik bir gece.",
      start_at: "2026-09-18T20:00",
      end_at: "2026-09-18T22:00",
      venue_name: "Holly Stone Performance Hall",
      price: "250 TL",
    });

    assert.deepEqual(parseExtractionResponse(raw), {
      title: "Dodan Konseri",
      description: "Akustik bir gece.",
      start_at: "2026-09-18T20:00",
      end_at: "2026-09-18T22:00",
      venue_name: "Holly Stone Performance Hall",
      price: "250 TL",
    });
  });

  test("strips a ```json markdown fence some models add despite instructions", () => {
    const raw = '```json\n{"title": "Dodan Konseri", "description": null, "start_at": null, "end_at": null, "venue_name": null, "price": null}\n```';

    assert.equal(parseExtractionResponse(raw).title, "Dodan Konseri");
  });

  test("returns all-null fields for malformed JSON rather than throwing", () => {
    assert.deepEqual(parseExtractionResponse("this is not json{{{"), EMPTY_EXTRACTED_FIELDS);
  });

  test("returns all-null fields for a JSON array instead of an object", () => {
    assert.deepEqual(parseExtractionResponse("[1, 2, 3]"), EMPTY_EXTRACTED_FIELDS);
  });

  test("returns all-null fields for a bare JSON string", () => {
    assert.deepEqual(parseExtractionResponse('"just a string"'), EMPTY_EXTRACTED_FIELDS);
  });

  test("nulls out a start_at that isn't the exact YYYY-MM-DDTHH:mm shape", () => {
    // The model returning a natural-language date, or one with seconds/an
    // offset, must not be stored as-is — better blank than wrong.
    const raw = JSON.stringify({
      title: "Dodan Konseri",
      description: null,
      start_at: "18 Eylül 2026 saat 20:00",
      end_at: null,
      venue_name: null,
      price: null,
    });

    assert.equal(parseExtractionResponse(raw).start_at, null);
  });

  test("nulls out a field with the wrong JSON type instead of coercing it", () => {
    const raw = JSON.stringify({
      title: "Dodan Konseri",
      description: null,
      start_at: null,
      end_at: null,
      venue_name: null,
      price: 250, // number, not the expected string
    });

    assert.equal(parseExtractionResponse(raw).price, null);
  });

  test("treats missing keys the same as explicit nulls", () => {
    assert.deepEqual(parseExtractionResponse(JSON.stringify({ title: "Dodan Konseri" })), {
      ...EMPTY_EXTRACTED_FIELDS,
      title: "Dodan Konseri",
    });
  });

  test("trims whitespace-only string fields down to null", () => {
    const raw = JSON.stringify({
      title: "Dodan Konseri",
      description: "   ",
      start_at: null,
      end_at: null,
      venue_name: null,
      price: null,
    });

    assert.equal(parseExtractionResponse(raw).description, null);
  });

  test("ignores unrecognized extra keys without failing", () => {
    const raw = JSON.stringify({
      title: "Dodan Konseri",
      description: null,
      start_at: null,
      end_at: null,
      venue_name: null,
      price: null,
      confidence: 0.9,
    });

    assert.equal(parseExtractionResponse(raw).title, "Dodan Konseri");
  });
});

// A poster seldom gives the year ("5 Ocak Salı, 20.00"), and the model has no
// clock: asked without the day, it can only guess which January is meant. The
// prompt used to leave the day out and to name one year, 2026, in its example.
describe("buildExtractionPrompt", () => {
  test("says what day it is asked on", () => {
    const prompt = buildExtractionPrompt("5 Ocak Salı 20.00'de buluşuyoruz", "2026-12-30");

    assert.match(prompt, /2026-12-30/);
    assert.match(prompt, /30 Aralık 2026/);
    assert.match(prompt, /Çarşamba/);
  });

  test("names the year a date without one falls in, before and after today", () => {
    const prompt = buildExtractionPrompt("5 Ocak Salı 20.00'de buluşuyoruz", "2026-12-30");

    assert.match(prompt, /2027/);
  });

  test("names no year that is over", () => {
    const prompt = buildExtractionPrompt("5 Ocak Salı 20.00'de buluşuyoruz", "2027-01-02");

    assert.match(prompt, /2 Ocak 2027/);
    assert.doesNotMatch(prompt, /2026/);
  });
});

describe("extractEventFromImage", () => {
  /** A client that answers every request with `text`, and what it was sent. */
  function stubClient(text: string) {
    const sent: { messages: { content: { type: string; text?: string }[] }[] }[] = [];
    const client = {
      messages: {
        create: async (request: (typeof sent)[number]) => {
          sent.push(request);
          return { content: [{ type: "text", text }] };
        },
      },
    };
    return { client: client as unknown as Anthropic, sent };
  }

  const poster = { captionText: "5 Ocak Salı 20.00", imageBase64: "AAAA", imageMediaType: "image/jpeg" };

  const promptOf = (request: ReturnType<typeof stubClient>["sent"][number]) =>
    request.messages[0].content.find((block) => block.type === "text")?.text ?? "";

  test("sends the day along with the poster", async () => {
    const { client, sent } = stubClient('{"title": "Dodan Konseri", "start_at": "2027-01-05T20:00"}');

    const fields = await extractEventFromImage(client, poster, "2026-12-30");

    assert.match(promptOf(sent[0]), /30 Aralık 2026/);
    assert.equal(fields.start_at, "2027-01-05T20:00");
  });

  test("takes today in Istanbul when no day is given", async () => {
    const { client, sent } = stubClient("{}");

    // Read on both sides of the call, in case midnight falls between them.
    const before = istanbulTodayDateString();
    await extractEventFromImage(client, poster);
    const after = istanbulTodayDateString();

    const prompt = promptOf(sent[0]);
    assert.ok(prompt.includes(before) || prompt.includes(after), `no ${before} in the prompt`);
  });
});

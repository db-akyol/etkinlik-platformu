/**
 * Tests for fetching a post's posters ahead of drawing: a poster that
 * cannot be had costs only itself, and a host that never answers is not
 * waited on for longer than it was given.
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { fetchPosters } from "./posters";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

/** A stand-in for fetch that answers by address. */
const fetcher = (answers: Record<string, () => Response | Promise<Response>>): typeof fetch =>
  ((url: string, init?: RequestInit) =>
    new Promise<Response>((resolve, reject) => {
      const answer = answers[url];
      if (!answer) {
        reject(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }));
        return;
      }
      // A request on its way keeps the process alive, as its socket does.
      // AbortSignal.timeout's own timer does not: with nothing else to wait
      // for, Node would stop before the timer ever fired.
      const onItsWay = setInterval(() => {}, 1_000);
      const settle = (how: () => void) => {
        clearInterval(onItsWay);
        how();
      };
      // As fetch does: give up when the signal says so.
      init?.signal?.addEventListener("abort", () => settle(() => reject(init.signal!.reason)));
      Promise.resolve(answer()).then(
        (response) => settle(() => resolve(response)),
        (err) => settle(() => reject(err)),
      );
    })) as typeof fetch;

const picture = (type = "image/jpeg") => new Response(JPEG, { headers: { "content-type": type } });
const never = () => new Promise<Response>(() => {});

describe("fetchPosters", () => {
  test("hands back each poster as a picture a page can show without the network", async () => {
    const { pictures, missing } = await fetchPosters(
      ["https://cdn.example/a.jpg", "https://cdn.example/b.avif"],
      fetcher({ "https://cdn.example/a.jpg": () => picture(), "https://cdn.example/b.avif": () => picture("image/avif; charset=binary") }),
    );
    assert.deepEqual(missing, []);
    assert.equal(pictures.get("https://cdn.example/a.jpg"), `data:image/jpeg;base64,${JPEG.toString("base64")}`);
    assert.equal(pictures.get("https://cdn.example/b.avif"), `data:image/avif;base64,${JPEG.toString("base64")}`);
  });

  test("does not wait on a host that never answers, and still brings the others", async () => {
    const started = Date.now();
    const { pictures, missing } = await fetchPosters(
      ["https://dicle.example/afis.jpg", "https://cdn.example/a.jpg"],
      fetcher({ "https://dicle.example/afis.jpg": never, "https://cdn.example/a.jpg": () => picture() }),
      40,
    );
    assert.ok(Date.now() - started < 2000, "gave up at the time it was given");
    assert.deepEqual([...pictures.keys()], ["https://cdn.example/a.jpg"]);
    assert.deepEqual(missing, ["https://dicle.example/afis.jpg (no answer in time)"]);
  });

  test("leaves out what is refused, what is not a picture and what cannot be reached, and says why", async () => {
    const { pictures, missing } = await fetchPosters(
      ["https://cdn.example/refused.jpg", "https://cdn.example/page.jpg", "https://gone.example/a.jpg"],
      fetcher({
        "https://cdn.example/refused.jpg": () => new Response("Forbidden", { status: 403, headers: { "content-type": "image/jpeg" } }),
        "https://cdn.example/page.jpg": () => new Response("<html>", { headers: { "content-type": "text/html; charset=UTF-8" } }),
      }),
    );
    assert.equal(pictures.size, 0);
    assert.deepEqual(missing, [
      "https://cdn.example/refused.jpg (HTTP 403)",
      "https://cdn.example/page.jpg (text/html, not a picture)",
      "https://gone.example/a.jpg (ENOTFOUND)",
    ]);
  });

  test("has nothing to fetch for a post without posters", async () => {
    assert.deepEqual(await fetchPosters([], fetcher({})), { pictures: new Map(), missing: [] });
  });
});

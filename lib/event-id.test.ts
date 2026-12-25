import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { isEventId } from "./event-id";

describe("isEventId", () => {
  test("accepts an id as the database writes it", () => {
    assert.equal(isEventId("3f2b8c1e-9a4d-4e7b-8c2a-5d6e7f8091ab"), true);
    assert.equal(isEventId("00000000-0000-0000-0000-000000000000"), true);
  });

  test("accepts capitals, which the database reads as the same id", () => {
    assert.equal(isEventId("3F2B8C1E-9A4D-4E7B-8C2A-5D6E7F8091AB"), true);
  });

  test("rejects what can never be an event's id", () => {
    // Each of these made the database answer with an error instead of "no
    // such event", and the page offered to try again.
    assert.equal(isEventId("not-a-uuid"), false);
    assert.equal(isEventId("undefined"), false);
    assert.equal(isEventId(""), false);
    // A link cut short, or with something stuck to its end.
    assert.equal(isEventId("3f2b8c1e-9a4d-4e7b-8c2a-5d6e7f8091"), false);
    assert.equal(isEventId("3f2b8c1e-9a4d-4e7b-8c2a-5d6e7f8091ab."), false);
    assert.equal(isEventId("3f2b8c1e-9a4d-4e7b-8c2a-5d6e7f8091ab\n"), false);
    assert.equal(isEventId("3g2b8c1e-9a4d-4e7b-8c2a-5d6e7f8091ab"), false);
  });
});

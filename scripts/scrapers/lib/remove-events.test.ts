/**
 * Tests for the one place the scrape run deletes events, against a stubbed
 * Supabase client.
 *
 * What is pinned here is how narrowly the delete is aimed: at the ids it is
 * given, and at nothing that has stopped being what the check judged since
 * it was read (a scraped, published event that has not begun).
 */
import assert from "node:assert/strict";
import test, { describe } from "node:test";

import { removeEvents } from "./remove-events";
import type { SupabaseAdminClient } from "./supabase-admin";

const NOW = new Date("2026-12-25T21:00:00.000Z");

interface RecordedDelete {
  table: string;
  filters: Record<string, unknown>;
  returning?: string;
}

/**
 * Stands in for `.from(t).delete().in(...).eq(...).gt(...).select("id")`,
 * which resolves to the rows the database deleted.
 */
function fakeSupabase(answer: { deleted?: string[]; error?: unknown } = {}) {
  const calls: RecordedDelete[] = [];

  const from = (table: string) => ({
    delete() {
      const call: RecordedDelete = { table, filters: {} };
      calls.push(call);
      const builder = {
        in(column: string, values: unknown) {
          call.filters[column] = values;
          return builder;
        },
        eq(column: string, value: unknown) {
          call.filters[column] = value;
          return builder;
        },
        gt(column: string, value: unknown) {
          call.filters[column] = { gt: value };
          return builder;
        },
        select(columns: string) {
          call.returning = columns;
          return Promise.resolve(
            answer.error
              ? { data: null, error: answer.error }
              : { data: (answer.deleted ?? []).map((id) => ({ id })), error: null },
          );
        },
      };
      return builder;
    },
  });

  return { client: { from } as unknown as SupabaseAdminClient, calls };
}

describe("removeEvents", () => {
  test("deletes the events it is given, by id", async () => {
    const { client, calls } = fakeSupabase({ deleted: ["a-uuid", "b-uuid"] });

    const result = await removeEvents(client, ["a-uuid", "b-uuid"], NOW);

    assert.deepEqual(result, { removed: ["a-uuid", "b-uuid"] });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].table, "events");
    assert.deepEqual(calls[0].filters.id, ["a-uuid", "b-uuid"]);
  });

  test("leaves an event that is no longer scraped, published and still to come", async () => {
    // Between the check reading the events and this delete, an admin may
    // have hidden one or taken it over by hand, and one may have begun.
    const { client, calls } = fakeSupabase({ deleted: ["a-uuid"] });

    await removeEvents(client, ["a-uuid"], NOW);

    assert.equal(calls[0].filters.source_type, "scraped");
    assert.equal(calls[0].filters.status, "approved");
    assert.deepEqual(calls[0].filters.start_at, { gt: "2026-12-25T21:00:00.000Z" });
  });

  test("says which events were deleted, not which were asked for", async () => {
    const { client } = fakeSupabase({ deleted: ["a-uuid"] });

    assert.deepEqual(await removeEvents(client, ["a-uuid", "already-gone-uuid"], NOW), { removed: ["a-uuid"] });
  });

  test("asks the database for nothing when there is nothing to remove", async () => {
    const { client, calls } = fakeSupabase();

    assert.deepEqual(await removeEvents(client, [], NOW), { removed: [] });
    assert.equal(calls.length, 0);
  });

  test("hands back the error when the delete fails", async () => {
    const { client } = fakeSupabase({ error: { message: "permission denied" } });

    assert.deepEqual(await removeEvents(client, ["a-uuid"], NOW), { error: { message: "permission denied" } });
  });
});

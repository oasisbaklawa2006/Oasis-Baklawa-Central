import type { PostgrestError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import {
  assertMutationPersisted,
  assertReturnedIdsMatch,
  MutationNotPersistedError,
} from "@/lib/supabaseMutationGuard";

describe("assertMutationPersisted", () => {
  it("throws on PostgREST error", () => {
    expect(() =>
      assertMutationPersisted("update", {
        data: null,
        error: { message: "denied", name: "PostgrestError", details: "", hint: "", code: "42501" } as PostgrestError,
      }),
    ).toThrow(MutationNotPersistedError);
  });

  it("throws when UPDATE returns zero rows", () => {
    expect(() => assertMutationPersisted("update", { data: [], error: null })).toThrow(/0 returned/);
  });

  it("throws when DELETE count is zero", () => {
    expect(() => assertMutationPersisted("delete", { data: null, error: null, count: 0 })).toThrow(/count=0/);
  });

  it("throws when INSERT returns zero rows", () => {
    expect(() => assertMutationPersisted("insert", { data: [], error: null })).toThrow(/0 returned/);
  });

  it("passes INSERT when an id row is returned", () => {
    expect(() => assertMutationPersisted("insert", { data: [{ id: "new" }], error: null })).not.toThrow();
  });

  it("passes UPDATE when an id row is returned", () => {
    expect(() => assertMutationPersisted("update", { data: [{ id: "x" }], error: null })).not.toThrow();
  });

  it("throws when DELETE returns zero rows", () => {
    expect(() => assertMutationPersisted("delete", { data: [], error: null })).toThrow(/0 returned/);
  });
});

describe("assertReturnedIdsMatch", () => {
  it("requires an exact id set match", () => {
    const result = { data: [{ id: "a" }, { id: "b" }], error: null };
    expect(() => assertReturnedIdsMatch(result, ["a", "b"])).not.toThrow();
    expect(() => assertReturnedIdsMatch(result, ["a"])).toThrow(/expected 1 persisted/);
    expect(() => assertReturnedIdsMatch({ data: [{ id: "a" }], error: null }, ["a", "b"])).toThrow(/got 1/);
  });
});
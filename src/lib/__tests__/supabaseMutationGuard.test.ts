import type { PostgrestError } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { assertMutationPersisted, MutationNotPersistedError } from "@/lib/supabaseMutationGuard";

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

  it("passes INSERT on null error even without rows", () => {
    expect(() => assertMutationPersisted("insert", { data: null, error: null })).not.toThrow();
  });

  it("passes UPDATE when an id row is returned", () => {
    expect(() => assertMutationPersisted("update", { data: [{ id: "x" }], error: null })).not.toThrow();
  });
});
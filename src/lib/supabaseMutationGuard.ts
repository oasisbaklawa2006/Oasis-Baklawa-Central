import type { PostgrestError } from "@supabase/supabase-js";

export class MutationNotPersistedError extends Error {
  readonly causeError?: PostgrestError;

  constructor(message: string, causeError?: PostgrestError) {
    super(message);
    this.name = "MutationNotPersistedError";
    this.causeError = causeError;
  }
}

export type MutationPersistKind = "insert" | "update" | "delete";

type RowWithId = { id?: string | number | null };

export type MutationPersistResult = {
  data: RowWithId | RowWithId[] | null;
  error: PostgrestError | null;
  count?: number | null;
};

/**
 * Fail closed when PostgREST reports an error or when a mutation silently
 * persists zero rows (callers should use `.select('id')` and/or `count: 'exact'`).
 */
export function assertMutationPersisted(
  kind: MutationPersistKind,
  result: MutationPersistResult,
  context?: string,
): void {
  const label = context ? `${context}: ` : "";
  if (result.error) {
    throw new MutationNotPersistedError(`${label}${result.error.message}`, result.error);
  }

  if (typeof result.count === "number") {
    if (result.count < 1) {
      throw new MutationNotPersistedError(`${label}expected ${kind} to persist at least one row (count=0)`);
    }
    return;
  }

  const rows = Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
  if (rows.length < 1) {
    throw new MutationNotPersistedError(`${label}expected ${kind} to persist at least one row (0 returned)`);
  }
}

function returnedIdRows(result: MutationPersistResult): RowWithId[] {
  return Array.isArray(result.data) ? result.data : result.data ? [result.data] : [];
}

/** Fail closed when returned row IDs do not exactly match the expected persisted set. */
export function assertReturnedIdsMatch(
  result: MutationPersistResult,
  expectedIds: readonly string[],
  context?: string,
): void {
  const label = context ? `${context}: ` : "";
  const returned = new Set(
    returnedIdRows(result)
      .map((row) => (row.id == null ? "" : String(row.id)))
      .filter(Boolean),
  );
  const expected = new Set(expectedIds.filter(Boolean));

  if (returned.size !== expected.size) {
    throw new MutationNotPersistedError(
      `${label}expected ${expected.size} persisted id(s), got ${returned.size}`,
    );
  }
  for (const id of expected) {
    if (!returned.has(id)) {
      throw new MutationNotPersistedError(`${label}missing persisted id: ${id}`);
    }
  }
}
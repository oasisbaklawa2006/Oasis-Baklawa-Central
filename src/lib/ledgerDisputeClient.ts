import { supabase } from "@/integrations/supabase/client";

/**
 * Core keeps `ledger_disputes` append-only: Central may not update the row.
 * The current status comes from `ledger_dispute_authority_v1`, and transitions
 * go through `transition_ledger_dispute_v1`.
 */
type QueryError = { message: string } | null;
type Rows = PromiseLike<{ data: Record<string, unknown>[] | null; error: QueryError }>;
type Counted = PromiseLike<{ data: Record<string, unknown>[] | null; error: QueryError; count?: number | null }>;
type Filtered = { order: (column: string, options: { ascending: boolean }) => Rows } & Counted;
type Untyped = {
  from: (relation: string) => {
    select: (columns: string, options?: { count: "exact" }) => { in: (column: string, values: string[]) => Filtered };
  };
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: QueryError }>;
};

const core = supabase as unknown as Untyped;

// Keeps each `.in()` filter within the hosted gateway's URL limit.
const ID_BATCH = 200;

/** `count` is the number of open disputes, which can exceed the rows returned. */
export async function fetchOpenDisputes(): Promise<{
  data: Record<string, unknown>[];
  error: QueryError;
  count: number | null;
}> {
  const open = await core
    .from("ledger_dispute_authority_v1")
    .select("dispute_id", { count: "exact" })
    .in("current_status", ["OPEN", "INVESTIGATING"]);
  if (open.error) return { data: [], error: open.error, count: null };
  const ids = (open.data ?? []).map((row) => String(row.dispute_id));
  if (ids.length === 0) return { data: [], error: null, count: 0 };
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) batches.push(ids.slice(i, i + ID_BATCH));
  const results = await Promise.all(
    batches.map((batch) =>
      core
        .from("ledger_disputes")
        .select("*, company:companies(business_name), ledger:bi_monthly_ledgers(period_start, period_end, total_amount)")
        .in("id", batch)
        .order("created_at", { ascending: false }),
    ),
  );
  const failed = results.find((result) => result.error);
  if (failed) return { data: [], error: failed.error, count: null };
  const data = results
    .flatMap((result) => result.data ?? [])
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { data, error: null, count: open.count ?? ids.length };
}

export async function resolveLedgerDispute(
  disputeId: string,
  notes: string,
): Promise<{ error: { message: string } | null }> {
  const { error } = await core.rpc("transition_ledger_dispute_v1", {
    p_dispute_id: disputeId,
    p_transition: "RESOLVED",
    p_notes: notes.trim(),
    p_evidence_references: [],
    p_correlation_id: crypto.randomUUID(),
    // One key per dispute and target, so a double click cannot resolve twice.
    p_idempotency_key: `central-resolve-${disputeId}`,
  });
  return { error };
}

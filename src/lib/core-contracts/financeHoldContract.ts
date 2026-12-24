import { callCoreRpc, isRpcUnavailable, type CoreRpcClient, type CoreRpcError } from "./coreRpc";

/**
 * Core's finance holds: apply_finance_hold_v1, release_finance_hold_v1 and decide_finance_second_approval_v1.
 * Core requires a finance or admin role and an authenticator sign-in (AAL2) for every write.
 * A hold of ₹1,00,000 or more only takes effect after a second person approves it.
 */
export const SECOND_APPROVAL_THRESHOLD = 100_000;

export interface FinanceControlEventRow {
  id: string;
  order_id: string | null;
  control_kind: string;
  decision: string;
  amount: number | null;
  reason: string;
  actor_id: string;
  prior_event_id: string | null;
  created_at: string;
}

export interface FinanceHold {
  id: string;
  orderId: string | null;
  amount: number | null;
  reason: string;
  requestedBy: string;
  createdAt: string;
  /** "active" stops dispatch now; "pending" waits for a second person and stops nothing yet. */
  state: "active" | "pending";
}

/** Holds that still need someone: not released, reversed, rejected or replaced by their approved copy. */
export function openFinanceHolds(rows: readonly FinanceControlEventRow[]): FinanceHold[] {
  const settled = new Set(
    rows.filter((row) => row.prior_event_id && ["RELEASE", "REVERSAL", "SECOND_APPROVAL"].includes(row.control_kind)).map((row) => row.prior_event_id),
  );
  return rows
    .filter((row) => row.control_kind === "HOLD" && (row.decision === "APPLIED" || row.decision === "PENDING") && !settled.has(row.id))
    .map((row) => ({
      id: row.id,
      orderId: row.order_id,
      amount: row.amount,
      reason: row.reason,
      requestedBy: row.actor_id,
      createdAt: row.created_at,
      state: row.decision === "PENDING" ? "pending" : "active",
    }));
}

const MESSAGES: readonly (readonly [string, string])[] = [
  ["AAL2_REQUIRED", "Confirm your authenticator code first, then try again."],
  ["ACTOR_REQUIRED", "Your role cannot place or release finance holds."],
  ["MAKER_CHECKER", "The person who asked for the hold cannot decide it."],
  ["NOT_PENDING", "This hold is no longer waiting for approval. Reload the list."],
  ["PENDING_APPROVAL", "This hold is still waiting for a second person."],
  ["ALREADY", "Someone has already decided this hold. Reload the list."],
  ["EVIDENCE_REQUIRED", "Give a reason of at least 5 characters and an amount."],
  ["COMPANY_MISMATCH", "The order does not belong to that customer."],
  ["IDEMPOTENCY_CONFLICT", "A different request was already sent. Reload and try again."],
];

function explain(error: CoreRpcError): string {
  if (isRpcUnavailable(error)) return "Finance holds are not available in this environment yet.";
  const found = MESSAGES.find(([code]) => (error.message ?? "").includes(code));
  if (found) return found[1];
  if (error.code === "42501") return "Your role cannot place or release finance holds.";
  return "The change could not be confirmed. Reload the list before trying again.";
}

async function write(client: CoreRpcClient, rpc: string, args: Record<string, unknown>): Promise<string> {
  const { data, error } = await callCoreRpc(client, rpc, args);
  if (error) throw new Error(explain(error));
  const decision = ((Array.isArray(data) ? data[0] : data) as { decision?: unknown } | null | undefined)?.decision;
  if (typeof decision !== "string") throw new Error(explain({}));
  return decision;
}

const common = (reason: string, reference: string, key: string) => ({
  p_reason: reason.trim(),
  p_evidence_reference: reference,
  p_correlation_id: key,
  p_idempotency_key: key,
});

/** Returns "APPLIED" when the hold is in force, or "PENDING" when a second person must approve it. */
export function applyOrderHold(
  client: CoreRpcClient,
  input: { companyId: string; orderId: string; amount: number; reason: string; key: string },
): Promise<string> {
  return write(client, "apply_finance_hold_v1", {
    p_company_id: input.companyId,
    p_order_id: input.orderId,
    p_final_invoice_id: null,
    p_scope: "ORDER",
    p_amount: input.amount,
    ...common(input.reason, `central-hold:order:${input.orderId}`, input.key),
  });
}

export function releaseHold(client: CoreRpcClient, input: { holdId: string; reason: string; key: string }): Promise<string> {
  return write(client, "release_finance_hold_v1", {
    p_hold_event_id: input.holdId,
    ...common(input.reason, `central-hold:release:${input.holdId}`, input.key),
  });
}

export function decideHold(client: CoreRpcClient, input: { holdId: string; approve: boolean; reason: string; key: string }): Promise<string> {
  return write(client, "decide_finance_second_approval_v1", {
    p_pending_hold_event_id: input.holdId,
    p_approve: input.approve,
    ...common(input.reason, `central-hold:approval:${input.holdId}`, input.key),
  });
}

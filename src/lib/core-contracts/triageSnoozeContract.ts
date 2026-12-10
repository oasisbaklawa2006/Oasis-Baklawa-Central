import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient } from "./coreRpc";

/**
 * Core PR #680 (server-owned triage snoozes), actor-scoped:
 *  - snooze_ops_triage_item_v1(p_item_id uuid, p_until timestamptz) -> void   (<= 24h; denied for hard stops / resolved / not owner)
 *  - recall_ops_triage_item_v1(p_item_id uuid, p_actor_id uuid default null) -> void
 *  - list_my_ops_triage_snoozes_v1() -> (item_id uuid, snoozed_until timestamptz)
 * Core invalidates a stored snooze when owner, hard_stop or resolved_at changes.
 */
/** Core allows up to 24 h; 8 h keeps a wide margin against client clock skew. */
export const TRIAGE_SNOOZE_MS = 8 * 60 * 60 * 1000;

export type TriageFailure = "forbidden" | "window" | "unavailable" | "unknown" | "refresh";
export type TriageActionResult = { ok: true } | { ok: false; failure: TriageFailure };

function classify(error: { code?: string | null; message?: string | null }): TriageFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "TRIAGE_FORBIDDEN", "42501")) return "forbidden";
  if (errorHas(error, "SNOOZE_WINDOW_INVALID", "22023")) return "window";
  return "unknown";
}

export async function snoozeTriageItem(client: CoreRpcClient, itemId: string, nowMs: number = Date.now()): Promise<TriageActionResult> {
  if (!isUuid(itemId)) return { ok: false, failure: "forbidden" };
  const until = new Date(nowMs + TRIAGE_SNOOZE_MS).toISOString();
  const { error } = await callCoreRpc(client, "snooze_ops_triage_item_v1", { p_item_id: itemId, p_until: until });
  return error ? { ok: false, failure: classify(error) } : { ok: true };
}

export async function recallTriageItem(client: CoreRpcClient, itemId: string): Promise<TriageActionResult> {
  if (!isUuid(itemId)) return { ok: false, failure: "forbidden" };
  const { error } = await callCoreRpc(client, "recall_ops_triage_item_v1", { p_item_id: itemId, p_actor_id: null });
  return error ? { ok: false, failure: classify(error) } : { ok: true };
}

export type TriageSnoozeList = { ok: true; snoozedUntilByItemId: ReadonlyMap<string, string> } | { ok: false; failure: TriageFailure };

export async function listMyTriageSnoozes(client: CoreRpcClient, nowMs: number = Date.now()): Promise<TriageSnoozeList> {
  const { data, error } = await callCoreRpc(client, "list_my_ops_triage_snoozes_v1");
  if (error) return { ok: false, failure: classify(error) };
  if (!Array.isArray(data)) return { ok: false, failure: "unknown" };
  const map = new Map<string, string>();
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    if (!isUuid(r.item_id) || typeof r.snoozed_until !== "string") continue;
    const until = Date.parse(r.snoozed_until);
    // Core already filters expired rows; re-check so a stale clock never resurrects an expired snooze.
    if (Number.isFinite(until) && until > nowMs) map.set(r.item_id, r.snoozed_until);
  }
  return { ok: true, snoozedUntilByItemId: map };
}

export function describeTriageFailure(failure: TriageFailure): string {
  switch (failure) {
    case "forbidden":
      return "This item cannot be snoozed (hard stop, resolved, or not assigned to you). It stays in view.";
    case "window":
      return "The snooze time was rejected. Try again.";
    case "unavailable":
      return "Saved snoozes are not available yet; this item is hidden for this session only.";
    case "unknown":
      return "The snooze could not be saved. The item stays in view.";
    case "refresh":
      return "Snoozed, but the snooze list could not refresh. Reload to confirm it.";
  }
}

export function describeTriageRecallFailure(failure: TriageFailure): string {
  if (failure === "refresh") return "Brought back, but the snooze list could not refresh. Reload to confirm it.";
  if (failure === "unknown") return "The recall could not be confirmed. Reload to check its status.";
  return "This item could not be brought back. Reload to check its status.";
}

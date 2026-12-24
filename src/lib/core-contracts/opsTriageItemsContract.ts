import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient } from "./coreRpc";

/**
 * WA-01 (Core #689): list_my_ops_triage_items_v1(p_after_item_id uuid default null, p_limit integer default 50)
 *   -> (item_id uuid, source_key text, owner_id uuid, hard_stop boolean)
 *
 * Core returns only the caller's OWN unresolved producer rows, including hard stops, in stable item_id order (keyset).
 * It deliberately returns no domain, severity, title or timestamp, and Central must not invent any. An empty result is
 * not proof that every operational domain is clear. Pair with list_my_ops_triage_snoozes_v1 (triageSnoozeContract.ts);
 * hard stops cannot be snoozed. This contract is read-only: it never calls a mutation RPC.
 */
export const TRIAGE_ITEMS_PAGE_LIMIT = 100;
/**
 * Bounds the read so a runaway queue cannot loop forever; truncation is reported, never hidden. `truncated` means the page
 * ceiling was reached, so more items MAY exist (a queue of exactly the ceiling is indistinguishable without a lookahead).
 */
export const TRIAGE_ITEMS_MAX_PAGES = 10;

export interface CoreTriageItem {
  itemId: string;
  /** Producer identity from Core. Only the kinds in opsTriageProducerContract.ts may be named; display any other as given. */
  sourceKey: string;
  ownerId: string;
  hardStop: boolean;
}

export type TriageItemsFailure = "forbidden" | "invalid" | "unavailable" | "unknown";

export type TriageItemsResult =
  | { ok: true; items: readonly CoreTriageItem[]; /** Read ceiling reached: more items may exist. */ truncated: boolean }
  | { ok: false; failure: TriageItemsFailure };

function classify(error: { code?: string | null; message?: string | null }): TriageItemsFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "TRIAGE_FORBIDDEN", "42501")) return "forbidden";
  if (errorHas(error, "TRIAGE_READ_LIMIT_INVALID", "22023")) return "invalid";
  return "unknown";
}

function parseRow(raw: unknown, expectedOwnerId: string | null): CoreTriageItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (!isUuid(row.item_id) || !isUuid(row.owner_id)) return null;
  if (typeof row.source_key !== "string" || row.source_key.trim() === "") return null;
  if (typeof row.hard_stop !== "boolean") return null;
  // Core scopes the read to the caller. A row for anyone else means the contract or the session is wrong: fail closed.
  if (expectedOwnerId !== null && row.owner_id.toLowerCase() !== expectedOwnerId.toLowerCase()) return null;
  return { itemId: row.item_id, sourceKey: row.source_key, ownerId: row.owner_id, hardStop: row.hard_stop };
}

/**
 * Reads the caller's own unresolved triage items. Any malformed, foreign-owner, duplicate or out-of-order row fails the
 * whole read closed: dropping a bad row could hide a hard stop, which is worse than showing an error.
 */
export async function listMyTriageItems(client: CoreRpcClient, expectedOwnerId: string | null = null): Promise<TriageItemsResult> {
  if (expectedOwnerId !== null && !isUuid(expectedOwnerId)) return { ok: false, failure: "forbidden" };
  const items: CoreTriageItem[] = [];
  const seen = new Set<string>();
  let after: string | null = null;

  for (let page = 0; page < TRIAGE_ITEMS_MAX_PAGES; page += 1) {
    const { data, error } = await callCoreRpc(client, "list_my_ops_triage_items_v1", {
      p_after_item_id: after,
      p_limit: TRIAGE_ITEMS_PAGE_LIMIT,
    });
    if (error) return { ok: false, failure: classify(error) };
    if (!Array.isArray(data) || data.length > TRIAGE_ITEMS_PAGE_LIMIT) return { ok: false, failure: "unknown" };

    for (const raw of data) {
      const item = parseRow(raw, expectedOwnerId);
      if (!item) return { ok: false, failure: "unknown" };
      const key = item.itemId.toLowerCase();
      // Keyset order must strictly advance; anything else could loop the pager or repeat a row.
      if (seen.has(key) || (after !== null && key <= after.toLowerCase())) return { ok: false, failure: "unknown" };
      if (items.length > 0 && key <= items[items.length - 1].itemId.toLowerCase()) return { ok: false, failure: "unknown" };
      seen.add(key);
      items.push(item);
    }

    if (data.length < TRIAGE_ITEMS_PAGE_LIMIT) return { ok: true, items, truncated: false };
    after = items[items.length - 1].itemId;
  }
  return { ok: true, items, truncated: true };
}

/** Hard stops first, then Core's stable item order. Never reorders by an invented severity. */
export function orderTriageItems(items: readonly CoreTriageItem[]): CoreTriageItem[] {
  return [...items].sort((a, b) => {
    if (a.hardStop !== b.hardStop) return a.hardStop ? -1 : 1;
    return a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
  });
}

export function describeTriageItemsFailure(failure: TriageItemsFailure): string {
  switch (failure) {
    case "unavailable":
      return "Core triage items are not available in this environment yet. This is not evidence that nothing needs attention.";
    case "forbidden":
      return "Triage items are not available to your account.";
    case "invalid":
    case "unknown":
      return "Triage items could not be read. Reload to retry; this is not evidence that nothing needs attention.";
  }
}

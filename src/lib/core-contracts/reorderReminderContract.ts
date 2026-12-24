import { callCoreRpc, errorHas, isRpcUnavailable, isUuid, type CoreRpcClient, type CoreRpcError } from "./coreRpc";

/** Core migration 20261224100300: customers whose usual gap between orders has passed. Salespeople see their own. */
export type ReorderStatus = "open" | "contacted" | "snoozed";
export type ReorderAction = "contacted" | "snoozed" | "dismissed";

export interface ReorderReminder {
  id: string;
  companyId: string;
  companyName: string;
  salesExecName: string | null;
  lastOrderNumber: string | null;
  lastOrderAt: string | null;
  expectedOn: string;
  status: ReorderStatus;
  snoozedUntil: string | null;
  notes: string | null;
}

export type ReorderFailure = "unavailable" | "forbidden" | "closed" | "invalid" | "unknown";
export type ReorderResult<T> = { ok: true; value: T } | { ok: false; failure: ReorderFailure };

const STATUSES: readonly ReorderStatus[] = ["open", "contacted", "snoozed"];
const text = (value: unknown): string | null => (typeof value === "string" && value.trim() !== "" ? value : null);

function classify(error: CoreRpcError): ReorderFailure {
  if (isRpcUnavailable(error)) return "unavailable";
  if (errorHas(error, "REORDER_ALERT_CLOSED") || errorHas(error, "REORDER_ALERT_NOT_FOUND")) return "closed";
  if (errorHas(error, "REORDER_UPDATE_INVALID")) return "invalid";
  if (errorHas(error, "REORDER_ROLE_REQUIRED", "42501")) return "forbidden";
  return "unknown";
}

function parseReminder(raw: unknown): ReorderReminder | null {
  const row = (raw ?? {}) as Record<string, unknown>;
  const status = STATUSES.find((candidate) => candidate === row.status);
  const expectedOn = text(row.expected_on);
  if (!isUuid(row.alert_id) || !isUuid(row.company_id) || !status || !expectedOn) return null;
  return {
    id: row.alert_id,
    companyId: row.company_id,
    companyName: text(row.company_name) ?? "Unnamed customer",
    salesExecName: text(row.sales_exec_name),
    lastOrderNumber: text(row.last_order_number),
    lastOrderAt: text(row.last_order_at),
    expectedOn,
    status,
    snoozedUntil: text(row.snoozed_until),
    notes: text(row.notes),
  };
}

export async function listReorderReminders(client: CoreRpcClient): Promise<ReorderResult<ReorderReminder[]>> {
  const { data, error } = await callCoreRpc(client, "list_reorder_alerts_v1");
  if (error) return { ok: false, failure: classify(error) };
  const rows = Array.isArray(data) ? data.map(parseReminder).filter((row) => row !== null) : [];
  if (!Array.isArray(data) || rows.length !== data.length) return { ok: false, failure: "unknown" };
  return { ok: true, value: rows };
}

export async function refreshReorderReminders(client: CoreRpcClient): Promise<ReorderResult<{ opened: number; converted: number }>> {
  const { data, error } = await callCoreRpc(client, "refresh_reorder_alerts_v1");
  if (error) return { ok: false, failure: classify(error) };
  const row = (data ?? {}) as Record<string, unknown>;
  if (typeof row.opened !== "number" || typeof row.converted !== "number") return { ok: false, failure: "unknown" };
  return { ok: true, value: { opened: row.opened, converted: row.converted } };
}

export async function updateReorderReminder(
  client: CoreRpcClient,
  input: { id: string; action: ReorderAction; note: string; snoozedUntil: string | null },
): Promise<ReorderResult<null>> {
  const { data, error } = await callCoreRpc(client, "update_reorder_alert_v1", {
    p_alert_id: input.id,
    p_status: input.action,
    p_note: input.note.trim() || null,
    p_snoozed_until: input.action === "snoozed" ? input.snoozedUntil : null,
  });
  if (error) return { ok: false, failure: classify(error) };
  return (data as { status?: unknown } | null)?.status === input.action ? { ok: true, value: null } : { ok: false, failure: "unknown" };
}

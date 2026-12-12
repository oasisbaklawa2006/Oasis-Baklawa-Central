import { callCoreRpc, isRpcUnavailable, isUuid, type CoreRpcClient } from "./coreRpc";

/**
 * Read-only floor evidence from Core (PRs #679/#680). Central reads these; the existing custody RPCs keep every write
 * and acknowledgment authority. An empty result is "not evidenced", never a guess.
 *  - classify_packing_demand_v1(wedding, ecommerce, b2b, buffer_replenishment) -> bucket | null   (#679)
 *  - rgs_pull_order_matching_v1(p_order_id), floor_packing_ok_v1(p_issue_id), floor_ready_to_collect_v1(p_handoff_id),
 *    packing_sla_clock_v1(p_bucket, p_released_at, p_committed_due_at)                              (#680)
 */
export type PackingBucket = "wedding" | "ecommerce" | "b2b" | "adhoc";
const BUCKETS: readonly PackingBucket[] = ["wedding", "ecommerce", "b2b", "adhoc"];

export type EvidenceFailure = "unavailable" | "invalid" | "unknown";

/** found: Core returned the record; not_evidenced: Core returned nothing (missing source evidence or no permission). */
export type Evidence<T> = { status: "found"; value: T } | { status: "not_evidenced" } | { status: "failed"; failure: EvidenceFailure };

export interface VerifiedDemandFlags {
  wedding: boolean;
  ecommerce: boolean;
  b2b: boolean;
  bufferReplenishment: boolean;
}

/** null = unresolved (missing or conflicting evidence); it is never defaulted to ad hoc. */
export async function classifyPackingDemand(client: CoreRpcClient, flags: VerifiedDemandFlags): Promise<Evidence<PackingBucket>> {
  const { data, error } = await callCoreRpc(client, "classify_packing_demand_v1", {
    p_wedding: flags.wedding,
    p_ecommerce: flags.ecommerce,
    p_b2b: flags.b2b,
    p_buffer_replenishment: flags.bufferReplenishment,
  });
  if (error) return { status: "failed", failure: isRpcUnavailable(error) ? "unavailable" : "unknown" };
  if (data === null || data === undefined) return { status: "not_evidenced" };
  return typeof data === "string" && (BUCKETS as readonly string[]).includes(data)
    ? { status: "found", value: data as PackingBucket }
    : { status: "failed", failure: "unknown" };
}

export interface RgsMatchLine {
  reservationId: string;
  sku: string;
  available: number | null;
  allocated: number | null;
  short: number | null;
  received: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null);

export async function rgsPullOrderMatching(client: CoreRpcClient, orderId: string): Promise<Evidence<RgsMatchLine[]>> {
  if (!isUuid(orderId)) return { status: "failed", failure: "invalid" };
  const { data, error } = await callCoreRpc(client, "rgs_pull_order_matching_v1", { p_order_id: orderId });
  if (error) return { status: "failed", failure: isRpcUnavailable(error) ? "unavailable" : "unknown" };
  if (!Array.isArray(data)) return { status: "failed", failure: "unknown" };
  const lines: RgsMatchLine[] = [];
  for (const row of data) {
    const r = row as Record<string, unknown>;
    if (!r || typeof r.reservation_id !== "string" || typeof r.sku !== "string") continue;
    lines.push({ reservationId: r.reservation_id, sku: r.sku, available: num(r.available), allocated: num(r.allocated), short: num(r.short), received: num(r.received) });
  }
  return lines.length > 0 ? { status: "found", value: lines } : { status: "not_evidenced" };
}

export interface FloorEvent {
  eventType: "packing_ok" | "ready_to_collect";
  sourceId: string;
  occurredAt: string | null;
  acknowledgedAt: string | null;
  status: string | null;
}

/** Require a complete Core timestamptz, including timezone, and reject calendar rollover. */
function isEvidenceTimestamp(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return year > 0 && month >= 1 && month <= 12 && day >= 1 && day <= days[month - 1] &&
    hour <= 23 && minute <= 59 && second <= 59 && Number.isFinite(Date.parse(value));
}

function toEvent(eventType: FloorEvent["eventType"], sourceId: string, row: unknown): FloorEvent | null {
  const r = row as Record<string, unknown>;
  if (!r || r.event_type !== eventType || !isUuid(r.source_id) ||
      r.source_id.toLowerCase() !== sourceId.toLowerCase() ||
      !isEvidenceTimestamp(r.occurred_at) ||
      (r.acknowledged_at != null && !isEvidenceTimestamp(r.acknowledged_at))) return null;
  return {
    eventType,
    sourceId: r.source_id,
    occurredAt: typeof r.occurred_at === "string" ? r.occurred_at : null,
    acknowledgedAt: typeof r.acknowledged_at === "string" ? r.acknowledged_at : null,
    status: typeof r.status === "string" ? r.status : null,
  };
}

async function readEvent(client: CoreRpcClient, fn: string, arg: Record<string, unknown>, id: string, eventType: FloorEvent["eventType"]): Promise<Evidence<FloorEvent>> {
  if (!isUuid(id)) return { status: "failed", failure: "invalid" };
  const { data, error } = await callCoreRpc(client, fn, arg);
  if (error) return { status: "failed", failure: isRpcUnavailable(error) ? "unavailable" : "unknown" };
  if (!Array.isArray(data)) return { status: "failed", failure: "unknown" };
  if (data.length === 0) return { status: "not_evidenced" };
  const event = data.length === 1 ? toEvent(eventType, id, data[0]) : null;
  return event ? { status: "found", value: event } : { status: "failed", failure: "unknown" };
}

export const floorPackingOk = (client: CoreRpcClient, issueId: string) =>
  readEvent(client, "floor_packing_ok_v1", { p_issue_id: issueId }, issueId, "packing_ok");

export const floorReadyToCollect = (client: CoreRpcClient, handoffId: string) =>
  readEvent(client, "floor_ready_to_collect_v1", { p_handoff_id: handoffId }, handoffId, "ready_to_collect");

export interface PackingSlaClock {
  startedAt: string;
  targetAt: string | null;
  dueAt: string | null;
}

export async function packingSlaClock(
  client: CoreRpcClient,
  bucket: PackingBucket,
  releasedAtIso: string,
  committedDueAtIso: string | null,
): Promise<Evidence<PackingSlaClock>> {
  const { data, error } = await callCoreRpc(client, "packing_sla_clock_v1", {
    p_bucket: bucket,
    p_released_at: releasedAtIso,
    p_committed_due_at: committedDueAtIso,
  });
  if (error) return { status: "failed", failure: isRpcUnavailable(error) ? "unavailable" : "unknown" };
  if (!Array.isArray(data)) return { status: "failed", failure: "unknown" };
  const r = data[0] as Record<string, unknown> | undefined;
  if (!r || typeof r.started_at !== "string") return { status: "not_evidenced" };
  return {
    status: "found",
    value: {
      startedAt: r.started_at,
      targetAt: typeof r.target_at === "string" ? r.target_at : null,
      dueAt: typeof r.due_at === "string" ? r.due_at : null,
    },
  };
}

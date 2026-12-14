import { dispatchDb as governedReadDb } from "@/lib/dispatchGovernedRpc";
import {
  THREE_PGS_STORE_CODE,
  type AssemblyRequirement,
  type Balance,
  type Grn,
  type PriorityDemand,
  type Procurement,
  type Receipt,
  type Snapshot,
} from "@/pages/admin/threePgsCommandCentreModel";

export type ThreePgsSnapshotLoadResult = {
  /** Null on failure so consumers can retain the last successful snapshot. */
  snapshot: Snapshot | null;
  error: string | null;
};

type SalesStockSummary = {
  available_qty: number;
  reserved_qty: number;
};

/** Applies the cancellation signal to a governed read when one is supplied (the underlying PostgREST builder supports it). */
function cancellable<Q>(query: Q, signal?: AbortSignal): Q {
  return signal ? (query as unknown as { abortSignal: (s: AbortSignal) => Q }).abortSignal(signal) : query;
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new Error("3PGS snapshot read cancelled");
}

export async function loadThreePgsCommandCentreSnapshot(signal?: AbortSignal): Promise<Snapshot> {
  throwIfCancelled(signal);
  const [balances, demand, procurement, assembly, receipts] = await Promise.all([
    cancellable(governedReadDb.from<Balance>("inventory_stock_balances")
      .select("id, sku, location_code, available_qty, reserved_qty, picked_qty, damaged_qty, expired_qty, quarantine_qty")
      .eq("location_code", THREE_PGS_STORE_CODE)
      .order("sku", { ascending: true })
      .limit(1000), signal),
    cancellable(governedReadDb.from<PriorityDemand>("b2b_3pgs_pending_demand_priority")
      .select("demand_id, demand_reference, demand_source_type, priority_rank, sku, location_code, outstanding_qty")
      .order("priority_rank", { ascending: true })
      .limit(100), signal),
    cancellable(governedReadDb.from<Procurement>("b2b_procurement_requirements")
      .select("id, requirement_number, sku, destination_store_code, shortage_qty, fulfilled_qty, vendor_reference, expected_at, status")
      .eq("destination_store_code", THREE_PGS_STORE_CODE)
      .order("created_at", { ascending: false })
      .limit(100), signal),
    cancellable(governedReadDb.from<AssemblyRequirement>("b2b_assembly_3pgs_requirements")
      .select("id, requirement_number, sku, source_store_code, requested_qty, fulfilled_qty, status, priority")
      .in("status", ["open", "partially_fulfilled"])
      .order("created_at", { ascending: true })
      .limit(100), signal),
    cancellable(governedReadDb.from<Receipt>("b2b_inventory_receipts")
      .select("id, receipt_number, destination_store_code, status, created_at")
      .eq("destination_store_code", THREE_PGS_STORE_CODE)
      .order("created_at", { ascending: false })
      .limit(100), signal),
  ]);

  const sourceError = [balances, demand, procurement, assembly, receipts]
    .find((result) => result.error !== null)?.error;
  if (sourceError) throw new Error(sourceError.message);

  throwIfCancelled(signal); // an abandoned read must not start the dependent GRN stage
  const receiptRows = receipts.data ?? [];
  const receiptIds = receiptRows.map((receipt) => receipt.id);
  const grns = receiptIds.length > 0
    ? await cancellable(governedReadDb.from<Grn>("b2b_inventory_grns")
      .select("id, grn_number, receipt_id, status, finalised_at")
      .in("receipt_id", receiptIds)
      .order("created_at", { ascending: false }), signal)
    : { data: [] as Grn[], error: null };

  if (grns.error) throw new Error(grns.error.message);

  return {
    balances: balances.data ?? [],
    demand: demand.data ?? [],
    procurement: procurement.data ?? [],
    assembly: assembly.data ?? [],
    receipts: receiptRows,
    grns: grns.data ?? [],
  };
}

export async function loadThreePgsSalesSatelliteSnapshot(): Promise<Snapshot> {
  const [demand, stockSummary] = await Promise.all([
    governedReadDb.from<PriorityDemand>("b2b_3pgs_sales_satellite_demand")
      .select("demand_id, demand_reference, demand_source_type, priority_rank, sku, location_code, outstanding_qty")
      .order("priority_rank", { ascending: true })
      .limit(100),
    governedReadDb.from<SalesStockSummary>("b2b_3pgs_sales_satellite_stock_summary")
      .select("available_qty, reserved_qty")
      .limit(1),
  ]);

  const sourceError = [demand, stockSummary].find((result) => result.error !== null)?.error;
  if (sourceError) throw new Error(sourceError.message);

  const summary = stockSummary.data?.[0];
  const balances: Balance[] = summary
    ? [{
        id: "sales-3pgs-aggregate",
        sku: "AGGREGATE",
        location_code: THREE_PGS_STORE_CODE,
        available_qty: Number(summary.available_qty ?? 0),
        reserved_qty: Number(summary.reserved_qty ?? 0),
        picked_qty: 0,
        damaged_qty: 0,
        expired_qty: 0,
        quarantine_qty: 0,
      }]
    : [];

  return {
    balances,
    demand: demand.data ?? [],
    procurement: [],
    assembly: [],
    receipts: [],
    grns: [],
  };
}

export async function loadThreePgsSalesSatelliteSnapshotSafe(): Promise<ThreePgsSnapshotLoadResult> {
  try {
    return { snapshot: await loadThreePgsSalesSatelliteSnapshot(), error: null };
  } catch (err) {
    return {
      snapshot: null,
      error: err instanceof Error ? err.message : "Failed to load governed Sales 3PGS projection.",
    };
  }
}

export async function loadThreePgsCommandCentreSnapshotSafe(signal?: AbortSignal): Promise<ThreePgsSnapshotLoadResult> {
  try {
    return { snapshot: await loadThreePgsCommandCentreSnapshot(signal), error: null };
  } catch (err) {
    return {
      snapshot: null,
      error: err instanceof Error ? err.message : "Failed to load governed 3PGS truth.",
    };
  }
}

export function applyThreePgsSnapshotLoadResult(
  previous: Snapshot,
  result: ThreePgsSnapshotLoadResult,
): Snapshot {
  return result.snapshot ?? previous;
}

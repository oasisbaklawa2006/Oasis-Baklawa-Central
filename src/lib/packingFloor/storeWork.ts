import { formatQty, orderTiming, requestIsLate, sortOrders, type FloorBoard, type FloorOrder, type StoreCode } from "./packingFloor";
import type { Snapshot } from "@/pages/admin/threePgsCommandCentreModel";

/** What one store owes: the rows on its wall and the counters on its phone home. */
export type StoreRowTone = "ready" | "part" | "late" | "wait" | "plain";
export interface StoreRow {
  key: string;
  /** The stores' fixed order: Packing, Outlet, B2B, Internal. */
  priority: number;
  reference: string;
  destination: string;
  /** Empty when the source gives no date. Never guessed. */
  dispatch: string;
  availability: string;
  /** What the store has to supply. */
  item?: string;
  status: string;
  tone: StoreRowTone;
  today: boolean;
}

const openRequests = (order: FloorOrder, store: StoreCode) =>
  order.items.flatMap((item) => item.requests.filter((r) => r.store === store && item.sent_qty < item.quantity));

export function packingRows(board: FloorBoard, store: StoreCode, now: number): StoreRow[] {
  return sortOrders(board.orders.filter((o) => !o.closed_at), now, board.emergency_minutes).flatMap((order) => {
    const requests = openRequests(order, store);
    const outstanding = requests.filter((r) => r.status !== "collected");
    if (!outstanding.length) return [];
    const ready = requests.length - requests.filter((r) => r.status !== "ready" && r.status !== "collected").length;
    const timing = orderTiming(order, now, board.emergency_minutes);
    const missing = outstanding.some((r) => r.status === "unavailable");
    const late = outstanding.some((r) => requestIsLate(r, now)) || (timing.emergency && ready < requests.length);
    const [status, tone]: [string, StoreRowTone] = ready === requests.length ? ["READY, WAITING FOR PICK-UP", "ready"]
      : missing ? ["NOT AVAILABLE", "late"]
      : late ? ["DELAYED", "late"]
      : ready > 0 ? ["PARTIAL", "part"]
      : outstanding.some((r) => r.status === "promised") ? ["PREPARING", "wait"]
      : ["NEW REQUEST", "plain"];
    return [{
      key: order.id, priority: 1, reference: order.order_number, destination: "Packing & Assembly",
      dispatch: order.due_at ? [timing.small, timing.big].filter(Boolean).join(" ") : "", availability: `${ready} / ${requests.length} ready`, status, tone, today: timing.today,
      item: order.items.filter((item) => openRequests({ ...order, items: [item] }, store).some((r) => r.status !== "collected")).map((item) => `${item.name} × ${formatQty(item.quantity)}`).join(", "),
    }];
  });
}

const DESTINATIONS = new Map([["pna", "Packing & Assembly"], ["outlet", "Outlet"], ["b2b", "B2B"], ["internal", "Internal"]]);

/** Stock demand in Core's priority order. Free stock is counted down the list, so two orders never claim the same pieces. */
export function demandRows(snapshot: Snapshot): StoreRow[] {
  const free = new Map(snapshot.balances.map((b) => [b.sku, b.available_qty]));
  return snapshot.demand.map((row) => {
    const have = Math.max(0, Math.min(row.outstanding_qty, free.get(row.sku) ?? 0));
    free.set(row.sku, (free.get(row.sku) ?? 0) - have);
    const [status, tone]: [string, StoreRowTone] = have >= row.outstanding_qty ? ["IN STOCK", "ready"] : have > 0 ? ["PARTIAL", "part"] : ["AWAITING STOCK", "wait"];
    return {
      key: row.demand_id, priority: row.priority_rank, reference: row.demand_reference, destination: DESTINATIONS.get(row.demand_source_type) ?? row.demand_source_type,
      dispatch: "", availability: `${formatQty(have)} of ${formatQty(row.outstanding_qty)}`, item: row.sku, status, tone, today: false,
    };
  });
}

export interface Arrival { key: string; sku: string; quantity: number; expectedAt: string | null; status: string; tone: StoreRowTone; affects: number }
/** Open purchases, the late ones first. "Affects" counts the waiting demand for the same item. */
export function expectedArrivals(snapshot: Snapshot, now: number): Arrival[] {
  const at = (iso: string | null) => (iso ? Date.parse(iso) : Number.MAX_SAFE_INTEGER);
  return snapshot.procurement
    .filter((p) => p.status !== "received" && p.status !== "cancelled" && p.status !== "closed" && p.shortage_qty > p.fulfilled_qty)
    .sort((a, b) => at(a.expected_at) - at(b.expected_at))
    .map((p) => {
      const late = p.expected_at !== null && Date.parse(p.expected_at) < now;
      const [status, tone]: [string, StoreRowTone] = late ? ["DELAYED", "late"] : p.status === "partially_received" ? ["PART RECEIVED", "part"] : p.status === "vendor_assigned" ? ["ORDERED", "wait"] : ["NO VENDOR YET", "late"];
      return { key: p.id, sku: p.sku, quantity: p.shortage_qty - p.fulfilled_qty, expectedAt: p.expected_at, status, tone, affects: snapshot.demand.filter((d) => d.sku === p.sku).length };
    });
}

export function storeCounters(rows: StoreRow[]) {
  const count = (tone: StoreRowTone) => rows.filter((r) => r.tone === tone).length;
  return { ready: count("ready"), partial: count("part"), delayed: count("late"), active: rows.length, today: rows.filter((r) => r.today).length };
}

import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";
import { DepartmentWall, type WallCard, type WallTone } from "@/components/tv/DepartmentWall";
import { dispatchRoles } from "@/lib/tv/roleActions";
import { factoryTime, formatQty } from "@/lib/packingFloor/packingFloor";
import { canReleaseOrderToDispatch } from "@/utils/financeReleaseState";
import { withTimeout, isQueryTimeoutError } from "@/lib/query-timeout";

interface DispatchTVOrderItem {
  id: string;
  quantity: number;
  actual_packed_qty: number | null;
  production_status: string | null;
}

interface DispatchTVOrder {
  id: string;
  status: string;
  created_at: string | null;
  sales_order_value: number | null;
  payment_status: string | null;
  advance_paid: number | null;
  advance_required: number | null;
  company?: { business_name: string } | null;
  order_items?: DispatchTVOrderItem[] | null;
}

const REFRESH_MS = 30000;
const TV_DISPLAY_LIMIT = 200;
const DISPATCH_STATUSES = ["packed_ready", "cleared_for_dispatch"];

function financeTraceInput(order: DispatchTVOrder) {
  return {
    status: order.status,
    payment_status: order.payment_status,
    advance_paid: order.advance_paid,
    advance_required: order.advance_required,
    sales_order_value: order.sales_order_value,
  };
}

export default function DispatchTV() {
  const [orders, setOrders] = useState<DispatchTVOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [coverageWarning, setCoverageWarning] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());

  const fetchData = useCallback(async () => {
    try {
      const { data, error: queryError } = await withTimeout(
        supabase
          .from("orders")
          .select(
            "id, status, created_at, sales_order_value, payment_status, advance_paid, advance_required, company:companies(business_name), order_items(id, quantity, actual_packed_qty, production_status)",
          )
          .in("status", DISPATCH_STATUSES)
          .order("created_at", { ascending: true })
          .limit(TV_DISPLAY_LIMIT),
      );
      if (queryError) throw queryError;

      // Cap warning is based on the raw fetched row count (before lane splitting), so it reflects the
      // actual query truncation risk, not just how many rows happened to land in one lane.
      const rows = (data ?? []) as unknown as DispatchTVOrder[];
      setOrders(rows);
      setCoverageWarning(
        rows.length >= TV_DISPLAY_LIMIT
          ? `Showing the oldest ${TV_DISPLAY_LIMIT} packed/dispatch-ready orders. Use Packing & Dispatch for full queue reconciliation.`
          : null,
      );
      setError(null);
    } catch (err) {
      // Clear rows on a failed refresh — this is an operator TV wall, so stale dispatch data displayed
      // as current would be actively misleading.
      setOrders([]);
      setCoverageWarning(null);
      setError(
        isQueryTimeoutError(err)
          ? "Query timed out"
          : err instanceof Error
            ? err.message
            : "Failed to load dispatch queue",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  useEffect(() => {
    const interval = setInterval(() => {
      void fetchData();
      setNow(new Date());
    }, REFRESH_MS);
    return () => { clearInterval(interval); };
  }, [fetchData]);

  // Same finance-release semantics as AdminPackingDispatch.tsx: canReleaseOrderToDispatch / getFinanceReleaseBlockers.
  const isFinanceBlocked = (order: DispatchTVOrder) => !canReleaseOrderToDispatch(financeTraceInput(order));

  const packedReadyOrders = orders.filter((o) => o.status === "packed_ready");
  const financeBlockedOrders = orders.filter((o) => isFinanceBlocked(o));
  const dispatchReadyOrders = orders.filter((o) => o.status === "cleared_for_dispatch" && !isFinanceBlocked(o));

  const packProgress = (order: DispatchTVOrder) => {
    const items = order.order_items || [];
    const totalQty = items.reduce((sum, item) => sum + (item.quantity || 0), 0);
    const packedQty = items.reduce((sum, item) => sum + (item.actual_packed_qty || 0), 0);
    return totalQty > 0 ? Math.round((packedQty / totalQty) * 100) : 0;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center">
        <Loader2 className="animate-spin text-emerald-400" size={48} />
      </div>
    );
  }

  const units = (rows: DispatchTVOrder[], read: (item: NonNullable<DispatchTVOrder["order_items"]>[number]) => number | null | undefined) =>
    rows.reduce((sum, order) => sum + (order.order_items ?? []).reduce((n, item) => n + (read(item) ?? 0), 0), 0);
  const waiting = packedReadyOrders.filter((order) => !isFinanceBlocked(order));
  const lanes: { badge: string; tone: WallTone; label: string; rows: DispatchTVOrder[] }[] = [
    { badge: "Dispatch ready", tone: "ok", label: "Dispatch ready", rows: dispatchReadyOrders },
    { badge: "Finance hold", tone: "urgent", label: "Finance hold", rows: financeBlockedOrders },
    { badge: "Packed", tone: "partial", label: "Packed, to clear", rows: waiting },
  ];
  // Payment amounts are deliberately not shown: this wall is visible to everyone on the floor.
  const cards: WallCard[] = lanes.flatMap((lane) => lane.rows.map((order) => ({
    key: order.id, tone: lane.tone, badge: lane.badge,
    title: `SO-${order.id.slice(0, 8).toUpperCase()} • ${order.company?.business_name || "Unknown customer"}`,
    item: `${(order.order_items ?? []).length} item${(order.order_items ?? []).length === 1 ? "" : "s"}`, quantity: `${packProgress(order)}% packed`,
    note: lane.tone === "ok" ? "Ready to load" : lane.tone === "partial" ? "Waiting for dispatch clearance" : "Waiting for Finance",
  })));

  const names = (rows: DispatchTVOrder[]) => rows.map((order) => `SO-${order.id.slice(0, 8).toUpperCase()}`);
  return (
    <DepartmentWall
      title="Dispatch"
      roles={error ? undefined : dispatchRoles({ ready: names(dispatchReadyOrders), waiting: names(waiting), held: names(financeBlockedOrders) })}
      subtitle="Packed orders, finance holds and loading"
      clock={factoryTime(now)}
      updated={error ? "Not updating" : "Live"}
      stale={!!error}
      alert={error ? `Failed to load dispatch queue: ${error}` : [financeBlockedOrders.length ? `${financeBlockedOrders.length} held by Finance` : "", coverageWarning ?? ""].filter(Boolean).join(" • ")}
      cardsTitle="Dispatch queue"
      cards={cards}
      empty={<p className="text-[30px] font-semibold">{error ? "The dispatch queue could not be read." : "No packed orders are waiting."}</p>}
      tableTitle="Queue summary"
      columns={["STAGE", "ORDERS", "UNITS", "PACKED"]}
      rows={error ? [] : lanes.map((lane) => ({ key: lane.label, cells: [lane.label, String(lane.rows.length), formatQty(units(lane.rows, (item) => item.quantity)), formatQty(units(lane.rows, (item) => item.actual_packed_qty))], alert: false }))}
      factsTitle="Dispatch status"
      facts={error ? [{ tone: "urgent", text: "Retrying every 30 seconds" }] : [
        { tone: "ok", text: `Can be loaded now: ${dispatchReadyOrders.length}` },
        { tone: waiting.length ? "partial" : "ok", text: `Packed, waiting for clearance: ${waiting.length}` },
        { tone: financeBlockedOrders.length ? "urgent" : "ok", text: `Held by Finance: ${financeBlockedOrders.length}` },
      ]}
      footer="This screen is read only. Clear and complete dispatches from Packing & Dispatch."
    />
  );
}

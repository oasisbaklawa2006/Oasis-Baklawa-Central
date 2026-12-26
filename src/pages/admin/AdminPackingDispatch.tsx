import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, CircleDashed, IndianRupee, Loader2, PackageCheck, RefreshCw, Truck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLanguage } from "@/hooks/useLanguage";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/roleNormalization";
import { coreErrorText } from "@/lib/coreErrorText";
import { B2B_DISPATCH_MANAGEMENT_ROUTE, DISPATCH_FINALIZATION_ROUTE } from "@/lib/dispatch-finalization/legacyDispatchGuard";
import { clearOrderForDispatch, releaseOrderToPackedReady } from "@/lib/order-authority/orderAuthorityClient";
import { completeOrderLinePacking } from "@/lib/order-authority/packingAuthorityClient";

/**
 * Packing and dispatch queue: which orders are being packed, which wait for Finance, which can be loaded.
 *
 * It confirms packed lines through Core. Cartons, packing lists and packed quantities are written only by Dispatch
 * Management, and closing an order only by Dispatch Finalization; this page links to both.
 */

const PACKING_STATUSES = ["in_production", "manufacturing", "assembled", "packing", "partial_ready"];
const FINANCE_STATUSES = ["packed_ready", "awaiting_final_payment"];
const LOADING_STATUSES = ["cleared_for_dispatch"];
/** Core's own list for confirming packed goods (assert_order_transition_role 'mark_packed_ready'). */
const PACKING_ROLES = new Set(["PACKING_SUPERVISOR", "OPERATIONS_MANAGER", "ASSEMBLY_SUPERVISOR", "ASSEMBLY_HEAD", "DISPATCH_HEAD", "DISPATCH_MANAGER", "ADMIN", "SUPER_ADMIN", "OWNER"]);

type TabKey = "packing" | "finance" | "loading";

interface QueueLine {
  id: string;
  quantity: number;
  actual_packed_qty: number | null;
  production_status: string | null;
  product: { name: string } | null;
}

interface QueueOrder {
  id: string;
  order_number: string | null;
  status: string;
  requested_dispatch_date: string | null;
  company: { business_name: string } | null;
  order_items: QueueLine[];
}

const isPacked = (line: QueueLine) =>
  ["completed", "partial_ready"].includes((line.production_status ?? "").toLowerCase()) && Number(line.actual_packed_qty ?? 0) >= Number(line.quantity);
const orderName = (order: QueueOrder) => order.order_number || `SO#${order.id.slice(0, 8).toUpperCase()}`;

const AdminPackingDispatch = () => {
  const { t } = useLanguage();
  const role = normalizeRole(useAuth().role);
  const [orders, setOrders] = useState<QueueOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>("packing");
  const [working, setWorking] = useState<string | null>(null);
  const canConfirmPacked = PACKING_ROLES.has(role ?? "");
  const canShip = role !== "PACKING_SUPERVISOR";

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("id, order_number, status, requested_dispatch_date, company:companies(business_name), order_items(id, quantity, actual_packed_qty, production_status, product:products(name))")
      .in("status", [...PACKING_STATUSES, ...FINANCE_STATUSES, ...LOADING_STATUSES])
      .order("created_at", { ascending: true });
    if (error) setLoadError(coreErrorText(error, "Could not load the queue."));
    else {
      setOrders((data ?? []) as unknown as QueueOrder[]);
      setLoadError(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  const confirmPacked = async (order: QueueOrder) => {
    setWorking(order.id);
    const problems: string[] = [];
    let open = 0;
    for (const line of order.order_items) {
      if (isPacked(line)) continue;
      const name = line.product?.name ?? "Item";
      try {
        const result = await completeOrderLinePacking(line.id);
        if (!result.complete) {
          open += 1;
          problems.push(`${name}: ${result.packedQty} of ${line.quantity} packed so far.`);
        }
      } catch (cause) {
        open += 1;
        problems.push(`${name}: ${cause instanceof Error ? cause.message : "not confirmed."}`);
      }
    }
    if (open === 0) {
      try {
        await releaseOrderToPackedReady(order.id);
        toast.success(`${orderName(order)} is packed. Dispatch can start the shipment.`);
      } catch (cause) {
        toast.error(coreErrorText(cause, "The items are packed, but the order could not be moved on."));
      }
    } else {
      toast.warning(`${orderName(order)} is not fully packed yet`, { description: problems.join(" "), duration: 9000 });
    }
    await load();
    setWorking(null);
  };

  const moveToLoading = async (order: QueueOrder) => {
    setWorking(order.id);
    try {
      await clearOrderForDispatch(order.id);
      toast.success(`${orderName(order)} can be loaded.`);
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      toast.error(/clearance/i.test(text)
        ? "Finance has not cleared this shipment yet. It needs the packing list, the final invoice and the balance payment first."
        : coreErrorText(cause, "Could not move the order to loading."));
    }
    await load();
    setWorking(null);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 px-1 py-6" aria-busy="true" aria-label="Loading packing and dispatch">
        <Skeleton className="h-9 w-64 max-w-full" />
        <Skeleton className="h-11 w-full max-w-md rounded-lg" />
        <Skeleton className="h-32 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    );
  }

  const queues: Record<TabKey, QueueOrder[]> = {
    packing: orders.filter((order) => PACKING_STATUSES.includes(order.status)),
    finance: orders.filter((order) => FINANCE_STATUSES.includes(order.status)),
    loading: orders.filter((order) => LOADING_STATUSES.includes(order.status)),
  };
  const tabs = [
    { key: "packing" as const, label: "To pack", icon: PackageCheck, empty: "No orders are in production right now." },
    { key: "finance" as const, label: "Packed", icon: IndianRupee, empty: "No packed orders are waiting for the shipment or for Finance." },
    { key: "loading" as const, label: "Ready to load", icon: Truck, empty: "Finance has not cleared any order for loading." },
  ];
  const active = tabs.find((entry) => entry.key === tab) ?? tabs[0];
  const shown = queues[tab];

  return (
    <div className="mx-auto min-w-0 max-w-5xl space-y-5 px-2 sm:px-0">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-display-h2 text-foreground">{t("Packing & Dispatch")}</h1>
        <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={() => void load()}>
          <RefreshCw className="h-4 w-4" aria-hidden />Refresh
        </Button>
      </header>

      {loadError ? (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="font-semibold text-destructive">Could not load the queue</p>
          <p className="mt-1 break-words text-muted-foreground">{loadError} What you see below may be out of date.</p>
        </div>
      ) : null}

      <div role="tablist" aria-label="Order stage" className="flex flex-wrap gap-2">
        {tabs.map((entry) => (
          <button
            key={entry.key}
            type="button"
            role="tab"
            aria-selected={tab === entry.key}
            onClick={() => { setTab(entry.key); }}
            className={`flex min-h-11 touch-manipulation items-center gap-2 rounded-lg px-4 py-2.5 text-ui-button transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
              tab === entry.key ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"
            }`}
          >
            <entry.icon size={16} aria-hidden />{entry.label} ({queues[entry.key].length})
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-8 text-center" role="status">
          <active.icon className="mx-auto mb-3 h-10 w-10 text-muted-foreground/50" aria-hidden />
          <p className="font-medium text-foreground">{active.empty}</p>
        </div>
      ) : (
        <ul className="space-y-3">
          {shown.map((order) => {
            const packed = order.order_items.filter(isPacked).length;
            return (
              <li key={order.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold text-foreground">{order.company?.business_name ?? "Customer"}</p>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {orderName(order)}
                      {order.requested_dispatch_date ? ` · asked for ${new Date(order.requested_dispatch_date).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` : ""}
                    </p>
                    <ul className="mt-3 space-y-1.5 text-sm">
                      {order.order_items.map((line) => (
                        <li key={line.id} className="flex items-center gap-2">
                          {isPacked(line)
                            ? <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Packed" />
                            : <CircleDashed className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Not packed" />}
                          <span className="min-w-0 flex-1 break-words">{line.product?.name ?? "Item"}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">{Number(line.actual_packed_qty ?? 0)} of {line.quantity}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="flex shrink-0 flex-col gap-2 md:w-56">
                    {tab === "packing" ? (
                      canConfirmPacked ? (
                        <Button type="button" className="min-h-11 w-full" disabled={working !== null} onClick={() => void confirmPacked(order)}>
                          {working === order.id ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Working" /> : "Confirm packed"}
                        </Button>
                      ) : <p className="text-sm text-muted-foreground">Packing or operations confirms this.</p>
                    ) : null}
                    {tab === "packing" && packed < order.order_items.length ? (
                      <p className="text-xs text-muted-foreground">Counts what Ready Goods has accepted for this order.</p>
                    ) : null}
                    {tab !== "packing" && canShip ? (
                      <Button asChild className="min-h-11 w-full">
                        <Link to={`${B2B_DISPATCH_MANAGEMENT_ROUTE}?order=${order.id}`}>{tab === "finance" ? "Pack the shipment" : "Load the cartons"}</Link>
                      </Button>
                    ) : null}
                    {tab === "finance" && canShip ? (
                      <Button type="button" variant="outline" className="min-h-11 w-full" disabled={working !== null} onClick={() => void moveToLoading(order)}>
                        {working === order.id ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Working" /> : "Move to loading"}
                      </Button>
                    ) : null}
                    {tab === "loading" && canShip ? (
                      <Link to={DISPATCH_FINALIZATION_ROUTE} className="text-center text-sm font-medium text-primary underline-offset-2 hover:underline">
                        Close the order after the gate
                      </Link>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default AdminPackingDispatch;

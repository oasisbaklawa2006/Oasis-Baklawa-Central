import { useEffect, useMemo, useState, useRef } from "react";
import { Loader2, Route } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  aggregateDepartmentLines,
  buildTimelineSteps,
  deriveDispatchBucket,
  deriveFinanceVisibility,
  deriveResponsibleDepartment,
  pendingRequisitionQty,
  type OrderTraceInputs,
} from "@/utils/orderTrace";
import { formatSalesOrderLabel } from "@/utils/orderSoLabel";
import { deriveFinanceReleaseState, getFinanceReleaseBlockers } from "@/utils/financeReleaseState";
import { FinanceReleaseChips } from "@/components/admin/FinanceReleaseChips";
import { OperationalTimeline, type OperationalTimelineFilter } from "@/components/admin/OperationalTimeline";
import { OrderAmendmentActionsPanel } from "@/components/admin/OrderAmendmentActionsPanel";
import OrderPriorityOwnerPanel from "@/components/admin/OrderPriorityOwnerPanel";
import { PartialFulfilmentPanel } from "@/components/admin/PartialFulfilmentPanel";
import {
  buildOrderOperationalFeedFromTrace,
  mergeOperationalEventFeeds,
} from "@/lib/operational-events";

interface OrderTraceSheetProps {
  orderId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type TraceOrderRow = Pick<
  OrderTraceInputs,
  "status" | "payment_status" | "advance_paid" | "advance_required" | "sales_order_value"
> & {
  id: string;
  order_number?: string | null;
  created_at?: string | null;
  finance_verified_at?: string | null;
  wamid?: string | null;
};

type TraceItemRow = {
  quantity: number;
  actual_packed_qty: number | null;
  production_status: string | null;
  department: string | null;
  product: {
    name: string;
    department: string | null;
    production_department: string | null;
  } | null;
};

type TraceReqRow = {
  id: string;
  status: string | null;
  target_store: string;
  store_requisition_items: {
    requested_qty: number;
    fulfilled_qty: number | null;
    product_id: string;
    product: { name: string } | null;
  }[];
};

type TraceJobRow = {
  id: string;
  department: string;
  status: string;
  assigned_qty: number;
  produced_qty: number | null;
};

function VisibilityChip({ label, active }: { label: string; active: boolean }) {
  return (
    <span
      className={
        active
          ? "inline-flex items-center rounded border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
          : "inline-flex items-center rounded border border-transparent px-2 py-0.5 text-xs text-muted-foreground opacity-55"
      }
    >
      {label}
    </span>
  );
}

export default function OrderTraceSheet({ orderId, open, onOpenChange }: OrderTraceSheetProps) {
  const [timelineFilter, setTimelineFilter] = useState<OperationalTimelineFilter>("all");
  const [loading, setLoading] = useState(false);
  const [reloadCount, setReloadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<TraceOrderRow | null>(null);
  const [items, setItems] = useState<TraceItemRow[]>([]);
  const [reqs, setReqs] = useState<TraceReqRow[]>([]);
  const [jobs, setJobs] = useState<TraceJobRow[]>([]);
  const shownOrderId = useRef<string | null>(null);

  useEffect(() => {
    if (!open || !orderId) {
      shownOrderId.current = null;
      setOrder(null);
      setItems([]);
      setReqs([]);
      setJobs([]);
      setError(null);
      return;
    }

    let cancelled = false;

    // A reload of the order on screen keeps it there, so a save still in progress in a panel is not lost.
    const reloading = shownOrderId.current === orderId;
    shownOrderId.current = orderId;

    (async () => {
      setError(null);
      if (!reloading) {
        setLoading(true);
        setOrder(null);
        setItems([]);
        setReqs([]);
        setJobs([]);
      }
      try {
        const [orderRes, itemsRes, reqsRes, jobsRes] = await Promise.all([
          supabase
            .from("orders")
            .select(
              "id, order_number, status, payment_status, advance_paid, advance_required, sales_order_value, created_at, finance_verified_at, wamid",
            )
            .eq("id", orderId)
            .maybeSingle(),
          supabase
            .from("order_items")
            .select(
              "quantity, actual_packed_qty, production_status, department, product:products(name, department, production_department)",
            )
            .eq("order_id", orderId),
          supabase
            .from("store_requisitions")
            .select(
              "id, status, target_store, store_requisition_items(requested_qty, fulfilled_qty, product_id, product:products(name))",
            )
            .eq("order_id", orderId),
          supabase
            .from("production_jobs")
            .select("id, department, status, assigned_qty, produced_qty")
            .eq("order_id", orderId),
        ]);

        if (cancelled) return;

        if (orderRes.error) throw orderRes.error;
        if (!orderRes.data) {
          setOrder(null);
          setError("Order not found.");
          return;
        }

        setOrder(orderRes.data as TraceOrderRow);
        setItems((itemsRes.data as TraceItemRow[]) ?? []);
        setReqs((reqsRes.data as TraceReqRow[]) ?? []);
        setJobs((jobsRes.data as TraceJobRow[]) ?? []);

        if (itemsRes.error && process.env.NODE_ENV === "development") {
          console.warn("Order trace: order_items", itemsRes.error);
        }
        if (reqsRes.error && process.env.NODE_ENV === "development") {
          console.warn("Order trace: store_requisitions", reqsRes.error);
        }
        if (jobsRes.error && process.env.NODE_ENV === "development") {
          console.warn("Order trace: production_jobs", jobsRes.error);
        }
      } catch (e: unknown) {
        if (!cancelled) {
          const msg = e instanceof Error ? e.message : "Failed to load order trace";
          setError(msg);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, orderId, reloadCount]);

  useEffect(() => {
    if (open) setTimelineFilter("all");
  }, [orderId, open]);

  const derived = useMemo(() => {
    if (!order) return null;

    const orderInputs: OrderTraceInputs = {
      status: order.status,
      payment_status: order.payment_status,
      advance_paid: order.advance_paid,
      advance_required: order.advance_required,
      sales_order_value: order.sales_order_value,
    };

    const financeDetailed = deriveFinanceReleaseState(orderInputs);
    const blockers = getFinanceReleaseBlockers(orderInputs);

    const finance = deriveFinanceVisibility(orderInputs);
    const dispatchBucket = deriveDispatchBucket(order.status, items);

    const deptAgg = aggregateDepartmentLines(items);
    const reqPending = pendingRequisitionQty(reqs);

    const totalOrdered = items.reduce((s, i) => s + (i.quantity || 0), 0);
    const totalPacked = items.reduce((s, i) => s + (i.actual_packed_qty ?? 0), 0);
    const linesPackedRatio = totalOrdered > 0 ? totalPacked / totalOrdered : 0;

    const terminalJob = new Set(["completed", "cancelled"]);
    const hasOpenProductionJobs = jobs.some((j) => !terminalJob.has((j.status || "").toLowerCase()));

    const responsible = deriveResponsibleDepartment({
      orderStatus: order.status,
      pendingReqUnits: reqPending.pendingUnits,
      jobs,
      linesPackedRatio,
    });

    const timeline = buildTimelineSteps(orderInputs, reqPending.pendingUnits, hasOpenProductionJobs, linesPackedRatio);

    const operationalMergedFeed = mergeOperationalEventFeeds([
      buildOrderOperationalFeedFromTrace({
        orderId: order.id,
        createdAt: order.created_at ?? null,
        financeVerifiedAt: order.finance_verified_at ?? null,
        orderStatus: order.status,
        paymentStatus: order.payment_status,
        finance,
        dispatchBucket,
        pendingReq: reqPending,
        requisitionCount: reqs.length,
        jobs: jobs.map((j) => ({ id: j.id, department: j.department, status: j.status })),
        timelineSteps: timeline,
        totalOrdered,
        totalPacked,
        linkedWamid: order.wamid ?? null,
      }),
    ]);

    return {
      finance,
      financeDetailed,
      releaseBlockers: blockers,
      dispatchBucket,
      deptAgg,
      reqPending,
      totalOrdered,
      totalPacked,
      responsible,
      timeline,
      operationalMergedFeed,
    };
  }, [order, items, reqs, jobs]);

  const headerIdentityOrder =
    order && order.id === orderId ? order : ({ id: orderId } as Pick<TraceOrderRow, "id" | "order_number">);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Route size={18} />
            Order trace
          </SheetTitle>
        </SheetHeader>

        <div className="mt-4 space-y-6 text-sm">
          {orderId && (
            <div className="space-y-1 rounded-md border border-border bg-muted/40 px-3 py-2">
              <p className="font-mono text-sm font-semibold text-foreground">
                {formatSalesOrderLabel(headerIdentityOrder)}
              </p>
              <p className="break-all font-mono text-[11px] text-muted-foreground" title={headerIdentityOrder.id}>
                UUID · {headerIdentityOrder.id}
              </p>
            </div>
          )}

          {loading && (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          )}

          {!loading && error && <p className="text-destructive">{error}</p>}

          {!loading && !error && order && derived && (
            <>
              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Status</h3>
                <p>
                  <span className="rounded border border-border bg-muted px-2 py-1 font-mono text-xs">{order.status}</span>
                </p>
                <p className="text-foreground">
                  <span className="text-muted-foreground">Responsible · </span>
                  {derived.responsible}
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Finance release</h3>
                <FinanceReleaseChips variant="compact" state={derived.financeDetailed} />
                {derived.releaseBlockers.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-destructive">
                    {derived.releaseBlockers.map((b) => (
                      <li key={b.code}>{b.message}</li>
                    ))}
                  </ul>
                )}
                {derived.releaseBlockers.length === 0 && (
                  <p className="text-[11px] text-muted-foreground">
                    No finance blockers on this snapshot (operations / dispatch lanes clear per existing rules).
                  </p>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Dispatch visibility</h3>
                <VisibilityChip label={derived.dispatchBucket} active />
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Order lines</h3>
                <p className="text-muted-foreground">
                  Packed{" "}
                  <span className="font-mono text-foreground">{derived.totalPacked}</span>
                  {" / "}
                  ordered <span className="font-mono text-foreground">{derived.totalOrdered}</span>
                  {" · "}
                  pending{" "}
                  <span className="font-mono text-foreground">{Math.max(0, derived.totalOrdered - derived.totalPacked)}</span>
                </p>
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Department-wise lines
                </h3>
                {derived.deptAgg.length === 0 ? (
                  <p className="text-muted-foreground">No order lines.</p>
                ) : (
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border text-left text-muted-foreground">
                        <th className="py-1.5 pr-2 font-medium">Department</th>
                        <th className="py-1.5 pr-2 font-medium">Lines</th>
                        <th className="py-1.5 pr-2 text-right font-medium">Ordered</th>
                        <th className="py-1.5 pr-2 text-right font-medium">Packed</th>
                        <th className="py-1.5 text-right font-medium">Pending</th>
                      </tr>
                    </thead>
                    <tbody>
                      {derived.deptAgg.map((d) => (
                        <tr key={d.deptKey} className="border-b border-border last:border-0">
                          <td className="py-2 pr-2 align-top">
                            <div className="font-medium text-foreground">{d.deptKey}</div>
                            <div className="mt-0.5 text-muted-foreground">{d.productionSummary}</div>
                          </td>
                          <td className="py-2 pr-2 align-top font-mono">{d.lines}</td>
                          <td className="py-2 pr-2 align-top text-right font-mono">{d.orderedQty}</td>
                          <td className="py-2 pr-2 align-top text-right font-mono">{d.packedQty}</td>
                          <td className="py-2 align-top text-right font-mono">{d.pendingQty}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Store requisitions (pending qty)
                </h3>
                {reqs.length === 0 ? (
                  <p className="text-muted-foreground">No requisitions linked.</p>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      Open lines{" "}
                      <span className="font-mono text-foreground">{derived.reqPending.pendingLines}</span>
                      {" · "}
                      pending units{" "}
                      <span className="font-mono text-foreground">{derived.reqPending.pendingUnits}</span>
                    </p>
                    <ul className="space-y-2 text-xs">
                      {reqs.map((r) => (
                        <li key={r.id} className="rounded border border-border p-2">
                          <div className="flex flex-wrap justify-between gap-1">
                            <span className="font-medium text-foreground">{r.target_store}</span>
                            <span className="text-muted-foreground">{r.status ?? "—"}</span>
                          </div>
                          <ul className="mt-1 space-y-0.5 text-muted-foreground">
                            {(r.store_requisition_items ?? []).map((li, liIdx) => {
                              const pend = Math.max(0, (li.requested_qty || 0) - (li.fulfilled_qty ?? 0));
                              if (pend <= 0) return null;
                              const name = li.product?.name ?? li.product_id.slice(0, 8);
                              return (
                                <li key={`${r.id}-${li.product_id}-${liIdx}`}>
                                  {name}{" "}
                                  <span className="font-mono text-foreground">
                                    −{pend}/{li.requested_qty}
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Stitched operational timeline
                </h3>
                <p className="text-[11px] leading-snug text-muted-foreground">
                  Order trace + communication linkage hints. Timestamps only when sourced from order columns; no live
                  WhatsApp transcript here.
                </p>
                <OperationalTimeline
                  events={derived.operationalMergedFeed}
                  filter={timelineFilter}
                  onFilterChange={setTimelineFilter}
                  ariaLabel="Order stitched operational timeline"
                />
              </section>

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Production jobs</h3>
                {jobs.length === 0 ? (
                  <p className="text-muted-foreground">No production jobs for this order.</p>
                ) : (
                  <ul className="space-y-1 text-xs">
                    {jobs.map((j) => (
                      <li key={j.id} className="flex justify-between gap-2 border-b border-border py-1 last:border-0">
                        <span className="text-foreground">{j.department.replace(/_/g, " ")}</span>
                        <span className="font-mono text-muted-foreground">
                          {j.status} · {j.produced_qty ?? 0}/{j.assigned_qty}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <OrderAmendmentActionsPanel
                orderId={order.id}
                orderNumber={order.order_number}
                onChanged={() => { setReloadCount((count) => count + 1); }}
              />

              <OrderPriorityOwnerPanel key={order.id} orderId={order.id} />

              <PartialFulfilmentPanel key={`${order.id}:${reloadCount}`} orderId={order.id} />

              <section className="space-y-2">
                <h3 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Timeline (hint)</h3>
                <ol className="list-decimal space-y-1 pl-4 text-xs">
                  {derived.timeline.map((step) => (
                    <li
                      key={step.label}
                      className={
                        step.state === "current"
                          ? "font-medium text-foreground marker:text-primary"
                          : step.state === "done"
                            ? "text-muted-foreground"
                            : "text-muted-foreground/70"
                      }
                    >
                      {step.label}
                    </li>
                  ))}
                </ol>
              </section>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

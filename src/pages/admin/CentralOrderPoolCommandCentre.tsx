import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ClipboardList, Inbox, Loader2, PackageCheck, RefreshCw } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  visibleCentralOrderPoolLenses,
  type CentralOrderPoolLens,
} from "@/lib/centralOrderPool/centralOrderPoolAccess";
import {
  EMPTY_CENTRAL_ORDER_POOL_SNAPSHOT,
  centralOrderPoolMetrics,
} from "@/lib/centralOrderPool/centralOrderPoolModel";
import {
  applyCentralOrderPoolSnapshotLoadResult,
  loadCentralOrderPoolSnapshot,
} from "@/lib/centralOrderPool/centralOrderPoolSnapshotLoader";
import { loadPoint74OrderControlFactsBatch } from "@/lib/point74OrderControl";
import type { OrderPriorityOwnerSlaFacts } from "@/lib/order-priority-owner-sla";
import { useAuth } from "@/hooks/useAuth";
import { statusWords } from "@/lib/statusWords";
import { formatSalesOrderLabel } from "@/utils/orderSoLabel";

function lensMetric(
  lens: CentralOrderPoolLens,
  metrics: ReturnType<typeof centralOrderPoolMetrics>,
): number | null {
  switch (lens.key) {
    case "intake":
      return metrics.intakeOpen;
    case "pipeline":
      return metrics.pipelineOpen;
    case "production":
      return metrics.productionOpen;
    case "packing":
      return metrics.packingOpen;
    default:
      return null;
  }
}

export default function CentralOrderPoolCommandCentre() {
  const { role } = useAuth();
  const lenses = useMemo(() => visibleCentralOrderPoolLenses(role), [role]);
  const [snapshot, setSnapshot] = useState(EMPTY_CENTRAL_ORDER_POOL_SNAPSHOT);
  const [priorityFacts, setPriorityFacts] = useState<Map<string, OrderPriorityOwnerSlaFacts>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Until one read succeeds the counts are unknown, not zero.
  const [hasRead, setHasRead] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadCentralOrderPoolSnapshot();
    setSnapshot((previous) => applyCentralOrderPoolSnapshotLoadResult(previous, result));
    setError(result.error);
    if (!result.error) setHasRead(true);
    const orderIds = result.snapshot.recentOrders.map((order) => order.id);
    if (orderIds.length > 0) {
      try {
        const facts = await loadPoint74OrderControlFactsBatch(orderIds);
        setPriorityFacts(facts);
      } catch {
        setPriorityFacts(new Map());
      }
    } else {
      setPriorityFacts(new Map());
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const metrics = useMemo(() => centralOrderPoolMetrics(snapshot), [snapshot]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 pb-24" data-testid="macro-order-pool-surface">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Inbox className="h-6 w-6 text-primary" aria-hidden />
            <h1 className="text-xl font-bold tracking-tight">Central Order Pool</h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Where every order is right now. Open a queue to work on it.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => { void load(); }} disabled={loading}>
          <RefreshCw className={`mr-1 h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </Button>
      </header>

      {error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
            <AlertTriangle className="h-4 w-4" aria-hidden />
            {error}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Metric icon={<Inbox className="h-4 w-4" />} label="New from WhatsApp" value={hasRead ? metrics.intakeOpen : "—"} />
        <Metric icon={<ClipboardList className="h-4 w-4" />} label="To confirm or pay" value={hasRead ? metrics.pipelineOpen : "—"} />
        <Metric icon={<PackageCheck className="h-4 w-4" />} label="In production" value={hasRead ? metrics.productionOpen : "—"} />
        <Metric icon={<PackageCheck className="h-4 w-4" />} label="Packing and dispatch" value={hasRead ? metrics.packingOpen : "—"} />
      </div>

      <section aria-labelledby="cop-lenses-heading" className="space-y-3">
        <div>
          <h2 id="cop-lenses-heading" className="text-sm font-semibold">Queues</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {lenses.map((lens) => {
            const count = hasRead ? lensMetric(lens, metrics) : null;
            return (
              <Card key={lens.key}>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-sm">
                    <span>{lens.label}</span>
                    {count !== null ? (
                      <Badge variant="secondary" className="tabular-nums">
                        {count}
                      </Badge>
                    ) : null}
                  </CardTitle>
                  <CardDescription className="text-xs">{lens.description}</CardDescription>
                </CardHeader>
                <CardContent>
                  <Button asChild size="sm" variant="outline" className="w-full">
                    <Link to={lens.route}>Open</Link>
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {lenses.some((lens) => lens.key === "pipeline" || lens.key === "production" || lens.key === "packing") ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Recent orders</CardTitle>
            <CardDescription className="text-xs">
              The latest orders, with their priority, owner and days left.
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {loading ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Loading recent orders…
              </div>
            ) : snapshot.recentOrders.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">{hasRead ? "No orders yet." : "Orders could not be read. Refresh to try again."}</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Priority</TableHead>
                    <TableHead>Owner</TableHead>
                    <TableHead>Days left</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {snapshot.recentOrders.map((order) => {
                    const facts = priorityFacts.get(order.id);
                    const slaLabel = facts?.sla.daysUntilDue != null
                      ? `${facts.sla.daysUntilDue}d`
                      : "—";
                    const slaTone = facts?.sla.overdue
                      ? "text-destructive"
                      : facts?.sla.daysUntilDue != null && facts.sla.daysUntilDue <= 2
                        ? "text-amber-600"
                        : "text-muted-foreground";
                    return (
                    <TableRow key={order.id}>
                      <TableCell>{formatSalesOrderLabel(order)}</TableCell>
                      <TableCell>{order.company_name ?? "—"}</TableCell>
                      <TableCell className="uppercase text-xs">{facts?.priority.band ?? "—"}</TableCell>
                      <TableCell className="text-xs">{facts?.owner.displayName ?? "—"}</TableCell>
                      <TableCell className={`text-xs tabular-nums ${slaTone}`}>{slaLabel}</TableCell>
                      <TableCell className="text-xs">{statusWords(order.status)}</TableCell>
                      <TableCell className="text-right">
                        <Button asChild size="sm" variant="ghost">
                          <Link to={`/admin/order-management?orderId=${encodeURIComponent(order.id)}`}>Open</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-3 p-4">
        <div className="rounded-md bg-primary/10 p-2 text-primary">{icon}</div>
        <div>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="text-2xl font-semibold tabular-nums">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Boxes, ClipboardList, PackageCheck, RefreshCw, Truck } from "lucide-react";
import { Link } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PhoneCards } from "@/components/admin/PhoneCards";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { loadThreePgsCommandCentreSnapshotSafe, applyThreePgsSnapshotLoadResult } from "@/lib/threePgsSnapshotLoader";
import {
  EMPTY_THREE_PGS_SNAPSHOT,
  THREE_PGS_OPERATOR_QUEUE_ANCHOR,
  receiptDisplayGrn,
  receiptHasFinalisedGrn,
  threePgsCommandCentreMetrics,
  threePgsReadLimitNotice,
} from "./threePgsCommandCentreModel";
import type { Snapshot } from "./threePgsCommandCentreModel";

export default function ThreePgsCommandCentre() {
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY_THREE_PGS_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [skuFilter, setSkuFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    const result = await loadThreePgsCommandCentreSnapshotSafe();
    setSnapshot((previous) => applyThreePgsSnapshotLoadResult(previous, result));
    setError(result.error);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Until a read succeeds the figures are unknown, not zero.
  const unknown = error !== null && snapshot === EMPTY_THREE_PGS_SNAPSHOT;
  const readLimitNotice = threePgsReadLimitNotice(snapshot);
  const metrics = useMemo(() => threePgsCommandCentreMetrics(snapshot), [snapshot]);
  const filteredBalances = useMemo(() => {
    const needle = skuFilter.trim().toLowerCase();
    return needle ? snapshot.balances.filter((row) => row.sku.toLowerCase().includes(needle)) : snapshot.balances;
  }, [snapshot.balances, skuFilter]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Boxes className="h-6 w-6 text-primary" aria-hidden />
            <h1 className="text-xl font-bold tracking-tight">3PGS Command Centre</h1>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Stock, demand, purchasing, assembly hand-over and goods received, in one view.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline"><Link to={`/admin/3pgs-procurement-queue#${THREE_PGS_OPERATOR_QUEUE_ANCHOR}`}>Open operator queue</Link></Button>
          <Button asChild size="sm" variant="outline"><Link to="/admin/inventory-receiving">Open receiving / GRN</Link></Button>
          <Button size="sm" variant="outline" onClick={() => { void load(); }} disabled={loading}>
            <RefreshCw className={`mr-1 h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />Refresh
          </Button>
        </div>
      </header>

      {error ? (
        <Card className="border-destructive/40"><CardContent className="flex items-center gap-2 p-4 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />{error}
        </CardContent></Card>
      ) : null}

      {readLimitNotice ? <p role="status" data-testid="three-pgs-read-limit" className="rounded-md border border-amber-500/50 p-3 text-sm">{readLimitNotice}</p> : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Metric icon={<Boxes className="h-4 w-4" />} label="Available" value={unknown ? null : metrics.available} />
        <Metric icon={<PackageCheck className="h-4 w-4" />} label="Reserved" value={unknown ? null : metrics.reserved} />
        <Metric icon={<AlertTriangle className="h-4 w-4" />} label="Exception qty" value={unknown ? null : metrics.exceptions} />
        <Metric icon={<Truck className="h-4 w-4" />} label="Open procurement" value={unknown ? null : metrics.openProcurement} />
        <Metric icon={<ClipboardList className="h-4 w-4" />} label="Open P&A demand" value={unknown ? null : metrics.openAssembly} />
        <Metric icon={<PackageCheck className="h-4 w-4" />} label="Awaiting GRN" value={unknown ? null : metrics.receiptsAwaitingGrn} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Priority demand</CardTitle><CardDescription className="text-xs">Served in this order: P&amp;A → Outlet → B2B → Internal.</CardDescription></CardHeader>
          <CardContent className="overflow-x-auto"><PhoneCards><Table><TableHeader><TableRow><TableHead>Rank</TableHead><TableHead>Source</TableHead><TableHead>SKU</TableHead><TableHead className="text-right">Outstanding</TableHead></TableRow></TableHeader><TableBody>
            {snapshot.demand.map((row) => <TableRow key={row.demand_id}><TableCell>{row.priority_rank}</TableCell><TableCell className="uppercase">{row.demand_source_type}</TableCell><TableCell>{row.sku}</TableCell><TableCell className="text-right">{fmt(row.outstanding_qty)}</TableCell></TableRow>)}
          </TableBody></Table></PhoneCards></CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Stock position</CardTitle><CardDescription className="text-xs">View only.</CardDescription></CardHeader>
          <CardContent><details><summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">Show</summary>
            <Input className="mb-3 h-8 max-w-xs text-xs" aria-label="Filter by SKU" placeholder="Filter SKU" value={skuFilter} onChange={(event) => { setSkuFilter(event.target.value); }} />
            <div className="overflow-x-auto"><PhoneCards><Table><TableHeader><TableRow><TableHead>SKU</TableHead><TableHead>Location</TableHead><TableHead className="text-right">Available</TableHead><TableHead className="text-right">Reserved</TableHead><TableHead className="text-right">Quarantine</TableHead></TableRow></TableHeader><TableBody>
              {filteredBalances.map((row) => <TableRow key={row.id}><TableCell>{row.sku}</TableCell><TableCell>{row.location_code}</TableCell><TableCell className="text-right">{fmt(row.available_qty)}</TableCell><TableCell className="text-right">{fmt(row.reserved_qty)}</TableCell><TableCell className="text-right">{fmt(row.quarantine_qty)}</TableCell></TableRow>)}
            </TableBody></Table></PhoneCards></div></details></CardContent>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">Procurement requirements</CardTitle></CardHeader><CardContent className="space-y-2">
          {snapshot.procurement.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"><span>{row.requirement_number} · {row.sku} · {fmt(row.fulfilled_qty)} / {fmt(row.shortage_qty)}</span><Badge variant="secondary">{row.status.replace(/_/g, " ")}</Badge></div>)}
          {!loading && !error && snapshot.procurement.length === 0 ? <p className="text-sm text-muted-foreground">No procurement requirements.</p> : null}
        </CardContent></Card>

        <Card><CardHeader className="pb-2"><CardTitle className="text-sm">P&amp;A requirements awaiting 3PGS</CardTitle></CardHeader><CardContent className="space-y-2">
          {snapshot.assembly.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-xs"><span>{row.requirement_number} · {row.sku} · {fmt(row.fulfilled_qty)} / {fmt(row.requested_qty)}</span><Badge variant="secondary">{row.status.replace(/_/g, " ")}</Badge></div>)}
          {!loading && !error && snapshot.assembly.length === 0 ? <p className="text-sm text-muted-foreground">No open P&amp;A requirements.</p> : null}
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Inbound / GRN control</CardTitle><CardDescription className="text-xs">Recent 3PGS receipts with finalisation status taken from their goods receipt notes.</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto"><details><summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">Show</summary><PhoneCards><Table><TableHeader><TableRow><TableHead>Receipt</TableHead><TableHead>Status</TableHead><TableHead>GRN</TableHead><TableHead>Finalised</TableHead></TableRow></TableHeader><TableBody>
          {snapshot.receipts.map((receipt) => {
            const grn = receiptDisplayGrn(receipt.id, snapshot.grns);
            const finalised = receiptHasFinalisedGrn(receipt.id, snapshot.grns);
            return <TableRow key={receipt.id}><TableCell>{receipt.receipt_number}</TableCell><TableCell><Badge variant="outline">{receipt.status.replace(/_/g, " ")}</Badge></TableCell><TableCell>{grn?.grn_number ?? "—"}</TableCell><TableCell>{finalised ? "Yes" : "No"}</TableCell></TableRow>;
          })}
        </TableBody></Table></PhoneCards></details></CardContent>
      </Card>
    </div>
  );
}

function fmt(value: number) {
  return value.toLocaleString("en-IN", { maximumFractionDigits: 3 });
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | null }) {
  return <Card><CardContent className="flex items-center gap-2 p-4"><span className="text-primary">{icon}</span><div><p className="text-xl font-bold">{value === null ? "—" : fmt(value)}</p><p className="text-[11px] text-muted-foreground">{label}</p></div></CardContent></Card>;
}

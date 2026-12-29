import { useEffect, useState, useCallback, useContext, useRef } from "react";
import { DepartmentWall, type WallTone } from "@/components/tv/DepartmentWall";
import { usePackingFloor } from "@/hooks/usePackingFloor";
import { factoryTime, formatQty } from "@/lib/packingFloor/packingFloor";
import { packingRows, type StoreRowTone } from "@/lib/packingFloor/storeWork";
import { storeRoles } from "@/lib/tv/roleActions";
import { supabase } from "@/integrations/supabase/client";
import {
  TvDeviceSessionContext,
  fetchTvRgsStockSnapshot,
  tvProductLabel,
  type TvRpcClient,
} from "@/lib/tvDevice";
import { Package, AlertTriangle, CheckCircle2, Clock, Loader2, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Table, TableHeader, TableHead, TableBody, TableRow, TableCell } from "@/components/ui/table";

const WALL_TONE: Record<StoreRowTone, WallTone> = { ready: "ok", part: "partial", late: "urgent", wait: "idle", plain: "idle" };

interface TVItem {
  id: string;
  order_id: string | null;
  quantity: number;
  actual_packed_qty: number | null;
  production_status: string | null;
  product?: { name: string; sku: string | null } | null;
}

interface LowStockItem {
  id: string;
  name: string;
  sku: string | null;
  computed_stock: number;
}

interface SkuDemand {
  name: string;
  sku: string | null;
  totalNeeded: number;
  totalReady: number;
  orderCount: number;
}

export default function ReadyGoodsTV() {
  const [items, setItems] = useState<TVItem[]>([]);
  const [lowStock, setLowStock] = useState<LowStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());

  // True only under TvDeviceRoute's ACTIVE device branch. A dedicated RGS TV identity is denied order_items/products
  // by RLS and reads only Core's tv_rgs_stock_snapshot(); order demand is not available to a device session.
  const deviceSession = useContext(TvDeviceSessionContext);

  const packing = usePackingFloor();

  // Only the newest refresh may update the board: an older response that finishes late must not clear a newer error or
  // replace newer stock data (the board would then read as healthy while the latest snapshot failed).
  const latestRequest = useRef(0);

  const fetchData = useCallback(async () => {
    const requestId = ++latestRequest.current;
    const isLatest = () => requestId === latestRequest.current;
    if (deviceSession) {
      try {
        const balances = await fetchTvRgsStockSnapshot(supabase as unknown as TvRpcClient);
        if (!isLatest()) return;
        setDeviceError(null);
        setItems([]);
        setLowStock(
          balances
            .filter((b) => (b.available_qty ?? 0) < 10)
            .map((b) => ({
              id: b.product_id,
              name: tvProductLabel(b.product_id, b.sku),
              sku: b.sku ?? null,
              computed_stock: b.available_qty ?? 0,
            })),
        );
      } catch (snapshotError) {
        if (!isLatest()) return;
        console.error("TV device stock snapshot error:", snapshotError);
        // Never show an empty board as "all good" when the snapshot could not be read.
        setItems([]);
        setLowStock([]);
        setDeviceError(snapshotError instanceof Error ? snapshotError.message : "Stock snapshot unavailable");
      }
      setLoading(false);
      return;
    }
    const { data: orderItems } = await supabase
      .from("order_items")
      .select("id, order_id, quantity, actual_packed_qty, production_status, product:products(name, sku)")
      .in("department", ["Ready Goods", "Packing & Assembly", "Baklava", "Sweets", "Nuts", "Arabic", "Chocolate", "Bakery",
        "ARABIC_SWEETS", "CHOCOLATES_CONFECTIONERY", "FUSION_SWEETS", "SEASONED_NUTS_MIXES", "BAKERY"])
      .neq("department", "3PCS")
      .in("production_status", ["pending", "in_progress", "partial_ready", "completed"])
      .order("production_status", { ascending: true });
    if (!isLatest()) return;
    setItems((orderItems ?? []) as TVItem[]);

    // Governed stock-on-hand (inventory_stock_balances), not the legacy
    // factory_inventory table -- the same premature-posting table the RGS
    // acceptance rework (oasis-supabase-core#83) moved this board's data of
    // record away from.
    type StockBalanceRow = { product_id: string; available_qty: number; product: { name: string; sku: string | null } | null };
    const balancesDb = supabase as unknown as { from: (relation: string) => { select: (columns: string) => { eq: (col: string, val: string) => { lt: (col: string, val: number) => Promise<{ data: StockBalanceRow[] | null }> } } } };
    const { data: invData } = await balancesDb
      .from("inventory_stock_balances")
      .select("product_id, available_qty, product:products(name, sku)")
      .eq("location_code", "FINISHED_GOODS")
      .lt("available_qty", 10);
    if (!isLatest()) return;
    setLowStock((invData ?? []).map((i) => ({
      id: i.product_id,
      name: i.product?.name || "?",
      sku: i.product?.sku || null,
      computed_stock: i.available_qty || 0,
    })));

    setLoading(false);
  }, [deviceSession]);

  useEffect(() => { void fetchData(); }, [fetchData]);
  useEffect(() => {
    const interval = setInterval(() => { void fetchData(); setNow(new Date()); }, 30000);
    return () => { clearInterval(interval); };
  }, [fetchData]);

  const readyItems = items.filter(i => i.production_status === "completed");
  const partialItems = items.filter(i => i.production_status === "partial_ready");
  const pendingItems = items.filter(i => i.production_status === "pending" || i.production_status === "in_progress");

  // SKU-wise demand summary across all active (non-completed) items
  const skuDemandMap: Record<string, SkuDemand> = {};
  items.forEach(item => {
    const key = item.product?.sku || item.product?.name || item.id;
    if (!skuDemandMap[key]) {
      skuDemandMap[key] = { name: item.product?.name || "Unknown", sku: item.product?.sku || null, totalNeeded: 0, totalReady: 0, orderCount: 0 };
    }
    skuDemandMap[key].totalNeeded += item.quantity;
    skuDemandMap[key].totalReady += item.actual_packed_qty || 0;
    skuDemandMap[key].orderCount += 1;
  });
  const skuDemand = Object.values(skuDemandMap).sort((a, b) => (b.totalNeeded - b.totalReady) - (a.totalNeeded - a.totalReady));

  if (loading) return <div className="appverse-shell min-h-screen bg-ops-espresso flex items-center justify-center"><Loader2 className="animate-spin text-ops-gold-highlight" size={56} /></div>;

  if (deviceSession && deviceError) {
    return (
      <div className="appverse-shell min-h-screen bg-ops-espresso text-ops-inverse flex flex-col items-center justify-center gap-4" data-testid="rgs-tv-device-error">
        <AlertTriangle size={56} className="text-ops-copperwood" />
        <p className="font-ui text-4xl font-semibold">Could not load the Ready Goods stock snapshot</p>
        <p className="font-ui text-xl text-ops-inverse/70">{deviceError}</p>
      </div>
    );
  }

  // With Core's packing board released, both a staff and a device session see what Packing is waiting for.
  if (packing.board) {
    const waiting = packingRows(packing.board, "RGS", packing.now);
    const late = waiting.filter((r) => r.tone === "late");
    return (
      <DepartmentWall
        title="RGS: Ready Goods Store"
        roles={storeRoles(waiting)}
        subtitle="Ready stock, picking and issue to Packing"
        clock={factoryTime(now)}
        updated={packing.error ? "Not updating" : "Live"}
        stale={!!packing.error}
        alert={packing.error ? `${packing.error} Showing the last update.` : late.length ? `${late.map((r) => r.reference).join(", ")} waiting on Ready Goods` : ""}
        cardsTitle="Pickup queue"
        cards={waiting.map((row) => ({
          key: row.key, tone: WALL_TONE[row.tone], badge: row.today ? "Today" : row.tone === "late" ? "Late" : row.tone === "ready" ? "Ready" : row.tone === "part" ? "Partial" : "Waiting",
          title: `P&A pickup • ${row.reference}`, item: row.item ?? "", note: `${row.status} • ${row.availability}`, aside: row.dispatch ? `Dispatch ${row.dispatch}` : "No dispatch date",
        }))}
        empty={<p className="text-[30px] font-semibold">Packing is not waiting for anything from Ready Goods.</p>}
        tableTitle="Low stock (fewer than 10 left)"
        columns={["PRODUCT", "LEFT"]}
        rows={[...lowStock].sort((a, b) => a.computed_stock - b.computed_stock).map((item) => ({ key: item.id, cells: [item.name, formatQty(item.computed_stock)], alert: false }))}
        factsTitle="Store status"
        facts={[
          { tone: "ok", text: `Ready for pick-up: ${waiting.filter((r) => r.tone === "ready").length}` },
          { tone: late.length ? "urgent" : "ok", text: late.length ? `Late or not available: ${late.length}` : "Nothing is late" },
          { tone: lowStock.length ? "partial" : "ok", text: lowStock.length ? `Low in stock: ${lowStock.length}` : "No product is low" },
        ]}
        footer="Ready Goods accepts the quantity, stock updates, goods are picked and issued, and the receiver confirms."
      />
    );
  }

  const Column = ({ title, icon: Icon, items: colItems, color, blink }: { title: string; icon: LucideIcon; items: TVItem[]; color: string; blink?: boolean }) => (
    <div className="flex flex-col h-full">
      <div className={`px-5 py-4 ${color} flex items-center gap-2 rounded-t-xl`}>
        <Icon size={28} />
        <span className="font-ui text-2xl font-semibold uppercase tracking-wider">{title}</span>
        <Badge className="ml-auto bg-ops-inverse/20 text-ops-inverse font-ui tabular-nums text-xl px-3">{colItems.length}</Badge>
      </div>
      <div className="flex-1 overflow-y-auto overflow-x-hidden space-y-2 p-2 bg-ops-espresso/40 rounded-b-xl">
        {colItems.length === 0 && <p className="text-center text-ops-inverse/30 font-ui text-xl py-8">Empty</p>}
        {colItems.map(item => {
          const pct = item.quantity > 0 ? Math.round(((item.actual_packed_qty || 0) / item.quantity) * 100) : 0;
          return (
            <div key={item.id} className={`bg-ops-inverse/10 rounded-xl p-4 border border-ops-inverse/10 ${blink ? "animate-pulse" : ""}`}>
              <p className="font-ui text-ops-inverse text-xl font-semibold truncate overflow-hidden">{item.product?.name || "Unknown"}</p>
              <div className="flex justify-between mt-1">
                <span className="font-ui text-ops-inverse/60 text-base">SKU: {item.product?.sku || "N/A"}</span>
                <span className="font-ui tabular-nums text-ops-inverse text-xl font-semibold">{item.actual_packed_qty ?? 0}/{item.quantity}</span>
              </div>
              <Progress value={pct} className="h-2 mt-2" />
              <p className="font-ui tabular-nums text-ops-inverse/40 text-sm mt-1">SO#{item.order_id?.slice(0, 8).toUpperCase()}</p>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="appverse-shell min-h-screen bg-ops-espresso text-ops-inverse p-5">
      <div className="flex items-center justify-between mb-5">
        <h1 className="font-ui text-4xl font-semibold tracking-tight">📦 RGS LIVE BOARD</h1>
        <span className="font-ui tabular-nums text-ops-inverse/50 text-2xl">{now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
      </div>

      {packing.error && !packing.notReleased && (
        <p role="alert" className="mb-4 rounded-xl bg-ops-gold-highlight px-5 py-3 font-ui text-xl font-semibold text-ops-espresso">The packing pick-up queue is not available. {packing.error} Trying again.</p>
      )}

      {/* TOP: 3+1 Column Board */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 h-auto xl:h-[45vh] overflow-hidden">
        {deviceSession ? (
          // A device identity cannot read order demand (RLS), so these panels would read "Empty" / "0 SKUs" for data that
          // simply is not available here. Say so instead of presenting it as zero demand.
          <div
            className="md:col-span-1 xl:col-span-3 flex flex-col items-center justify-center gap-2 rounded-xl border border-ops-inverse/10 bg-ops-inverse/5 p-7 text-center"
            data-testid="rgs-tv-demand-unavailable"
          >
            <Package size={40} className="text-ops-inverse/40" />
            <p className="font-ui text-2xl font-semibold">Order demand is not available on this display</p>
            <p className="font-ui text-base text-ops-inverse/50">
              This screen shows finished-goods stock only. Ready, partial and pending orders and the SKU demand summary need a staff view.
            </p>
          </div>
        ) : (
          <>
            <Column title="Ready for Dispatch" icon={CheckCircle2} items={readyItems} color="bg-ops-olive-leaf" blink />
            <Column title="Partial Orders" icon={Package} items={partialItems} color="bg-ops-sunlit-clay text-ops-espresso" />
            <Column title="Pending Production" icon={Clock} items={pendingItems} color="bg-ops-copperwood" />
          </>
        )}

        {/* LOW STOCK ALERTS */}
        <div className="flex flex-col h-full">
          <div className="px-5 py-4 bg-ops-copperwood flex items-center gap-2 rounded-t-xl">
            <AlertTriangle size={28} />
            <span className="font-ui text-2xl font-semibold uppercase tracking-wider">Low Stock</span>
            <Badge className="ml-auto bg-ops-inverse/20 text-ops-inverse font-ui tabular-nums text-xl px-3">{lowStock.length}</Badge>
          </div>
          <div className="flex-1 overflow-y-auto space-y-2 p-2 bg-ops-espresso/40 rounded-b-xl">
            {lowStock.length === 0 && <p className="text-center text-ops-inverse/30 font-ui text-xl py-8">All OK</p>}
            {lowStock.map(item => (
              <div key={item.id} className="bg-ops-copperwood/25 rounded-xl p-4 border border-ops-copperwood/40 animate-pulse">
                <p className="font-ui text-ops-inverse text-xl font-semibold truncate">{item.name}</p>
                <div className="flex justify-between mt-1">
                  <span className="font-ui text-ops-inverse/60 text-base">SKU: {item.sku || "N/A"}</span>
                  <span className="font-ui tabular-nums text-ops-sunlit-clay text-2xl font-semibold">{item.computed_stock} left</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* BOTTOM: SKU-wise Demand Summary Table (staff only; a device session cannot read order demand) */}
      {!deviceSession && (
      <div className="mt-5 bg-ops-inverse/5 rounded-xl border border-ops-inverse/10 overflow-hidden">
        <div className="px-5 py-4 bg-ops-secondary-ink flex items-center gap-2 border-b border-ops-champagne/40">
          <Package size={24} />
          <span className="font-ui text-xl font-semibold uppercase tracking-wider">SKU-Wise Demand Summary</span>
          <Badge className="ml-auto bg-ops-inverse/20 text-ops-inverse font-ui tabular-nums px-3">{skuDemand.length} SKUs</Badge>
        </div>
        <div className="max-h-[30vh] overflow-y-auto">
          <table className="w-full text-left">
            <thead className="sticky top-0 bg-ops-espresso/80">
              <tr className="border-b border-ops-inverse/10">
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60">Product</th>
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60">SKU</th>
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60 text-right">Total Needed</th>
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60 text-right">Ready</th>
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60 text-right">Gap</th>
                <th className="px-5 py-3 font-ui text-base font-semibold text-ops-inverse/60 text-right">Orders</th>
              </tr>
            </thead>
            <tbody>
              {skuDemand.map(s => {
                const gap = s.totalNeeded - s.totalReady;
                return (
                  <tr key={s.sku || s.name} className="border-b border-ops-inverse/5 hover:bg-ops-inverse/5">
                    <td className="px-5 py-3 font-ui text-ops-inverse text-lg font-semibold">{s.name}</td>
                    <td className="px-5 py-3 font-ui text-ops-inverse/50 text-base">{s.sku || "N/A"}</td>
                    <td className="px-5 py-3 font-ui tabular-nums text-ops-inverse text-lg font-semibold text-right">{s.totalNeeded}</td>
                    <td className="px-5 py-3 font-ui tabular-nums text-ops-inverse text-lg font-semibold text-right">{s.totalReady}</td>
                    <td className={`px-5 py-3 font-ui tabular-nums text-lg font-semibold text-right ${gap > 0 ? "text-ops-copperwood" : "text-ops-gold-highlight"}`}>{gap}</td>
                    <td className="px-5 py-3 font-ui text-ops-inverse/50 text-base text-right">{s.orderCount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
}

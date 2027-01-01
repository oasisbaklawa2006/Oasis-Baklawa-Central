import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import {
  groupReadyGoodsByStore,
  matchOutletDisplayName,
  normalizeReadyGoodsRows,
  type ReadyGoodsVisibilityRow,
} from "@/lib/inventory/readyGoodsVisibility";
import { DEFAULT_RETAIL_OUTLETS } from "@/lib/operational-events/storeFeed";

const NO_STORE = "No store set";

type InventoryRow = {
  quantity: number | null;
  last_updated: string | null;
  product: { id: string; name: string; sku: string | null; default_store: string | null } | null;
};

/** View only: factory ready goods, grouped by the store each product is usually sold through. */
export default function StoreCoordination() {
  const [rows, setRows] = useState<ReadyGoodsVisibilityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("factory_inventory")
      .select("quantity, last_updated, product_id, product:products ( id, name, sku, default_store )");
    setLoading(false);
    setFailed(Boolean(error));
    if (error) {
      setRows([]);
      return;
    }
    const outletNames = DEFAULT_RETAIL_OUTLETS.map((outlet) => outlet.name);
    setRows(
      normalizeReadyGoodsRows(
        ((data ?? []) as InventoryRow[]).flatMap((row) =>
          row.product
            ? [{
                productId: row.product.id,
                productName: row.product.name,
                sku: row.product.sku,
                outletLabel: matchOutletDisplayName(row.product.default_store, outletNames) ?? NO_STORE,
                quantity: row.quantity,
                source: "factory_inventory" as const,
                lastUpdatedAt: row.last_updated,
              }]
            : [],
        ),
      ),
    );
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const byStore = useMemo(() => [...groupReadyGoodsByStore(rows)], [rows]);

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-center gap-2">
          <Store className="h-7 w-7 text-primary" aria-hidden />
          <h1 className="text-xl font-bold tracking-tight">Store coordination</h1>
        </div>
        <Button type="button" variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </Button>
      </header>

      <p className="text-sm text-muted-foreground">
        Ready goods counted at the factory, not the stock on a shop shelf. Check with the store before promising an item.
        Full stock is in{" "}
        <Link to="/admin/ready-goods" className="underline">
          Ready Goods
        </Link>
        .
      </p>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading stock…</p>
      ) : failed ? (
        <p role="alert" className="text-sm text-destructive">Stock could not be loaded. Try Refresh.</p>
      ) : byStore.length === 0 ? (
        <p className="text-sm text-muted-foreground">No ready goods are counted yet.</p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {byStore.map(([storeName, items]) => (
            <Card key={storeName}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{storeName}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="max-h-80 divide-y divide-border overflow-y-auto text-sm">
                  {items.map((item) => (
                    <li key={item.productId} className="flex justify-between gap-3 py-1.5">
                      <span>{item.productName}</span>
                      <span className="shrink-0 tabular-nums">
                        {item.quantityKnown && item.quantity != null ? item.quantity : "not counted"}
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

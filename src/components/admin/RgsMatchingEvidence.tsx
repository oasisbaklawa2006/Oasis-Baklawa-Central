import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import { rgsPullOrderMatching, type Evidence, type RgsMatchLine } from "@/lib/core-contracts/floorEvidenceContract";

interface Props {
  orderId: string;
  /** Changing identity re-reads Core; the parent passes its order context so refreshes and writes re-check matching. */
  reloadKey?: unknown;
  /** Test seam only. */
  client?: CoreRpcClient;
}

const fmt = (v: number | null) => (v === null ? "—" : v.toLocaleString("en-IN"));

/**
 * Read-only RGS inventory-vs-pull-order matching from Core (rgs_pull_order_matching_v1, Core PR #680).
 * It writes nothing and does not touch reservation custody: the existing reservation RPCs keep every write authority.
 * Missing evidence is shown as such, never as zero stock.
 */
export function RgsMatchingEvidence({ orderId, reloadKey, client }: Props) {
  const [state, setState] = useState<"loading" | Evidence<RgsMatchLine[]>>("loading");

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    void rgsPullOrderMatching(client ?? defaultCoreRpcClient(), orderId).then((result) => {
      if (!cancelled) setState(result);
    });
    return () => {
      cancelled = true;
    };
  }, [orderId, client, reloadKey]);

  return (
    <Card data-testid="rgs-matching-evidence">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Core matching: Finished Goods vs this order (read-only)</CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {state === "loading" ? (
          <p className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Checking Core…
          </p>
        ) : state.status === "failed" ? (
          <p className="text-muted-foreground" data-testid="rgs-matching-unavailable">
            {state.failure === "unavailable"
              ? "Core's matching contract is not deployed here yet. No matching is shown."
              : "Matching could not be read. Nothing is inferred."}
          </p>
        ) : state.status === "not_evidenced" ? (
          <p className="text-muted-foreground" data-testid="rgs-matching-empty">
            Core returned no matching evidence for this order (no Finished Goods reservation, or your role cannot read it).
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-muted-foreground">
                <th className="py-1 pr-2 font-medium">SKU</th>
                <th className="py-1 pr-2 font-medium">Available</th>
                <th className="py-1 pr-2 font-medium">Allocated</th>
                <th className="py-1 pr-2 font-medium">Short</th>
                <th className="py-1 font-medium">Received</th>
              </tr>
            </thead>
            <tbody>
              {state.value.map((line) => (
                <tr key={line.reservationId} className="border-t">
                  <td className="py-1 pr-2">{line.sku}</td>
                  <td className="py-1 pr-2 tabular-nums">{fmt(line.available)}</td>
                  <td className="py-1 pr-2 tabular-nums">{fmt(line.allocated)}</td>
                  <td className={`py-1 pr-2 tabular-nums ${line.short && line.short > 0 ? "font-semibold text-destructive" : ""}`}>{fmt(line.short)}</td>
                  <td className="py-1 tabular-nums">{fmt(line.received)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}

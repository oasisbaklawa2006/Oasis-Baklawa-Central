import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Boxes, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  loadThreePgsCommandCentreSnapshotSafe,
  applyThreePgsSnapshotLoadResult,
  type ThreePgsSnapshotLoadResult,
} from "@/lib/threePgsSnapshotLoader";
import { buildThreePgsTvLanes } from "@/lib/threePgsSatelliteModel";
import { EMPTY_THREE_PGS_SNAPSHOT } from "./threePgsCommandCentreModel";

const REFRESH_MS = 30000;
/** Upper bound for one governed snapshot read; shorter than the refresh interval so a hung read cannot freeze the wall. */
const LOAD_DEADLINE_MS = 20_000;

export default function ThreePgsTV() {
  const [snapshot, setSnapshot] = useState(EMPTY_THREE_PGS_SNAPSHOT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());

  // One read at a time. A read that never settles is abandoned at the deadline (the last good snapshot stays on
  // screen with a visible "Stale / error" state) and its late answer is discarded, so it can neither stack up
  // behind later polls nor overwrite fresher data.
  const active = useRef<{ cancelled: boolean } | null>(null);

  const load = useCallback(async () => {
    if (active.current) return;
    const cycle = { cancelled: false };
    active.current = cycle;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        loadThreePgsCommandCentreSnapshotSafe(),
        new Promise<ThreePgsSnapshotLoadResult>((resolve) => {
          timer = setTimeout(() => {
            resolve({ snapshot: null, error: "Governed 3PGS read timed out; showing the last update." });
          }, LOAD_DEADLINE_MS);
        }),
      ]);
      if (cycle.cancelled) return;
      setSnapshot((previous) => applyThreePgsSnapshotLoadResult(previous, result));
      setError(result.error);
      setLoading(false);
    } finally {
      clearTimeout(timer);
      if (active.current === cycle) active.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      if (active.current) active.current.cancelled = true;
      active.current = null;
    },
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const interval = setInterval(() => {
      void load();
      setNow(new Date());
    }, REFRESH_MS);
    return () => {
      clearInterval(interval);
    };
  }, [load]);

  const lanes = useMemo(() => buildThreePgsTvLanes(snapshot), [snapshot]);
  const topDemand = snapshot.demand.slice(0, 8);

  return (
    <div className="min-h-screen bg-slate-950 p-6 text-white" data-testid="three-pgs-tv">
      <header className="mb-6 flex items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <Boxes className="h-8 w-8 text-amber-300" aria-hidden />
          <div>
            <h1 className="text-3xl font-bold tracking-tight">3PGS Store Wall</h1>
            <p className="text-sm text-white/70">Read-only governed stock, demand and inbound status</p>
          </div>
        </div>
        <div className="text-right text-sm text-white/70">
          <p>{now.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</p>
          <p>{error ? "Stale / error" : loading ? "Refreshing" : "Live"}</p>
        </div>
      </header>

      {error ? (
        <div className="mb-6 flex items-center gap-2 rounded-xl border border-red-400/40 bg-red-950/40 p-4 text-red-100">
          <AlertTriangle className="h-5 w-5" aria-hidden />
          {error}
        </div>
      ) : null}

      {loading && snapshot.demand.length === 0 ? (
        <div className="flex items-center gap-2 text-white/70">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          Loading governed 3PGS truth...
        </div>
      ) : (
        <>
          <div className="mb-8 grid gap-4 md:grid-cols-3 xl:grid-cols-6">
            {lanes.map((lane) => (
              <div key={lane.key} className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <p className="text-4xl font-bold tabular-nums">{lane.value.toLocaleString("en-IN")}</p>
                <p className="mt-2 text-sm uppercase tracking-wide text-white/70">{lane.label}</p>
              </div>
            ))}
          </div>

          <section>
            <h2 className="mb-4 text-xl font-semibold">Top priority demand</h2>
            <div className="grid gap-3 xl:grid-cols-2">
              {topDemand.map((row) => (
                <div key={row.demand_id} className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 p-4">
                  <div>
                    <p className="text-2xl font-semibold">{row.sku}</p>
                    <p className="text-sm text-white/70">{row.demand_reference}</p>
                  </div>
                  <div className="text-right">
                    <Badge className="mb-2 bg-amber-400 text-slate-950">#{row.priority_rank}</Badge>
                    <p className="text-3xl font-bold tabular-nums">{row.outstanding_qty}</p>
                    <p className="text-xs uppercase text-white/70">{row.demand_source_type}</p>
                  </div>
                </div>
              ))}
              {topDemand.length === 0 ? (
                <p className="text-white/70">No outstanding governed demand.</p>
              ) : null}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Boxes, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { loadThreePgsCommandCentreSnapshotSafe, type ThreePgsSnapshotLoadResult } from "@/lib/threePgsSnapshotLoader";
import { buildThreePgsTvLanes } from "@/lib/threePgsSatelliteModel";
import { threePgsReadLimitNotice, type Snapshot } from "./threePgsCommandCentreModel";

const REFRESH_MS = 30000;
/** Upper bound for one governed snapshot read; shorter than the refresh interval so a hung read cannot freeze the wall. */
const LOAD_DEADLINE_MS = 20_000;

type Cycle = { cancelled: boolean; controller: AbortController };

export default function ThreePgsTV() {
  // null = no authoritative snapshot has been read yet. This is NOT the same as a successful empty snapshot.
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [lastSuccessAt, setLastSuccessAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(new Date());

  // One read at a time. A read that never settles is abandoned at the deadline: its transport is aborted (and it
  // cannot start the dependent GRN stage), the last good snapshot stays on screen with a visible stale/error state,
  // and a late answer is discarded, so reads can neither accumulate nor overwrite fresher data.
  const active = useRef<Cycle | null>(null);

  const load = useCallback(async () => {
    if (active.current) return;
    const cycle: Cycle = { cancelled: false, controller: new AbortController() };
    active.current = cycle;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        loadThreePgsCommandCentreSnapshotSafe(cycle.controller.signal),
        new Promise<ThreePgsSnapshotLoadResult>((resolve) => {
          timer = setTimeout(() => {
            cycle.controller.abort();
            resolve({ snapshot: null, error: "Governed 3PGS read timed out." });
          }, LOAD_DEADLINE_MS);
        }),
      ]);
      if (cycle.cancelled) return;
      if (result.snapshot) {
        setSnapshot(result.snapshot);
        setLastSuccessAt(new Date());
      }
      setError(result.error);
      setLoading(false);
    } finally {
      clearTimeout(timer);
      if (active.current === cycle) active.current = null;
    }
  }, []);

  useEffect(
    () => () => {
      const cycle = active.current;
      if (cycle) {
        cycle.cancelled = true;
        cycle.controller.abort();
      }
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

  const lanes = useMemo(() => (snapshot ? buildThreePgsTvLanes(snapshot) : []), [snapshot]);
  const readLimitNotice = snapshot ? threePgsReadLimitNotice(snapshot) : null;
  const topDemand = snapshot ? snapshot.demand.slice(0, 8) : [];
  // Three distinct states: still loading, unavailable (no authoritative snapshot yet), and data (possibly stale).
  const unavailable = snapshot === null && !loading;
  const status = snapshot === null ? (unavailable ? "Unavailable" : "Loading") : error ? "Stale / error" : loading ? "Refreshing" : readLimitNotice ? "Live / bounded" : "Live";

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
          <p>{status}</p>
          {lastSuccessAt ? (
            <p data-testid="three-pgs-last-success">Last successful update {lastSuccessAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</p>
          ) : null}
        </div>
      </header>

      {error ? (
        <div role="alert" className="mb-6 flex items-center gap-2 rounded-xl border border-red-400/40 bg-red-950/40 p-4 text-red-100">
          <AlertTriangle className="h-5 w-5" aria-hidden />
          {error}
        </div>
      ) : null}

      {snapshot === null ? (
        unavailable ? (
          <p role="status" className="text-xl text-white/80" data-testid="three-pgs-unavailable">
            3PGS data is unavailable: no authoritative snapshot has been loaded yet. Quantities are not shown. Retrying automatically.
          </p>
        ) : (
          <div className="flex items-center gap-2 text-white/70">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            Loading governed 3PGS truth...
          </div>
        )
      ) : (
        <>
          {readLimitNotice ? <p role="status" data-testid="three-pgs-read-limit" className="mb-4 rounded-xl border border-amber-400/50 p-4 text-amber-100">{readLimitNotice}</p> : null}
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
                <p className="text-white/70">{readLimitNotice ? "No demand in the returned subset; additional items may exist." : "No outstanding governed demand."}</p>
              ) : null}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

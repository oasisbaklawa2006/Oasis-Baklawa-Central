import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { TvStage } from "@/components/packing/TvStage";
import { StoreWall, StoreWallCard } from "@/components/stores/StoreWall";
import { usePackingFloor } from "@/hooks/usePackingFloor";
import { WALL } from "@/lib/tv/wallTheme";
import { factoryDay, factoryTime, formatQty } from "@/lib/packingFloor/packingFloor";
import { demandRows, expectedArrivals, packingRows } from "@/lib/packingFloor/storeWork";
import { loadThreePgsCommandCentreSnapshotSafe, type ThreePgsSnapshotLoadResult } from "@/lib/threePgsSnapshotLoader";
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

  const packing = usePackingFloor();
  const readLimitNotice = snapshot ? threePgsReadLimitNotice(snapshot) : null;
  // Three distinct states: still loading, unavailable (no authoritative snapshot yet), and data (possibly stale).
  const unavailable = snapshot === null && !loading;
  const status = snapshot === null ? (unavailable ? "Unavailable" : "Loading") : error ? "Stale / error" : loading ? "Refreshing" : readLimitNotice ? "Live / bounded" : "Live";
  const rows = useMemo(
    () => (snapshot ? [...(packing.board ? packingRows(packing.board, "3PGS", packing.now) : []), ...demandRows(snapshot)] : []),
    [snapshot, packing.board, packing.now],
  );
  const arrivals = useMemo(() => (snapshot ? expectedArrivals(snapshot, now.getTime()) : []), [snapshot, now]);

  const alert = error ? (
    <div role="alert" className="flex shrink-0 items-center gap-2 rounded-lg bg-[#FFC04D] px-5 py-2 text-[20px] font-semibold text-black">
      <AlertTriangle className="h-6 w-6" aria-hidden />
      {error}
    </div>
  ) : null;

  if (snapshot === null) {
    return (
      <TvStage className="items-center justify-center gap-6 p-10 text-center text-white" style={{ background: WALL.shell }}>
        <h1 className="text-[40px] font-semibold" style={{ fontFamily: "inherit" }}>3PGS store</h1>
        <p className="text-[22px]">{status}</p>
        {alert}
        {unavailable ? (
          <p role="status" className="text-[28px]" data-testid="three-pgs-unavailable">
            3PGS data is unavailable: no authoritative snapshot has been loaded yet. Quantities are not shown. Retrying automatically.
          </p>
        ) : <p className="text-[28px]">Loading orders and stock</p>}
      </TvStage>
    );
  }

  return (
    <div data-testid="three-pgs-tv">
      <StoreWall
        title="3PGS: today's orders and dispatches"
        clock={now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}
        meta={<>
          <p>{status}</p>
          {lastSuccessAt ? <p data-testid="three-pgs-last-success">Last successful update {lastSuccessAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit" })}</p> : null}
        </>}
        notice={<>
          {alert}
          {readLimitNotice ? <p role="status" data-testid="three-pgs-read-limit" className="shrink-0 rounded-lg bg-[#FFE3AE] px-5 py-2 text-[20px] text-black">{readLimitNotice}</p> : null}
          {packing.error ? <p className="shrink-0 rounded-lg bg-[#FFE3AE] px-5 py-2 text-[20px] text-black">Packing requests: {packing.error}{packing.board ? " Showing the last update." : ""}</p> : null}
        </>}
        rows={rows}
        empty="No orders need third-party goods right now."
        sideTitle="Stock expected"
        sideNote="Open purchases, late ones first"
        side={arrivals.length ? arrivals.slice(0, 6).map((a) => (
          <StoreWallCard key={a.key} title={a.sku} tone={a.tone} status={a.status}
            line={`${formatQty(a.quantity)}, ${a.expectedAt ? `${factoryDay(a.expectedAt)} ${factoryTime(a.expectedAt)}` : "no date"}`}
            note={a.affects ? `affects ${a.affects} ${a.affects === 1 ? "order" : "orders"}` : undefined} />
        )) : <p className="text-[20px]">No open purchases.</p>}
      />
    </div>
  );
}

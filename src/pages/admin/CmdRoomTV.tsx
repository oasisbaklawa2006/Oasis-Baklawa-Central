import { useCallback, useEffect, useState } from "react";
import { TvStage } from "@/components/packing/TvStage";
import { WallHeader } from "@/components/tv/WallHeader";
import { usePackingFloor } from "@/hooks/usePackingFloor";
import { supabase } from "@/integrations/supabase/client";
import { factoryDay, factoryTime, SOURCE_KEYS, SOURCES } from "@/lib/packingFloor/packingFloor";
import { cmdSummary, departmentLines, CMD_OPEN_STATUSES, type JobRow } from "@/lib/tv/cmdRoom";
import { withTvTimeout } from "@/lib/tvDevice";
import { WALL, WALL_STATUS } from "@/lib/tv/wallTheme";

const JOBS_POLL_MS = 30_000;
const PAGE_MS = 15_000;

/** Today's production jobs: everything still open, and what was finished since yesterday. */
function useJobs() {
  const [jobs, setJobs] = useState<JobRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const since = new Date(Date.now() - 36 * 3_600_000).toISOString();
      const { data, error } = await withTvTimeout(() =>
        supabase.from("production_jobs").select("canonical_department, status, priority, completed_at")
          .or(`status.in.(${CMD_OPEN_STATUSES.join(",")}),completed_at.gte.${since}`),
      );
      setFailed(Boolean(error));
      if (!error) setJobs((data as unknown as JobRow[] | null) ?? []);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), JOBS_POLL_MS);
    return () => { window.clearInterval(timer); };
  }, [refresh]);
  return { jobs, failed };
}

const page = <T,>(rows: T[], size: number, tick: number) => {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = tick % pages;
  return { label: pages > 1 ? ` ${at + 1} of ${pages}` : "", shown: rows.slice(at * size, at * size + size) };
};

function Tile({ label, value, note, edge }: { label: string; value: number | null; note: string; edge: string }) {
  return (
    <div className="flex-1 rounded-2xl bg-[#171C24] px-6 py-4" style={{ borderTop: `6px solid ${edge}` }}>
      <p className="text-[19px] font-bold uppercase tracking-wide text-[#A9B3C1]">{label}</p>
      <p className="text-[72px] font-extrabold leading-tight">{value ?? "–"}</p>
      <p className="text-[21px] text-[#A9B3C1]">{note}</p>
    </div>
  );
}

const heading = "text-[26px] font-semibold uppercase tracking-wide";
const panel = "rounded-2xl bg-[#171C24]";

/** One horizontal screen for the managing director's room. Read only. */
export default function CmdRoomTV() {
  const { board, error, now, updatedAt } = usePackingFloor();
  const { jobs, failed } = useJobs();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => { setTick((t) => t + 1); }, PAGE_MS);
    return () => { window.clearInterval(timer); };
  }, []);

  const day = board ? cmdSummary(board, now) : null;
  const departments = jobs ? departmentLines(jobs, now) : null;
  const attention = page(day?.attention ?? [], 5, tick);
  const due = page(day?.due ?? [], 7, tick);
  const stale = Boolean(error) || failed;

  return (
    <div data-testid="cmd-room-tv" className="fixed inset-0 z-[100]">
      <TvStage className="text-white" style={{ background: WALL.shell }}>
        <WallHeader title="Today" clock={`${factoryDay(now)} ${factoryTime(now)}`}
          meta={<>{stale ? <p style={{ color: WALL_STATUS.urgent.mark }}>Not updating. Figures may be old.</p> : null}<p>{updatedAt ? `Updated ${factoryTime(updatedAt)}` : "Loading"}</p></>} />
        <div className="flex shrink-0 gap-4 px-8 pt-4">
          <Tile label="New on the floor today" value={day?.newToday ?? null} note="orders" edge={WALL.brand} />
          <Tile label="Dispatch due today" value={day?.dueToday ?? null} note={day ? `${day.sentToday} gone, ${day.dueToday - day.sentToday} left` : ""} edge={WALL.brand} />
          <Tile label="Blocked" value={day?.blocked ?? null} note="material not available" edge={WALL_STATUS.urgent.mark} />
          <Tile label="Overdue" value={day?.overdue ?? null} note="from earlier days" edge={WALL_STATUS.partial.mark} />
        </div>
        <div className="flex min-h-0 flex-1 gap-6 px-8 py-4">
          <section className="flex min-w-0 flex-1 flex-col gap-2.5">
            <h2 className={heading}>Needs attention{attention.label}</h2>
            {attention.shown.map((item) => (
              <div key={item.key} className={`${panel} px-5 py-3`} style={{ border: `3px solid ${WALL_STATUS.urgent.mark}` }}>
                <p className="truncate text-[26px] font-bold">{item.title}</p>
                <p className="text-[20px] text-[#A9B3C1]">{item.detail}</p>
                {item.waitingOn ? <p className="text-[20px] font-bold">Waiting on: {item.waitingOn}</p> : null}
              </div>
            ))}
            {day && day.attention.length === 0 ? <p className="text-[24px] text-[#A9B3C1]">Nothing is blocked or overdue.</p> : null}
          </section>
          <section className="flex min-w-0 flex-1 flex-col gap-2.5">
            <h2 className={heading}>Departments today</h2>
            {departments?.map((line) => (
              <div key={line.key} className={`${panel} px-5 py-3`}>
                <div className="flex items-baseline justify-between">
                  <span className="text-[26px] font-bold">{line.label}</span>
                  <span className="text-[22px] text-[#A9B3C1]">
                    {line.total === 0 ? "no jobs" : <><b className="text-white">{line.done}</b> of {line.total} done</>}
                    {line.urgent > 0 ? <b style={{ color: WALL_STATUS.urgent.mark }}> · {line.urgent} urgent</b> : null}
                  </span>
                </div>
                <div className="mt-2 h-2 rounded bg-[#2A3342]">
                  <div className="h-2 rounded" style={{ width: `${line.total ? Math.round((line.done / line.total) * 100) : 0}%`, background: WALL_STATUS.ok.mark }} />
                </div>
              </div>
            ))}
            {!departments && failed ? <p className="text-[24px] text-[#A9B3C1]">Could not load production jobs.</p> : null}
          </section>
          <section className="flex min-w-0 flex-1 flex-col gap-2.5">
            <h2 className={heading}>To dispatch{due.label}</h2>
            {due.shown.map((row) => (
              <div key={row.id} className={`${panel} flex overflow-hidden`} style={{ border: `3px solid ${WALL_STATUS.urgent.mark}` }}>
                <span className="w-3.5 shrink-0" style={{ background: SOURCES[row.source].from }} />
                <div className="flex flex-1 items-center justify-between px-4 py-2">
                  <div>
                    <p className="text-[25px] font-bold">{row.number}</p>
                    <p className="text-[19px] text-[#A9B3C1]">{SOURCES[row.source].label} · {row.when}</p>
                  </div>
                  <p className="text-[21px] font-extrabold uppercase">{row.state}</p>
                </div>
              </div>
            ))}
            {day && day.due.length === 0 ? <p className="text-[24px] text-[#A9B3C1]">Nothing left to dispatch today.</p> : null}
          </section>
        </div>
        <footer className="flex h-[46px] shrink-0 items-center gap-6 px-8 text-[18px] text-[#A9B3C1]" style={{ background: WALL.header }}>
          {SOURCE_KEYS.map((key) => (
            <span key={key} className="flex items-center gap-2"><i className="inline-block h-4 w-4 rounded" style={{ background: SOURCES[key].from }} />{SOURCES[key].label}</span>
          ))}
        </footer>
      </TvStage>
    </div>
  );
}

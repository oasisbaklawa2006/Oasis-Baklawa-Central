import { useEffect, useRef, useState, type ReactNode } from "react";
import { FloorIcon } from "@/components/packing/FloorIcon";
import { TvStage } from "@/components/packing/TvStage";
import { RoleStrip } from "@/components/tv/RoleStrip";
import { storeRoles } from "@/lib/tv/roleActions";
import { storeCounters, type StoreRow, type StoreRowTone } from "@/lib/packingFloor/storeWork";

/** Store wall from the owner's 3PGS design, shared by 3PGS and RGS: orders on the left, stock on the right. */
export const TONE: Record<StoreRowTone, string> = { ready: "#1F6B45", part: "#8F5200", late: "#A82E27", wait: "#2F6283", plain: "#4C443E" };
const TONE_COLOUR = new Map<string, string>(Object.entries(TONE));
const ROWS = 9;
const ROW_PX = 78;
const HEADINGS_PX = 100;
const PAGE_MS = 15_000;
const GRID = "grid grid-cols-[60px_230px_1fr_200px_160px_330px] items-center gap-3 px-4";

export function StoreWall({ title, clock, meta, notice, rows, empty, sideTitle, sideNote, side }: {
  title: string; clock: string; meta: ReactNode; notice?: ReactNode; rows: StoreRow[]; empty: string; sideTitle: string; sideNote: string; side: ReactNode;
}) {
  const [page, setPage] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => { setPage((p) => p + 1); }, PAGE_MS);
    return () => { window.clearInterval(timer); };
  }, []);
  // Notices take height from the table, so only as many orders are shown as fit in full. The rest go to the next page.
  const table = useRef<HTMLElement>(null);
  const [fits, setFits] = useState(ROWS);
  useEffect(() => {
    const measure = () => {
      const height = table.current?.clientHeight;
      if (height) setFits(Math.max(1, Math.min(ROWS, Math.floor((height - HEADINGS_PX) / ROW_PX))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (table.current) observer.observe(table.current);
    return () => { observer.disconnect(); };
  }, []);
  const pages = Math.max(1, Math.ceil(rows.length / fits));
  const current = page % pages;
  const count = storeCounters(rows);
  const urgent = rows.find((r) => r.tone === "late" && r.today) ?? rows.find((r) => r.tone === "late");
  return (
    <TvStage className="gap-4 bg-[#2D2420] p-7 text-[#2D2420]">
      <header className="flex h-[92px] shrink-0 items-center justify-between rounded-lg bg-white px-5">
        <h1 className="text-[40px] font-semibold" style={{ fontFamily: "inherit" }}>{title}</h1>
        <div className="flex items-center gap-6"><div className="text-right text-[18px] font-medium leading-6 text-[#4C443E]">{meta}</div><p className="text-[40px] font-semibold tabular-nums">{clock}</p></div>
      </header>
      <div className="flex shrink-0 gap-4">
        {([["READY", count.ready, TONE.ready], ["PARTIAL", count.partial, TONE.part], ["DELAYED", count.delayed, TONE.late], ["ACTIVE", count.active, TONE.wait]] as const).map(([label, value, colour]) => (
          <div key={label} className="flex items-baseline gap-3 rounded-lg bg-white px-5 py-1.5 text-[22px] font-semibold" style={{ color: colour }}>{label}<b className="text-[32px] tabular-nums">{value}</b></div>
        ))}
        {urgent && <div className="flex min-w-0 flex-1 items-center gap-3 rounded-lg bg-[#A82E27] px-5 text-[24px] font-semibold text-white"><FloorIcon name="alert" size={26} weight={3} /><span className="truncate">{urgent.reference} at risk. {urgent.availability}{urgent.dispatch ? `, dispatch ${urgent.dispatch}` : ""}</span></div>}
      </div>
      <RoleStrip lines={storeRoles(rows)} light />
      {notice}
      <div className="flex min-h-0 flex-1 gap-4">
        <section ref={table} className="flex w-[1390px] flex-col overflow-hidden rounded-lg bg-[#F7F5F1]">
          <h2 className="px-4 py-2.5 text-[24px] font-semibold" style={{ fontFamily: "inherit" }}>Orders and dispatch schedule{pages > 1 && `, ${current + 1} of ${pages}`}</h2>
          <div className={`${GRID} h-11 shrink-0 bg-[#EDE4CF] text-[17px] font-semibold text-[#4C443E]`}><span>PRI</span><span>ORDER</span><span>FOR</span><span>DISPATCH</span><span>READY</span><span>STATUS</span></div>
          {rows.slice(current * fits, current * fits + fits).map((row) => (
            <div key={row.key} className={`${GRID} mt-1.5 h-[72px] shrink-0 border-l-8 bg-white text-[23px]`} style={{ borderColor: row.today ? "#FF1F3D" : "transparent" }}>
              <b className="font-semibold">P{row.priority}</b><b className="truncate font-semibold">{row.reference}</b>
              <span className="min-w-0"><span className="block truncate">{row.destination}</span>{row.item && <span className="block truncate text-[17px] text-[#4C443E]">{row.item}</span>}</span>
              <span className="truncate font-semibold">{row.dispatch || "No date"}</span><span className="truncate tabular-nums">{row.availability}</span>
              <b className="truncate font-semibold" style={{ color: TONE[row.tone] }}>{row.status}</b>
            </div>
          ))}
          {!rows.length && <p className="m-auto text-[30px] font-medium">{empty}</p>}
        </section>
        <aside className="min-w-0 flex-1 overflow-hidden rounded-lg bg-[#F2EBDB] p-4"><h2 className="text-[26px] font-semibold" style={{ fontFamily: "inherit" }}>{sideTitle}</h2><p className="mb-3 text-[17px] text-[#4C443E]">{sideNote}</p>{side}</aside>
      </div>
    </TvStage>
  );
}

export function StoreWallCard({ title, line, status, tone, note }: { title: string; line: string; status?: string; tone: StoreRowTone; note?: string }) {
  return (
    <div className="mb-2.5 rounded-lg bg-white px-4 py-2.5">
      <p className="truncate text-[22px] font-semibold">{title}</p><p className="text-[19px] font-medium">{line}</p>
      {status && <p className="text-[16px] font-semibold" style={{ color: TONE_COLOUR.get(tone) }}>{status}{note ? <span className="font-medium text-[#4C443E]">, {note}</span> : null}</p>}
    </div>
  );
}

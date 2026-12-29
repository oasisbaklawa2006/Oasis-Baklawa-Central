import { useEffect, useState, type ReactNode } from "react";
import { TvStage } from "@/components/packing/TvStage";
import { RoleStrip } from "@/components/tv/RoleStrip";
import type { RoleLine } from "@/lib/tv/roleActions";

/** The owner's department TV design: queue on the left, SKU table and floor status on the right. Read only. */
export type WallTone = "urgent" | "partial" | "ok" | "idle";
const BADGE: Record<WallTone, string> = { urgent: "#B72C37", partial: "#96650F", ok: "#176B4A", idle: "#3A4556" };
const NOTE: Record<WallTone, string> = { urgent: "#F2B45C", partial: "#F2B45C", ok: "#7FE0B0", idle: "#B9C2CF" };
const DOT: Record<WallTone, string> = { urgent: "#FF6470", partial: "#F0A530", ok: "#2BC48A", idle: "#8A94A3" };
const CARDS = 4;
const ROWS = 6;
const PAGE_MS = 15_000;

export interface WallCard {
  key: string; tone: WallTone; badge: string; title: string; item: string; quantity?: string; note: string; aside?: string;
  /** Due today or overdue: the card is bordered red whatever its tone. */
  dueNow?: boolean;
  image?: string;
  /** data-* attributes other tools use to find a job on the wall. */
  data?: Record<string, string | number | undefined>;
}
export interface WallRow { key: string; cells: string[]; alert: boolean }
export interface WallFact { tone: WallTone; text: string }

const page = <T,>(rows: T[], size: number, tick: number) => {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const at = tick % pages;
  return { pages, at, shown: rows.slice(at * size, at * size + size) };
};

export function DepartmentWall({ title, subtitle, clock, updated, stale, alert, cardsTitle, cards, empty, tableTitle, columns, rows, factsTitle, facts, footer, testId, roles }: {
  title: string; subtitle: string; clock: string; updated: string; stale?: boolean; alert?: string; cardsTitle: string; cards: WallCard[]; empty: ReactNode;
  tableTitle: string; columns: string[]; rows: WallRow[]; factsTitle: string; facts: WallFact[]; footer: string; testId?: string; roles?: RoleLine[];
}) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => { setTick((t) => t + 1); }, PAGE_MS);
    return () => { window.clearInterval(timer); };
  }, []);
  const left = page(cards, CARDS, tick);
  const right = page(rows, ROWS, tick);
  const grid = { gridTemplateColumns: columns.length > 2 ? "2.4fr 1fr 0.7fr 0.8fr" : "1fr 130px" };
  const heading = "text-[18px] font-semibold uppercase tracking-wide text-[#A9B3C1]";
  const panel = "rounded-xl border border-[#253041] bg-[#141B25]";
  return (
    <div data-testid={testId} className="fixed inset-0 z-[100]">
      <TvStage className="bg-[#090C11] text-white">
        <header className="flex h-[92px] shrink-0 items-center justify-between bg-[#111823] px-[50px]">
          <div><p className="text-[18px] font-semibold text-[#E3BC6A]">OASIS BAKLAWA</p><h1 className="text-[38px] font-bold uppercase leading-tight" style={{ fontFamily: "inherit" }}>{title}</h1></div>
          <p className="max-w-[640px] truncate text-[20px] text-[#A9B3C1]">{subtitle}</p>
          <div className="text-right"><p className="flex items-center justify-end gap-2 text-[18px] font-medium"><i className="h-3 w-3 rounded-full" style={{ background: stale ? DOT.partial : DOT.ok }} />{updated}</p><p className="text-[34px] font-semibold tabular-nums">{clock}</p></div>
        </header>
        {alert ? (
          <div role="status" className="flex h-[44px] shrink-0 items-center gap-10 bg-[#5C1219] px-11 text-[20px]"><b className="font-semibold text-[#FFB7BC]">NEEDS ATTENTION</b><span className="truncate font-semibold">{alert}</span></div>
        ) : <div className="h-[44px] shrink-0 border-b border-[#1C2531]" />}
        {roles && <RoleStrip lines={roles} className="px-11 pt-3" />}
        <div className="grid min-h-0 flex-1 grid-cols-[1000px_1fr] gap-[46px] px-11 pb-4 pt-4">
          <section className="flex min-h-0 flex-col">
            <h2 className={`${heading} mb-4`} style={{ fontFamily: "inherit" }}>{cardsTitle}{cards.length > 0 && ` (${cards.length})`}{left.pages > 1 && `, page ${left.at + 1} of ${left.pages}`}</h2>
            {cards.map((card, i) => (
              // Other pages stay in the page, hidden, so a job can always be found by its id.
              <article key={card.key} {...card.data} hidden={Math.floor(i / CARDS) !== left.at} className={`${panel} mb-4 [&:not([hidden])]:flex h-[154px] shrink-0 gap-5 px-[26px] py-4 ${card.tone === "urgent" ? "!border-[#B72C37]" : ""} ${card.dueNow ? "!border-4 !border-[#FF2D3C]" : ""}`}>
                {card.image && <img src={card.image} alt="" className="h-[116px] w-[116px] shrink-0 self-center rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                <div className="flex items-center gap-5"><span className="min-w-[120px] rounded-full text-center px-4 py-1.5 text-[16px] font-semibold uppercase" style={{ background: BADGE[card.tone] }}>{card.badge}</span><b className="truncate text-[24px] font-semibold">{card.title}</b>{card.aside && <span className="ml-auto shrink-0 text-[18px] text-[#A9B3C1]">{card.aside}</span>}</div>
                <p className="mt-2.5 flex gap-3 text-[24px] font-medium text-[#E4E9F0]"><span className="truncate">{card.item}</span>{card.quantity && <b className="shrink-0 font-semibold tabular-nums">{card.quantity}</b>}</p>
                <p className="mt-1 truncate text-[20px] font-medium" style={{ color: NOTE[card.tone] }}>{card.note}</p>
                </div>
              </article>
            ))}
            {!cards.length && <div className="m-auto text-center text-[#C6CEDA]">{empty}</div>}
          </section>
          <section className="flex min-h-0 flex-col">
            <h2 className={`${heading} mb-4`} style={{ fontFamily: "inherit" }}>{tableTitle}{right.pages > 1 && `, page ${right.at + 1} of ${right.pages}`}</h2>
            <div className={`${panel} h-[440px] shrink-0 px-[30px] py-5`}>
              <div style={grid} className="grid pb-3 text-[17px] font-medium text-[#A9B3C1]">{columns.map((c) => <span key={c}>{c}</span>)}</div>
              {right.shown.map((row) => (
                <div key={row.key} style={grid} className="grid h-[58px] items-center text-[24px] font-semibold tabular-nums">
                  {row.cells.map((cell, i) => <span key={i} className="truncate pr-3" style={i === 3 && row.alert ? { color: "#FF6470" } : undefined}>{cell}</span>)}
                </div>
              ))}
              {!rows.length && <p className="pt-20 text-center text-[22px] text-[#A9B3C1]">Nothing to show</p>}
            </div>
            <h2 className={`${heading} mb-4 mt-7`} style={{ fontFamily: "inherit" }}>{factsTitle}</h2>
            <div className={`${panel} min-h-0 flex-1 overflow-hidden px-[30px] py-5`}>
              {facts.map((fact) => <p key={fact.text} className="flex h-[40px] items-center gap-4 text-[21px] font-medium"><i className="h-3 w-3 shrink-0 rounded-full" style={{ background: DOT[fact.tone] }} /><span className="truncate">{fact.text}</span></p>)}
            </div>
          </section>
        </div>
        <footer className="mx-11 mb-4 flex h-[52px] shrink-0 items-center rounded-xl bg-[#111823] px-[26px] text-[19px] font-medium text-[#C6CEDA]">{footer}</footer>
      </TvStage>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import { FloorIcon, type FloorIconName } from "@/components/packing/FloorIcon";
import { TvStage } from "@/components/packing/TvStage";
import { usePackingFloor } from "@/hooks/usePackingFloor";
import {
  FLOOR_FILTERS, SOURCES, factoryDay, factoryTime, formatDuration, formatQty, isSameFactoryDay, itemBalance, itemPills,
  itemState, itemStatusText, itemTotals, layoutSlips, matchesFilter, nextStep, nextTableJob, orderTiming, ordersForExtra,
  roleActions, sortOrders,
  type FloorBoard, type FloorFilter, type FloorItem, type FloorOrder, type ItemState, type PillTone, type Slip,
} from "@/lib/packingFloor/packingFloor";

/**
 * Packing and Assembly wall display. Read-only: every change is made in the phone and desktop app.
 */
// The role strip takes STRIP from each column, and every slip carries a next-step line.
const STRIP = 84;
const NEXT = 36;
const SLIP = { column: 916 - STRIP, head: 118 + NEXT, band: 164, gap: 12 };
const COLUMNS = 4;
const SIDE_ROWS = 7;
const PAGE_MS = 15_000;
const STALE_MS = 45_000;

const INK = "#0C1316";
const PILLS: Record<PillTone, [string, string, FloorIconName]> = {
  ok: [INK, "#7DF0AE", "ok"],
  alert: ["#FF1F3D", "#FFFFFF", "alert"],
  idle: [INK, "#C5D1D6", "wait"],
  wait: [INK, "#FFC04D", "wait"],
  pickup: ["#3DF58A", "#00210D", "pickup"],
  none: [INK, "#8FA1A9", "ok"],
};
const STATUS = new Map<string, [string, string, FloorIconName]>(Object.entries({
  new: ["#FFFFFF", "#B00018", "alert"],
  bom_not_sent: ["#FF1F3D", "#FFFFFF", "alert"],
  blocked: ["#000000", "#FFFFFF", "blocked"],
  pickup: ["#3DF58A", "#00210D", "pickup"],
  waiting: [INK, "#FFC04D", "wait"],
  start: [INK, "#7CC8FF", "go"],
  making: [INK, "#FFFFFF", "go"],
  ready: ["#FFFFFF", "#00210D", "ok"],
  sent: [INK, "#C5D1D6", "ok"],
} satisfies Record<ItemState, [string, string, FloorIconName]>));

const CSS = `
@keyframes pfGlow{from{box-shadow:0 0 0 3px #3DF58A,0 0 14px 3px rgba(61,245,138,.55)}to{box-shadow:0 0 0 6px #3DF58A,0 0 40px 14px rgba(61,245,138,.9)}}
@keyframes pfFire{from{background-position:0% 0}to{background-position:100% 0}}
.pf-glow{box-shadow:0 0 0 5px #3DF58A,0 0 32px 10px rgba(61,245,138,.8);animation:pfGlow .9s ease-in-out infinite alternate}
.pf-fire{background:linear-gradient(90deg,#D90016,#F03A00,#D90016,#F03A00,#D90016);background-size:400% 100%;animation:pfFire 3s linear infinite}
.pf-stage button:focus-visible{outline:4px solid #fff;outline-offset:-4px}
@media (prefers-reduced-motion: reduce){.pf-glow,.pf-fire{animation:none}}`;

function Photo({ src, name, size }: { src: string | null; name: string; size: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <div className="shrink-0 bg-white p-1" style={{ width: size, height: size, boxShadow: "0 2px 5px rgba(0,0,0,.45)" }}>
      {src && failed !== src ? (
        <img src={src} alt={name} loading="lazy" className="h-full w-full object-cover" onError={() => { setFailed(src); }} />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[#E4EAEC] text-[#51646E]"><FloorIcon name="box" size={size / 2} weight={1.6} /></div>
      )}
    </div>
  );
}

function Band({ order, item, board, now }: { order: FloorOrder; item: FloorItem; board: FloorBoard; now: number }) {
  const source = SOURCES[order.source];
  const state = itemState(order, item);
  const off = state === "sent";
  const partial = !off && item.made_qty > 0 && itemBalance(item) > 0;
  const [bg, fg, icon] = STATUS.get(state) ?? [INK, "#FFFFFF", "alert"];
  const ink = off ? "#FFFFFF" : source.ink;
  const strike = off ? "line-through" : "none";
  return (
    <div className="relative border-t-2 border-black/80 px-2 pt-1.5" style={{ height: SLIP.band, background: `linear-gradient(90deg, ${source.from}, ${source.to})`, color: ink }}>
      {off && <div className="absolute inset-0 bg-black/50" />}
      <div className="relative flex h-[88px] gap-2">
        <div className="min-w-[34px] shrink-0 text-right">
          <div className="text-[32px] font-semibold leading-[30px]" style={{ textDecoration: strike, textDecorationThickness: 4 }}>
            {formatQty(partial ? itemBalance(item) : item.quantity)}
          </div>
          {partial && <div className="whitespace-nowrap text-[16px] font-semibold leading-5">left of <s style={{ textDecorationThickness: 2 }}>{formatQty(item.quantity)}</s></div>}
        </div>
        <div className="min-w-0 flex-1 overflow-hidden">
          <div className="line-clamp-2 break-words text-[20px] font-semibold uppercase leading-[23px] tracking-tight" style={{ textDecoration: strike, textDecorationThickness: 3 }}>{item.name}</div>
          <div className="line-clamp-2 text-[17px] font-medium italic leading-[20px]">{item.customisation ?? item.pack_size}</div>
        </div>
        <div style={{ opacity: off ? 0.62 : 1 }}><Photo src={item.image_url} name={item.name} size={88} /></div>
      </div>
      <div className="relative mt-[5px] grid grid-cols-3 gap-1">
        {itemPills(item).map((pill) => {
          const [pillBg, pillFg, pillIcon] = PILLS[pill.tone];
          return (
            <div key={pill.label} aria-label={`${pill.label} ${pill.text}`} className="flex h-[26px] items-center justify-center gap-1.5 text-[17px] font-semibold" style={{ background: pillBg, color: pillFg }}>
              {pill.tone === "none" ? <span aria-hidden="true">–</span> : <FloorIcon name={pillIcon} size={15} weight={3.6} />}{pill.label}
            </div>
          );
        })}
      </div>
      <div className="relative mt-1 h-7 overflow-hidden" style={{ background: bg, color: fg }}>
        {partial && <div className="absolute inset-y-0 left-0 bg-[#1769C4]" style={{ width: `${Math.min(100, (100 * item.made_qty) / item.quantity)}%` }} />}
        <div className="relative flex h-7 items-center gap-1.5 whitespace-nowrap px-2 text-[17px] font-semibold uppercase tracking-tight" style={partial ? { color: "#FFFFFF" } : undefined}>
          <FloorIcon name={icon} size={17} weight={3.4} /><span className="truncate">{itemStatusText(order, item, state, now, board.tables)}</span>
        </div>
      </div>
    </div>
  );
}

function SlipCard({ slip, board, now }: { slip: Slip; board: FloorBoard; now: number }) {
  const { order } = slip;
  const timing = orderTiming(order, now, board.emergency_minutes);
  const closed = order.closed_at !== null;
  const glow = !closed && order.items.some((item) => itemState(order, item) === "pickup");
  const level = timing.emergency ? "EMERGENCY" : !order.accepted_at && !closed ? "NEW ORDER" : order.priority ? "PRIORITY" : "NORMAL";
  const sub = timing.emergency ? "#FFFFFF" : "#C5D1D6";
  const next = nextStep(order);
  const [nextBg, nextFg] = next ? STATUS.get(next.state) ?? [INK, "#FFFFFF"] : [INK, "#FFFFFF"];
  return (
    <article className={`relative shrink-0 border-[5px] bg-black ${glow ? "pf-glow" : ""}`} style={{ borderColor: timing.today ? "#FF1F3D" : "#33444C" }} aria-label={`Order ${order.order_number}`}>
      <div className={`h-[108px] text-white ${timing.emergency ? "pf-fire" : ""}`} style={timing.emergency ? undefined : { background: "#263238" }}>
        <div className="flex h-[31px] items-center justify-between border-b px-2.5 text-[18px] font-semibold" style={timing.emergency ? { borderColor: "rgba(255,255,255,.45)" } : { borderColor: "#51646E", background: "#33444C" }}>
          <span className="flex items-center gap-1 tracking-wide">
            {timing.emergency && <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 1c1 4 6 6.5 6 13a7 7 0 0 1-14 0c0-3 1.500-5 3-6.500c0 2 .8 3 2 3.500c-.5-4 1-7.500 3-10z" /></svg>}
            {level}
          </span>
          <span className="truncate pl-2 font-medium" style={{ color: sub }}>{order.order_number}</span>
        </div>
        <div className="flex h-[48px] items-center justify-between pl-2.5">
          <div className="whitespace-nowrap"><b className="text-[34px] font-semibold leading-[44px] tabular-nums">{timing.big}</b> <span className="text-[21px] font-medium">{timing.small}</span></div>
          <div className="relative -mr-2 px-3 text-[21px] font-semibold leading-[34px] tabular-nums" aria-label="Time since the order arrived"
            style={{ background: timing.emergency ? "#FFFFFF" : "#51646E", color: timing.emergency ? "#B00018" : "#FFFFFF", boxShadow: "0 3px 6px rgba(0,0,0,.6)" }}>
            {formatDuration((order.closed_at ? Date.parse(order.closed_at) : now) - Date.parse(order.entered_at))}
            <span className="absolute right-0 top-full" style={{ borderTop: "7px solid #000", borderRight: "8px solid transparent" }} />
          </div>
        </div>
        <div className="flex justify-between whitespace-nowrap px-2.5 text-[16px] font-medium leading-[24px]" style={{ color: sub }}>
          <span className="flex items-center gap-1.5 uppercase"><i className="inline-block h-3 w-3" style={{ background: SOURCES[order.source].to }} />{SOURCES[order.source].label}{slip.parts > 1 ? `, part ${slip.part} of ${slip.parts}` : ""}</span>
          <span>{closed ? "" : timing.left}</span>
        </div>
      </div>
      <div style={{ filter: closed ? "blur(4px)" : "none", minHeight: slip.items.length ? undefined : SLIP.band }}>
        {slip.items.map((item) => <Band key={item.id} order={order} item={item} board={board} now={now} />)}
        {!slip.items.length && !closed && <p className="p-4 text-[20px]">This order has no products to pack.</p>}
      </div>
      {next && (
        <div className="flex items-center gap-2 border-t-2 border-black px-2.5 text-[20px] font-semibold" style={{ height: NEXT, background: nextBg, color: nextFg }}>
          <FloorIcon name="go" size={18} weight={3.4} /><span className="truncate">{next.text}</span>
        </div>
      )}
      {closed && (
        <div className="absolute inset-x-0 bottom-0 top-[108px] flex flex-col items-center justify-center bg-black/60 text-center">
          <div className="flex items-center gap-2 text-[38px] font-bold" style={{ color: order.closed_reason === "cancelled" ? "#FF9AA4" : "#3DF58A" }}>
            <FloorIcon name={order.closed_reason === "cancelled" ? "cross" : "ok"} size={36} weight={3.4} />{order.closed_reason === "cancelled" ? "CANCELLED" : "COMPLETED"}
          </div>
          <div className="text-[20px] font-medium">{order.closed_reason === "cancelled" ? "Stop work, return the material" : `Closed${order.closed_at ? ` at ${factoryTime(order.closed_at)}` : ""}`}</div>
        </div>
      )}
    </article>
  );
}

function ToolButton({ icon, label, active, onClick }: { icon: FloorIconName; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="flex w-[104px] flex-col items-center justify-center gap-1 border-r border-black text-[16px] font-medium leading-[18px]"
      style={{ background: active ? "#51646E" : "transparent" }}>
      <FloorIcon name={icon} size={27} weight={2.2} />{label}
    </button>
  );
}

export default function PackingTV() {
  const { board, error, updatedAt, now, soundOn, toggleSound, play } = usePackingFloor();
  const [filter, setFilter] = useState<FloorFilter>("all");
  const [page, setPage] = useState(0);
  const [heldUntil, setHeldUntil] = useState(0);
  const [totals, setTotals] = useState(false);

  useEffect(() => { void toggleSound(true); }, [toggleSound]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (Date.now() > heldUntil) setPage((p) => p + 1); }, PAGE_MS);
    return () => { window.clearInterval(timer); };
  }, [heldUntil]);

  const columns = useMemo(() => {
    if (!board) return [];
    const shown = board.orders.filter((o) => matchesFilter(o, filter, now, board.emergency_minutes));
    return layoutSlips(sortOrders(shown, now, board.emergency_minutes), SLIP);
  }, [board, filter, now]);

  const pages = Math.max(1, Math.ceil(columns.length / COLUMNS));
  const current = page % pages;
  const flip = (to: number) => {
    setHeldUntil(Date.now() + 60_000);
    setPage((to + pages) % pages);
  };
  const stale = updatedAt !== null && Date.now() - updatedAt > STALE_MS;

  const side = !board ? [] : totals
    ? itemTotals(board).map((t) => ({ key: t.name, name: t.name, image: t.image_url, qty: t.balance, where: `in ${t.orders} ${t.orders === 1 ? "order" : "orders"}`, hot: false }))
    : board.extra.map((lot) => {
      const orders = ordersForExtra(board, lot);
      const made = isSameFactoryDay(lot.built_at, now) ? "made today" : `made ${factoryDay(lot.built_at)}`;
      return { key: lot.id, name: lot.name, image: lot.image_url, qty: lot.quantity_left, hot: orders.length > 0,
        where: orders.length ? `Use for ${orders[0].order_number}` : [lot.location, made].filter(Boolean).join(", ") };
    }).sort((a, b) => Number(b.hot) - Number(a.hot));
  const sidePages = Math.max(1, Math.ceil(side.length / SIDE_ROWS));
  const sideRows = side.slice((page % sidePages) * SIDE_ROWS, (page % sidePages) * SIDE_ROWS + SIDE_ROWS);

  let free = 0;
  return (
    <TvStage className="pf-stage bg-black text-white">
      <style>{CSS}</style>
        <header className="flex h-16 shrink-0 items-center bg-[#1B2429] pr-4">
          <h1 className="whitespace-nowrap px-5 text-[25px] font-semibold" style={{ fontFamily: "inherit" }}>Packing &amp; Assembly</h1>
          {FLOOR_FILTERS.map((tab) => {
            const count = board?.orders.filter((o) => matchesFilter(o, tab.key, now, board.emergency_minutes)).length ?? 0;
            const active = filter === tab.key;
            const hot = count > 0 ? tab.hot : undefined;
            return (
              <button key={tab.key} type="button" aria-pressed={active} onClick={() => { setFilter(tab.key); setPage(0); }}
                className="relative flex h-16 items-center gap-2 whitespace-nowrap px-4 text-[18px] font-medium" style={{ background: active ? "#51646E" : "transparent" }}>
                {tab.label}
                <b className="min-w-7 px-1.5 text-center text-[19px] font-semibold leading-7" style={{ background: hot === "red" ? "#FF1F3D" : hot === "green" ? "#3DF58A" : "#33444C", color: hot === "green" ? "#00210D" : "#FFFFFF" }}>{count}</b>
                {active && <i className="absolute left-1/2 top-full z-10 -ml-2.5" style={{ borderTop: "10px solid #51646E", borderLeft: "10px solid transparent", borderRight: "10px solid transparent" }} />}
              </button>
            );
          })}
          <div className="ml-auto whitespace-nowrap text-right text-[16px] leading-5 text-[#C5D1D6]">In charge<br /><b className="font-semibold text-white">{board?.in_charge?.name ?? "Nobody yet"}</b></div>
          <div className="ml-5 text-[33px] font-medium tabular-nums">{factoryTime(now)}</div>
        </header>

        {(error || stale) && (
          <div role="alert" className="absolute inset-x-0 bottom-20 z-20 flex h-11 items-center gap-2 bg-[#FFC04D] px-5 text-[20px] font-semibold text-black">
            <FloorIcon name="alert" />{error ?? "The board is not updating."} {updatedAt ? `Showing the board as it was at ${factoryTime(updatedAt)}.` : "Trying again every 10 seconds."}
          </div>
        )}

        {board && (
          <div className="flex shrink-0 gap-3 px-3 pt-2" style={{ height: STRIP }}>
            {roleActions(board, now).map((action) => (
              <section key={action.role} aria-label={action.role} className="min-w-0 flex-1 bg-[#1B2429] px-4 py-1.5">
                <div className="flex items-baseline justify-between gap-3 text-[17px] font-semibold uppercase leading-6">
                  <h2 className="whitespace-nowrap text-[#FFE08A]" style={{ fontFamily: "inherit" }}>{action.role}</h2>
                  <span className="truncate font-medium normal-case text-[#C5D1D6]">{action.detail}</span>
                </div>
                <div className="truncate text-[30px] font-semibold leading-[38px]" style={{ color: action.busy ? "#FFFFFF" : "#8FA1A9" }}>{action.text}</div>
              </section>
            ))}
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <main className="grid w-[1500px] grid-cols-4 gap-4 py-2.5 pl-3 pr-4">
            {board && columns.slice(current * COLUMNS, current * COLUMNS + COLUMNS).map((column, index) => (
              <div key={index} className="flex min-w-0 flex-col gap-3">
                {column.map((slip) => <SlipCard key={`${slip.order.id}:${slip.part}`} slip={slip} board={board} now={now} />)}
              </div>
            ))}
            {board && !columns.length && <p className="col-span-4 self-center text-center text-[34px] font-medium text-[#C5D1D6]">{filter === "all" ? "No orders on the board. New orders appear here by themselves." : "No orders in this view."}</p>}
            {!board && !error && <p className="col-span-4 self-center text-center text-[34px] font-medium text-[#C5D1D6]">Loading orders</p>}
          </main>
          <aside className="w-[420px] border-l-[3px] border-[#33444C] bg-[#12191D] px-3.5 py-2">
            <h2 className="text-[26px] font-semibold leading-[38px]" style={{ fontFamily: "inherit" }}>{totals ? "Item totals" : "Extra stock built"}{sidePages > 1 && <span className="text-[18px] font-medium text-[#C5D1D6]">, {(page % sidePages) + 1} of {sidePages}</span>}</h2>
            <p className="mb-1.5 text-[17px] leading-[23px] text-[#C5D1D6]">{totals ? "Balance to make across all open orders" : "Use this first, before making more"}</p>
            {sideRows.map((row) => (
              <div key={row.key} className="flex h-[104px] items-center gap-3 border-t border-[#33444C]">
                <Photo src={row.image} name={row.name} size={88} />
                <div className="min-w-0 flex-1"><div className="line-clamp-2 text-[20px] font-semibold uppercase leading-6">{row.name}</div><div className="truncate text-[17px] font-medium" style={{ color: row.hot ? "#3DF58A" : "#C5D1D6" }}>{row.where}</div></div>
                <b className="text-[36px] font-semibold text-[#FFE08A]">{formatQty(row.qty)}</b>
              </div>
            ))}
            {board && !side.length && <p className="border-t border-[#33444C] pt-4 text-[20px] text-[#C5D1D6]">{totals ? "Nothing left to make." : "No extra stock. Anything made above an order shows here."}</p>}
          </aside>
        </div>

        <footer className="flex h-20 shrink-0 bg-[#1B2429]">
          <ToolButton icon={soundOn ? "sound" : "mute"} label={soundOn ? "Buzzer on" : "Buzzer off"} active={soundOn} onClick={() => void toggleSound(!soundOn).then((on) => { if (on) play("ready"); })} />
          <ToolButton icon="back" label="Previous" onClick={() => { flip(current - 1); }} />
          <ToolButton icon="pages" label={`${current + 1} of ${pages}`} onClick={() => { flip(0); }} />
          <ToolButton icon="next" label="Next" onClick={() => { flip(current + 1); }} />
          <ToolButton icon="list" label={totals ? "Extra stock" : "Item totals"} active={totals} onClick={() => { setTotals(!totals); }} />
          {board?.tables.map((table) => {
            const order = board.orders.find((o) => o.items.some((i) => i.id === table.order_item_id));
            const item = order?.items.find((i) => i.id === table.order_item_id);
            const job = item ? undefined : nextTableJob(board, now, free++);
            return (
              <div key={table.code} className="min-w-0 flex-1 border-l border-black px-3.5 py-2.5" style={job ? { background: "#59B8FF", color: "#00182B" } : undefined}>
                <div className="truncate text-[17px] font-medium leading-6">{job ? `${table.label} is free, start this` : table.label}</div>
                <div className="truncate text-[20px] font-semibold leading-[30px]">
                  {item && order ? `${order.order_number} ${item.name} ${formatQty(item.made_qty)}/${formatQty(item.quantity)}` : job ? `${job.order.order_number} ${job.item.name}` : "Free"}
                </div>
              </div>
            );
          })}
        </footer>
    </TvStage>
  );
}

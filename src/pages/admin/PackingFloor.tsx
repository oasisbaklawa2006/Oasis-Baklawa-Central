import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { FloorIcon, type FloorIconName } from "@/components/packing/FloorIcon";
import { usePackingFloor, type FloorCommand } from "@/hooks/usePackingFloor";
import {
  FLOOR_FILTERS, SOURCES, SOURCE_KEYS, factoryDay, factoryTime, formatDuration, formatQty, itemBalance, itemPills, itemState,
  itemStatusText, matchesFilter, nextJobs, orderTiming, ordersForExtra, sortOrders,
  type FloorBoard, type FloorFilter, type FloorItem, type FloorOrder, type ItemState, type PillTone, type StoreCode, type StoreRequest,
} from "@/lib/packingFloor/packingFloor";
import { packingRows, storeCounters } from "@/lib/packingFloor/storeWork";

/**
 * Packing and Assembly on a phone or a desktop: one screen, two layouts. RGS and 3PGS staff use the Stores tab to answer
 * requests; the department uses the rest. Core decides who may do what, the buttons only follow its answer.
 */
type Tab = "now" | "orders" | "stores" | "extra" | "today";
/** Whether this person may answer for the store. */
const canReply = (board: FloorBoard, store: StoreCode) => (store === "RGS" ? board.can.RGS : board.can["3PGS"]);
type Run = (command: FloorCommand, done?: string) => Promise<boolean>;

const PILLS: Record<PillTone, [string, FloorIconName]> = {
  ok: ["bg-[#E1F0E7] text-[#0B5530]", "ok"],
  alert: ["bg-[#C4001F] text-white", "alert"],
  idle: ["bg-[#E4EAEC] text-[#33444C]", "wait"],
  wait: ["bg-[#FFC04D] text-[#241600]", "wait"],
  pickup: ["bg-[#12B45A] text-[#00210D]", "pickup"],
  none: ["bg-[#F1F4F5] text-[#51646E]", "ok"],
};
const STATUS = new Map<string, string>(Object.entries({
  new: "bg-[#C4001F] text-white", bom_not_sent: "bg-[#C4001F] text-white", blocked: "bg-[#101A1E] text-white",
  pickup: "bg-[#0E7A3E] text-white", waiting: "bg-[#FFE3AE] text-[#3A2500]", start: "bg-[#DCEBFF] text-[#0A3570]",
  making: "bg-[#DCEBFF] text-[#0A3570]", ready: "bg-[#0E7A3E] text-white", sent: "bg-[#E4EAEC] text-[#33444C]",
} satisfies Record<ItemState, string>));
const BUTTON = "min-h-12 rounded-md px-4 text-base font-semibold disabled:opacity-50";
const PRIMARY = `${BUTTON} bg-[#0B63CE] text-white`;
const GREEN = `${BUTTON} bg-[#0E7A3E] text-white`;
const PLAIN = `${BUTTON} border-2 border-[#33444C] bg-white text-[#101A1E]`;
const FIELD = "min-h-12 w-full rounded-md border-2 border-[#8FA1A9] bg-white px-3 text-base";

function Photo({ src, name, size }: { src: string | null; name: string; size: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  return src && failed !== src
    ? <img src={src} alt={name} loading="lazy" onError={() => { setFailed(src); }} className="shrink-0 rounded object-cover" style={{ width: size, height: size }} />
    : <div className="flex shrink-0 items-center justify-center rounded bg-[#E4EAEC] text-[#51646E]" style={{ width: size, height: size }}><FloorIcon name="box" size={size / 2} weight={1.6} /></div>;
}

function Pills({ item }: { item: FloorItem }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1.5">
      {itemPills(item).filter((p) => p.tone !== "none").map((pill) => (
        <span key={pill.label} className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[13px] font-semibold ${PILLS[pill.tone][0]}`}>
          <FloorIcon name={PILLS[pill.tone][1]} size={13} weight={3.4} />{pill.label} {pill.text}
        </span>
      ))}
    </div>
  );
}

function DueText({ order, now, board }: { order: FloorOrder; now: number; board: FloorBoard }) {
  const timing = orderTiming(order, now, board.emergency_minutes);
  return (
    <div className={timing.emergency ? "text-[#B00018]" : ""}>
      <b className="font-semibold">{timing.overdue ? "OVERDUE, was " : "Dispatch "}{timing.small && order.due_time_set ? `${timing.small} ` : ""}{timing.big}{!order.due_time_set && timing.small ? `, ${timing.small}` : ""}</b>
      <div className="text-sm">{timing.left}{order.due_at && !order.due_time_set ? ", time not set" : ""}</div>
    </div>
  );
}

function OrderCard({ order, board, now, selected, onOpen }: { order: FloorOrder; board: FloorBoard; now: number; selected: boolean; onOpen: () => void }) {
  const source = SOURCES[order.source];
  const timing = orderTiming(order, now, board.emergency_minutes);
  const glow = !order.closed_at && order.items.some((i) => itemState(order, i) === "pickup");
  return (
    <button type="button" onClick={onOpen} aria-pressed={selected}
      className={`relative block w-full self-start overflow-hidden rounded-lg border-4 bg-white text-left ${selected ? "ring-4 ring-[#0B63CE] ring-offset-2" : ""}`}
      style={{ borderColor: timing.today ? "#FF1F3D" : "#C5D1D6", boxShadow: glow ? "0 0 0 3px #12B45A, 0 0 22px 6px rgba(18,180,90,.6)" : undefined }}>
      <div className="flex justify-between gap-2 px-3 py-1.5 font-semibold uppercase" style={{ background: source.from, color: source.ink }}><span>{source.label}{order.priority ? ", priority" : ""}</span><span className="truncate">{order.order_number}</span></div>
      <div className="flex justify-between gap-3 bg-[#F1F4F5] px-3 py-2"><DueText order={order} now={now} board={board} /><div className="shrink-0 text-right text-sm">since order<b className="block text-base font-semibold">{formatDuration(now - Date.parse(order.entered_at))}</b></div></div>
      {order.items.map((item) => {
        const state = itemState(order, item);
        const off = state === "sent";
        const partial = !off && item.made_qty > 0 && itemBalance(item) > 0;
        return (
          <div key={item.id} className="border-t border-[#C5D1D6]">
            <div className={`flex gap-2.5 p-3 ${off ? "opacity-60" : ""}`}>
              <Photo src={item.image_url} name={item.name} size={56} />
              <div className="min-w-0">
                <div className={`text-[17px] font-semibold leading-snug ${off ? "line-through decoration-2" : ""}`}>
                  {partial && <s className="font-normal text-[#51646E]">{formatQty(item.quantity)}</s>} <span className="text-xl">{formatQty(partial ? itemBalance(item) : item.quantity)}</span>{partial ? " left" : ""} {item.name}
                </div>
                {(item.customisation ?? item.pack_size) && <div className="text-sm text-[#33444C]">{item.customisation ?? item.pack_size}</div>}
                {!off && <Pills item={item} />}
              </div>
            </div>
            <div className={`px-3 py-1.5 text-[15px] font-semibold ${STATUS.get(state) ?? ""}`}>{itemStatusText(order, item, state, now, board.tables)}</div>
          </div>
        );
      })}
      {!order.items.length && <p className="p-3">This order has no products to pack.</p>}
      {order.closed_at && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/70 text-2xl font-bold backdrop-blur-[3px]" style={{ color: order.closed_reason === "cancelled" ? "#B00018" : "#0B5530" }}>
          {order.closed_reason === "cancelled" ? "CANCELLED" : "COMPLETED"}
        </div>
      )}
    </button>
  );
}

function Quantity({ value, onChange, label, busy }: { value: string; onChange: (value: string) => void; label: string; busy: boolean }) {
  const step = (by: number) => { onChange(formatQty(Math.max(0, (Number(value) || 0) + by))); };
  return (
    <div className="flex gap-2">
      <button type="button" className={`${PLAIN} w-14 text-2xl`} disabled={busy} aria-label="One less" onClick={() => { step(-1); }}>−</button>
      <input className={`${FIELD} text-center text-xl font-semibold`} inputMode="decimal" disabled={busy} aria-label={label} value={value} onChange={(e) => { onChange(e.target.value.replace(/[^\d.]/g, "")); }} />
      <button type="button" className={`${PLAIN} w-14 text-2xl`} disabled={busy} aria-label="One more" onClick={() => { step(1); }}>+</button>
    </div>
  );
}

function ItemWork({ order, item, board, now, run, busy }: { order: FloorOrder; item: FloorItem; board: FloorBoard; now: number; run: Run; busy: boolean }) {
  const balance = itemBalance(item);
  const [made, setMade] = useState(() => formatQty(balance));
  const [customisation, setCustomisation] = useState(item.customisation ?? "");
  const [fixing, setFixing] = useState(false);
  const [correct, setCorrect] = useState(() => formatQty(item.made_qty));
  const itemId = item.id;
  const state = itemState(order, item);
  const toSend = item.made_qty - item.sent_qty;
  const over = Math.max(0, (Number(made) || 0) - balance);
  const lots = board.extra.filter((lot) => lot.product_id === item.product_id && balance > 0);
  const table = board.tables.find((t) => t.order_item_id === item.id);
  const missing = item.requests.filter((r) => r.status === "unavailable");

  return (
    <section className="border-t-4 border-[#E4EAEC] py-4">
      <div className="flex gap-3">
        <Photo src={item.image_url} name={item.name} size={84} />
        <div className="min-w-0 flex-1">
          <h3 className="text-lg font-semibold leading-snug" style={{ fontFamily: "inherit" }}>{item.name}</h3>
          {item.pack_size && <p className="text-sm text-[#33444C]">{item.pack_size}</p>}
          {item.customisation && <p className="mt-1 rounded bg-[#FFF0C4] px-2 py-1 text-[15px]">{item.customisation}</p>}
          <p className={`mt-1.5 inline-block rounded px-2 py-1 text-sm font-semibold ${STATUS.get(state) ?? ""}`}>{itemStatusText(order, item, state, now, board.tables)}</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-1.5 text-center">
        {([["ordered", item.quantity], ["made", item.made_qty], ["left", balance], ["sent", item.sent_qty]] as const).map(([label, value]) => (
          <div key={label} className={`flex flex-col-reverse rounded py-1.5 ${label === "left" && balance > 0 ? "bg-[#FFDFA6]" : "bg-[#F1F4F5]"}`}><dt className="text-sm">{label}</dt><dd className="text-xl font-semibold">{formatQty(value)}</dd></div>
        ))}
      </dl>

      <h4 className="mt-4 font-semibold">Material (BOM)</h4>
      {item.components.map((c, index) => <p key={index} className="flex justify-between gap-2 border-t border-[#E4EAEC] py-1 text-[15px]"><span>{c.name ?? "Unnamed material"}</span><span className="shrink-0">{formatQty(c.quantity)}{c.store ? `, ${c.store}` : ""}</span></p>)}
      {!item.components.length && <p className="text-sm text-[#51646E]">No material list is saved for this product. Both stores are asked.</p>}
      {item.requests.map((request) => (
        <div key={request.store} className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-t border-[#C5D1D6] py-1.5">
          <div><b className="font-semibold">{request.store}</b> <span className="text-[15px]">{requestText(request, now)}</span></div>
          {request.status === "ready" && board.can.floor && <button type="button" disabled={busy} className={GREEN} onClick={() => void run({ action: "collect", itemId, args: { store: request.store } }, `Collected from ${request.store}`)}>Collected</button>}
        </div>
      ))}

      {board.can.floor && state !== "sent" && (
        <div className="mt-3 grid gap-3">
          {!item.bom_sent_at && <button type="button" disabled={busy} className={PRIMARY} onClick={() => void run({ action: "send_bom", itemId }, "BOM sent to the stores")}>Send BOM to stores / सामान</button>}
          {missing.map((r) => <button key={r.store} type="button" disabled={busy} className={PLAIN} onClick={() => void run({ action: "send_bom", itemId, args: { store: r.store } }, `Asked ${r.store} again`)}>Ask {r.store} again</button>)}

          {lots.map((lot) => {
            const use = Math.min(lot.quantity_left, balance);
            return <button key={lot.id} type="button" disabled={busy} className={`${BUTTON} bg-[#FFE08A] text-[#241600]`} onClick={() => void run({ action: "use_extra", itemId, args: { extra_id: lot.id, quantity: use } }, `${formatQty(use)} used from extra stock`)}>Use {formatQty(use)} from extra stock{lot.location ? `, ${lot.location}` : ""}</button>;
          })}

          <form className="rounded-lg bg-[#EAF1FC] p-3" onSubmit={(event) => {
            event.preventDefault();
            void run({ action: "made", itemId, args: { quantity: Number(made) } }, over > 0 ? `Saved. ${formatQty(over)} went to extra stock` : "Saved")
              .then((saved) => { if (saved) setMade(formatQty(Math.max(0, balance - Number(made)))); });
          }}>
            <p className="mb-2 font-semibold">How many did you just make? / मात्रा</p>
            <Quantity busy={busy} value={made} onChange={setMade} label={`Quantity made of ${item.name}`} />
            <p className="my-2 text-[15px]">{over > 0 ? `${formatQty(over)} more than the order. They go to extra stock.` : `${formatQty(Math.max(0, balance - (Number(made) || 0)))} will be left after this.`}</p>
            <button type="submit" disabled={busy || !(Number(made) > 0)} className={`${PRIMARY} w-full`}>Save {formatQty(Number(made) || 0)} made</button>
          </form>

          {toSend > 0 && <button type="button" disabled={busy} className={GREEN} onClick={() => void run({ action: "send", itemId, args: { quantity: toSend } }, `${formatQty(toSend)} sent to Dispatch`)}>Send {formatQty(toSend)} to Dispatch / डिस्पैच</button>}

          <label className="text-[15px] font-semibold">Table
            <select className={`${FIELD} mt-1 font-normal`} disabled={busy} value={table?.code ?? ""} onChange={(e) => void run(e.target.value
              ? { action: "assign_table", itemId, args: { table: e.target.value } }
              : { action: "assign_table", args: { table: table?.code } }, "Table saved")}>
              <option value="">No table</option>
              {board.tables.map((t) => <option key={t.code} value={t.code}>{t.label}{t.order_item_id && t.order_item_id !== item.id ? " (busy, will be replaced)" : ""}</option>)}
            </select>
          </label>
          <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void run({ action: "set_item", itemId, args: { customisation } }, "Customisation saved"); }}>
            <label className="flex-1 text-[15px] font-semibold">Customisation<input className={`${FIELD} mt-1 font-normal`} maxLength={300} value={customisation} onChange={(e) => { setCustomisation(e.target.value); }} placeholder="Ribbon, label, message" /></label>
            <button type="submit" disabled={busy || customisation === (item.customisation ?? "")} className={PLAIN}>Save</button>
          </form>
          {item.made_qty > 0 && !fixing && <button type="button" className="justify-self-start py-2 text-[15px] underline" onClick={() => { setCorrect(formatQty(item.made_qty)); setFixing(true); }}>Correct a wrong count</button>}
          {fixing && (
            <form className="rounded-lg bg-[#F1F4F5] p-3" onSubmit={(event) => { event.preventDefault(); void run({ action: "correct_made", itemId, args: { quantity: Number(correct) } }, "Count corrected").then((saved) => { if (saved) setFixing(false); }); }}>
              <p className="mb-2 font-semibold">Total made for this order</p>
              <Quantity busy={busy} value={correct} onChange={setCorrect} label={`Correct total made of ${item.name}`} />
              <div className="mt-2 flex gap-2"><button type="submit" disabled={busy || correct === ""} className={PRIMARY}>Save total</button><button type="button" className={PLAIN} onClick={() => { setFixing(false); }}>Cancel</button></div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

function requestText(request: StoreRequest, now: number): string {
  switch (request.status) {
    case "requested": return `asked ${formatDuration(now - Date.parse(request.requested_at))} ago, no reply`;
    case "promised":
      if (!request.promised_at) return "promised, no time given";
      return Date.parse(request.promised_at) < now ? `promised ${factoryTime(request.promised_at)}, late` : `promised for ${factoryTime(request.promised_at)}`;
    case "ready": return "ready, pick it up";
    case "unavailable": return `not available${request.note ? `, ${request.note}` : ""}`;
    case "collected": return "received";
  }
}

/** datetime-local has no zone, so the factory's zone is written on both sides. */
const toLocalInput = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 16) : "");
const fromLocalInput = (value: string) => `${value}:00+05:30`;

function OrderDetail({ order, board, now, run, busy, onClose }: { order: FloorOrder; board: FloorBoard; now: number; run: Run; busy: boolean; onClose: () => void }) {
  const source = SOURCES[order.source];
  const [due, setDue] = useState(() => toLocalInput(order.due_at));
  const unsent = order.items.filter((i) => !i.bom_sent_at && i.sent_qty < i.quantity);
  const orderId = order.id;
  const sendAll = async () => {
    for (const item of unsent) if (!(await run({ action: "send_bom", itemId: item.id }, `BOM sent for ${item.name}`))) break;
  };
  return (
    <div className="bg-white">
      <div className="sticky top-0 z-10 flex min-h-14 items-center justify-between gap-2 px-4 text-lg font-semibold uppercase" style={{ background: source.from, color: source.ink }}>
        <span>{source.label}</span><span className="truncate">{order.order_number}</span>
        <button type="button" onClick={onClose} aria-label="Close order" className="-mr-2 flex h-12 w-12 items-center justify-center"><FloorIcon name="cross" size={22} /></button>
      </div>
      <div className="px-4 pb-24 lg:pb-6">
        <div className="py-3"><DueText order={order} now={now} board={board} /></div>
        {order.closed_at && <p className="mb-3 rounded bg-[#E4EAEC] p-3 font-semibold">{order.closed_reason === "cancelled" ? "Cancelled. Stop work and return the material." : "Completed. Nothing left to do."}</p>}
        {board.can.floor && !order.closed_at && (
          <div className="grid gap-3 pb-4">
            {!order.accepted_at && <button type="button" disabled={busy} className={PRIMARY} onClick={() => void run({ action: "accept", orderId }, "Order accepted")}>Accept order</button>}
            {unsent.length > 1 && <button type="button" disabled={busy} className={PRIMARY} onClick={() => { void sendAll(); }}>Send BOM for all {unsent.length} products</button>}
            <details className="rounded-lg bg-[#F1F4F5] p-3">
              <summary className="min-h-8 cursor-pointer font-semibold">Source, dispatch time and priority</summary>
              <div className="mt-2 grid gap-3">
                <label className="text-[15px] font-semibold">Order source
                  <select className={`${FIELD} mt-1 font-normal`} disabled={busy} value={order.source} onChange={(e) => void run({ action: "set_order", orderId, args: { source: e.target.value } }, "Source saved")}>{Object.entries(SOURCES).map(([key, source]) => <option key={key} value={key}>{source.label}</option>)}</select>
                </label>
                <form className="flex items-end gap-2" onSubmit={(event) => { event.preventDefault(); void run({ action: "set_order", orderId, args: { at: fromLocalInput(due) } }, "Dispatch time saved"); }}>
                  <label className="min-w-0 flex-1 text-[15px] font-semibold">Dispatch by<input type="datetime-local" className={`${FIELD} mt-1 font-normal`} value={due} onChange={(e) => { setDue(e.target.value); }} /></label>
                  <button type="submit" disabled={busy || !due} className={PLAIN}>Save</button>
                </form>
                <button type="button" disabled={busy} className={PLAIN} onClick={() => void run({ action: "set_order", orderId, args: { priority: !order.priority } }, order.priority ? "Priority removed" : "Marked as priority")}>{order.priority ? "Remove priority" : "Mark as priority"}</button>
              </div>
            </details>
          </div>
        )}
        {order.items.map((item) => <ItemWork key={item.id} order={order} item={item} board={board} now={now} run={run} busy={busy || !!order.closed_at} />)}
      </div>
    </div>
  );
}

function StoreRow({ order, item, request, board, now, run, busy }: { order: FloorOrder; item: FloorItem; request: StoreRequest; board: FloorBoard; now: number; run: Run; busy: boolean }) {
  const [note, setNote] = useState("");
  const [time, setTime] = useState("");
  const { store } = request;
  const material = item.components.filter((c) => c.store === store);
  const reply = (status: string, at?: string) => void run({ action: "store_reply", itemId: item.id, args: { store, status, ...(at ? { at } : {}), ...(note.trim() ? { note: note.trim() } : {}) } }, "Packing can see your answer");
  const timing = orderTiming(order, now, board.emergency_minutes);
  return (
    <article className="rounded-lg border-4 bg-white p-3" style={{ borderColor: timing.today ? "#FF1F3D" : "#C5D1D6" }}>
      <div className="flex gap-3">
        <Photo src={item.image_url} name={item.name} size={64} />
        <div className="min-w-0"><div className="text-lg font-semibold leading-snug">{formatQty(item.quantity)} {item.name}</div><div className="text-[15px]">{order.order_number}, dispatch {timing.small && order.due_time_set ? `${timing.small} ` : ""}{timing.big}</div><div className="text-[15px] font-semibold">{store} {requestText(request, now)}</div></div>
      </div>
      {material.length > 0 && <ul className="mt-2 border-t border-[#C5D1D6] pt-2">{material.map((c, i) => <li key={i} className="flex justify-between gap-2"><span>{c.name ?? "Unnamed material"}</span><b className="font-semibold">{formatQty(c.quantity)}</b></li>)}</ul>}
      {request.note && request.status !== "unavailable" && <p className="mt-2 rounded bg-[#FFF0C4] px-2 py-1">{request.note}</p>}
      {canReply(board, store) && request.status !== "ready" && (
        <div className="mt-3 grid gap-2">
          <button type="button" disabled={busy} className={GREEN} onClick={() => { reply("ready"); }}>Ready for pick-up</button>
          <div className="grid grid-cols-3 gap-2">{[15, 30, 60].map((minutes) => <button key={minutes} type="button" disabled={busy} className={`${PLAIN} whitespace-nowrap px-0 text-[15px]`} onClick={() => { reply("promised", new Date(now + minutes * 60_000).toISOString()); }}>In {minutes} min</button>)}</div>
          <details><summary className="min-h-10 cursor-pointer py-2 text-[15px] underline">Another time, or not available</summary>
            <div className="grid gap-2">
              <div className="flex gap-2"><input type="datetime-local" aria-label="Ready at" className={FIELD} value={time} onChange={(e) => { setTime(e.target.value); }} /><button type="button" disabled={busy || !time} className={PLAIN} onClick={() => { reply("promised", fromLocalInput(time)); }}>Promise</button></div>
              <input className={FIELD} maxLength={300} aria-label="Note for Packing" placeholder="Note for Packing" value={note} onChange={(e) => { setNote(e.target.value); }} />
              <button type="button" disabled={busy} className={`${BUTTON} bg-[#101A1E] text-white`} onClick={() => { reply("unavailable"); }}>Not available</button>
            </div>
          </details>
        </div>
      )}
      {request.status === "ready" && <p className="mt-2 font-semibold text-[#0B5530]">Waiting for Packing to collect it.</p>}
    </article>
  );
}

/** The owner's 3PGS home: what to do next and four counters. RGS gets the same. */
function StoreHome({ board, stores, now }: { board: FloorBoard; stores: StoreCode[]; now: number }) {
  const rows = stores.flatMap((store) => packingRows(board, store, now).map((row) => ({ ...row, store })));
  const next = rows.filter((r) => r.tone !== "ready").sort((a, b) => Number(b.today) - Number(a.today) || Number(b.tone === "late") - Number(a.tone === "late"))[0];
  const count = storeCounters(rows);
  return (
    <div className="mb-5 grid gap-3">
      {next && (
        <div className="rounded-xl bg-[#F2EBDB] p-4">
          <p className="text-sm font-semibold text-[#4B5233]">What should I do next?</p>
          <p className="text-2xl font-semibold">{next.status === "NOT AVAILABLE" ? "Find stock for" : "Prepare"} {next.reference}</p>
          <p>{next.store}, {next.availability}, dispatch {next.dispatch || "date not set"}</p>
        </div>
      )}
      <dl className="grid grid-cols-4 gap-2 text-center">
        {([["due today", count.today, "text-[#B00018]"], ["ready", count.ready, "text-[#0B5530]"], ["partial", count.partial, "text-[#8F5200]"], ["delayed", count.delayed, "text-[#B00018]"]] as const).map(([label, value, colour]) => (
          <div key={label} className="flex flex-col-reverse rounded-lg bg-white py-2"><dt className="text-sm">{label}</dt><dd className={`text-2xl font-semibold ${colour}`}>{value}</dd></div>
        ))}
      </dl>
      <nav aria-label="Store pages" className="flex flex-wrap gap-2">
        {stores.includes("3PGS") && board.can["3PGS"] && <><Link className={`${PLAIN} flex items-center`} to="/admin/3pgs-procurement-queue">3PGS stock and purchases</Link><Link className={`${PLAIN} flex items-center`} to="/admin/inventory-receiving">Receive goods</Link></>}
        {stores.includes("RGS") && board.can.RGS && <Link className={`${PLAIN} flex items-center`} to="/admin/ready-goods">RGS stock</Link>}
      </nav>
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="rounded-lg bg-white p-6 text-lg">{children}</p>;

export default function PackingFloor() {
  const { board, error, updatedAt, now, soundOn, toggleSound, play, run: send } = usePackingFloor();
  const [chosenTab, setTab] = useState<Tab | null>(null);
  const [filter, setFilter] = useState<FloorFilter>("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [number, setNumber] = useState("");

  const run: Run = async (command, done) => {
    setBusy(true);
    try {
      const result = await send(command);
      if (result.ok === false) {
        toast.error(result.message);
        return false;
      }
      if (done) toast.success(done);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const jobs = useMemo(() => (board ? nextJobs(board, now) : []), [board, now]);
  const shell = (children: ReactNode) => <div className="min-h-screen bg-[#E9EEF0] text-[#101A1E]" style={{ fontFamily: "Inter, 'Segoe UI', sans-serif" }}>{children}</div>;
  if (!board) {
    return shell(<div className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center text-xl">{error ? <><p role="alert">{error}</p><Link className="underline" to="/admin">Back to Central</Link></> : <p>Loading orders</p>}</div>);
  }

  // Store staff open on their requests, the department on what to do next.
  const storeOnly = !board.can.floor && (board.can.RGS || board.can["3PGS"]);
  const tab = chosenTab ?? (storeOnly ? "stores" : "now");
  const open = board.orders.filter((o) => !o.closed_at);
  const orders = sortOrders(board.orders.filter((o) => matchesFilter(o, filter, now, board.emergency_minutes)), now, board.emergency_minutes);
  const detail = board.orders.find((o) => o.id === openId);
  const myStores = (["RGS", "3PGS"] as StoreCode[]).filter((s) => board.can.floor || canReply(board, s));
  const requests = sortOrders(open, now, board.emergency_minutes).flatMap((order) => order.items.flatMap((item) => item.requests
    .filter((r) => r.status !== "collected" && myStores.includes(r.store)).map((request) => ({ order, item, request }))));
  const waiting = requests.filter((r) => r.request.status !== "ready").length;
  // Hindi words are the ones on the owner's handheld design.
  const tabs: { key: Tab; label: string; hindi: string; count?: number }[] = [
    { key: "now", label: "Do now", hindi: "अभी करें", count: jobs.length }, { key: "orders", label: "Orders", hindi: "ऑर्डर", count: open.length },
    { key: "stores", label: "Stores", hindi: "सामान", count: waiting }, { key: "extra", label: "Extra", hindi: "स्टॉक", count: board.extra.length }, { key: "today", label: "Today", hindi: "आज" },
  ];

  return shell(
    <>
      <header className="sticky top-0 z-20 flex min-h-16 items-center gap-2 bg-[#101A1E] px-4 text-white">
        <div className="min-w-0 py-2"><h1 className="truncate text-lg font-semibold" style={{ fontFamily: "inherit" }}>Packing &amp; Assembly</h1><p className="truncate text-sm text-[#C5D1D6]">In charge: {board.in_charge?.name ?? "nobody yet"}</p></div>
        <nav aria-label="Sections" className="fixed inset-x-0 bottom-0 z-20 flex bg-[#101A1E] lg:static lg:ml-6">
          {tabs.map((t) => (
            <button key={t.key} type="button" aria-current={tab === t.key ? "page" : undefined} onClick={() => { setTab(t.key); setOpenId(null); }}
              className={`flex min-h-14 flex-1 flex-col items-center justify-center whitespace-nowrap text-[14px] lg:flex-none lg:text-[15px] font-semibold lg:min-h-11 lg:flex-row lg:gap-1.5 lg:rounded-md lg:px-4 ${tab === t.key ? "bg-white text-[#101A1E]" : ""}`}>
              <span>{t.label}{t.count !== undefined && <span className="tabular-nums"> {t.count}</span>}</span><span lang="hi" className="text-[13px] font-medium leading-4 opacity-80">{t.hindi}</span>
            </button>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 gap-2">
          {board.can.floor && !board.in_charge?.is_me && <button type="button" disabled={busy} className="min-h-11 rounded-md bg-white px-3 text-[15px] font-semibold text-[#101A1E]" onClick={() => void run({ action: "take_charge" }, "You are in charge now")}>Take charge</button>}
          <button type="button" aria-pressed={soundOn} aria-label={soundOn ? "Buzzer on" : "Buzzer off"} className={`flex min-h-11 w-11 items-center justify-center rounded-md border-2 ${soundOn ? "border-[#3DF58A] text-[#3DF58A]" : "border-[#8FA1A9]"}`} onClick={() => void toggleSound(!soundOn).then((on) => { if (on) play("ready"); })}><FloorIcon name={soundOn ? "sound" : "mute"} size={22} weight={2.4} /></button>
          <Link to="/admin" className="hidden min-h-11 items-center rounded-md border-2 border-[#8FA1A9] px-3 text-[15px] font-semibold sm:flex">Central</Link>
        </div>
      </header>
      {error && <p role="alert" className="bg-[#FFC04D] px-4 py-2 font-semibold">{error} {updatedAt ? `Showing ${factoryTime(updatedAt)}.` : ""}</p>}

      <div className="lg:flex lg:items-start">
        <main className="min-w-0 flex-1 p-3 pb-24 lg:p-4">
          {tab === "now" && (
            <div className="grid gap-2">
              <h2 className="text-xl font-semibold" style={{ fontFamily: "inherit" }}>Do these in order</h2>
              {jobs.map((job, index) => (
                <button key={job.key} type="button" onClick={() => { setOpenId(job.order.id); }} className="flex items-center gap-3 rounded-lg border-l-8 bg-white p-3 text-left" style={{ borderColor: SOURCES[job.order.source].from }}>
                  <b className="w-7 shrink-0 text-center text-xl font-semibold">{index + 1}</b><Photo src={job.item.image_url} name={job.item.name} size={52} />
                  <span className="min-w-0 flex-1"><b className="block text-lg font-semibold">{job.text}</b><span className="block">{formatQty(itemBalance(job.item) || job.item.made_qty - job.item.sent_qty)} {job.item.name}, {job.order.order_number}</span></span>
                  <span className="shrink-0 text-right text-sm">{orderTiming(job.order, now, board.emergency_minutes).left}</span>
                </button>
              ))}
              {!jobs.length && <Empty>Nothing to do right now. New orders appear here by themselves.</Empty>}
            </div>
          )}

          {tab === "orders" && (
            <>
              <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
                {FLOOR_FILTERS.map((f) => <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => { setFilter(f.key); }} className={`min-h-11 shrink-0 rounded-md border-2 px-3 font-semibold ${filter === f.key ? "border-[#101A1E] bg-[#101A1E] text-white" : "border-[#C5D1D6] bg-white"}`}>{f.label} {board.orders.filter((o) => matchesFilter(o, f.key, now, board.emergency_minutes)).length}</button>)}
              </div>
              <div className={`grid gap-4 md:grid-cols-2 ${detail ? "" : "xl:grid-cols-3"}`}>{orders.map((order) => <OrderCard key={order.id} order={order} board={board} now={now} selected={order.id === openId} onOpen={() => { setOpenId(order.id); }} />)}</div>
              {!orders.length && <Empty>No orders in this view.</Empty>}
              {board.can.floor && (
                <form className="mt-5 flex max-w-md items-end gap-2" onSubmit={(event: FormEvent) => { event.preventDefault(); void run({ action: "add_order", args: { order_number: number.trim() } }, "Order added").then((saved) => { if (saved) setNumber(""); }); }}>
                  <label className="flex-1 text-[15px] font-semibold">Order missing? Add it by number<input className={`${FIELD} mt-1 font-normal`} disabled={busy} value={number} onChange={(e) => { setNumber(e.target.value); }} /></label>
                  <button type="submit" disabled={busy || !number.trim()} className={PLAIN}>Add</button>
                </form>
              )}
            </>
          )}

          {tab === "stores" && <StoreHome board={board} stores={myStores} now={now} />}
          {tab === "stores" && (
            <div className="grid gap-5 lg:grid-cols-2">
              {myStores.map((store) => {
                const rows = requests.filter((r) => r.request.store === store);
                return (
                  <section key={store}><h2 className="mb-2 text-xl font-semibold" style={{ fontFamily: "inherit" }}>{store === "RGS" ? "Ready goods (RGS)" : "Third party (3PGS)"}, {rows.length} open</h2>
                    <div className="grid gap-3">{rows.map((r) => <StoreRow key={r.item.id} {...r} board={board} now={now} run={run} busy={busy} />)}{!rows.length && <Empty>No open requests.</Empty>}</div>
                  </section>
                );
              })}
            </div>
          )}

          {tab === "extra" && (
            <div className="grid gap-2">
              <h2 className="text-xl font-semibold" style={{ fontFamily: "inherit" }}>Extra stock built. Use this first</h2>
              {board.extra.map((lot) => {
                const use = ordersForExtra(board, lot);
                return (
                  <div key={lot.id} className="flex flex-wrap items-center gap-3 rounded-lg bg-white p-3">
                    <Photo src={lot.image_url} name={lot.name} size={64} />
                    <div className="min-w-0 flex-1"><b className="block text-lg font-semibold">{lot.name}</b><span>{[lot.location, `made ${factoryDay(lot.built_at)}`].filter(Boolean).join(", ")}</span></div>
                    <b className="text-2xl font-semibold">{formatQty(lot.quantity_left)}</b>
                    {use[0] && <button type="button" className={GREEN} onClick={() => { setTab("orders"); setOpenId(use[0].id); }}>Use for {use[0].order_number}</button>}
                  </div>
                );
              })}
              {!board.extra.length && <Empty>No extra stock. Anything made above an order shows here.</Empty>}
            </div>
          )}

          {tab === "today" && (
            <div className="rounded-lg bg-white p-4">
              <h2 className="text-xl font-semibold" style={{ fontFamily: "inherit" }}>Made today, {factoryDay(now)}</h2>
              <table className="mt-3 w-full text-left text-lg"><thead><tr className="text-[15px]"><th className="py-2">Product</th><th className="text-right">Made</th><th className="text-right">Sent</th></tr></thead>
                <tbody>{board.today.map((row) => <tr key={row.name} className="border-t border-[#C5D1D6]"><td className="py-2.5 pr-2">{row.name}</td><td className="text-right font-semibold tabular-nums">{formatQty(row.made ?? 0)}</td><td className="text-right tabular-nums">{formatQty(row.sent ?? 0)}</td></tr>)}</tbody></table>
              {!board.today.length && <p className="mt-3 text-lg">Nothing recorded yet today.</p>}
            </div>
          )}
        </main>
        {detail && (
          <aside aria-label={`Order ${detail.order_number}`} className="fixed inset-0 z-30 overflow-y-auto bg-white lg:sticky lg:inset-auto lg:top-16 lg:z-0 lg:h-[calc(100vh-4rem)] lg:w-[420px] lg:shrink-0 lg:border-l-2 lg:border-[#C5D1D6]">
            <OrderDetail key={detail.id} order={detail} board={board} now={now} run={run} busy={busy} onClose={() => { setOpenId(null); }} />
          </aside>
        )}
      </div>
    </>,
  );
}

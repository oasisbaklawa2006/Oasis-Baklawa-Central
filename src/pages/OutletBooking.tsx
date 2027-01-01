import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { signOutAndClearSession } from "@/utils/authSession";
import { actionKeys, bookingDetails, bookingSummary, isOpenBooking, istDate, supplyLabel, outletApi, parseQty, type Booking, type OutletContext, type StockItem } from "@/lib/outlet3pgs/outletBooking";
import { card, goldButton, plainButton, qtyInput } from "@/components/outlet3pgs/styles";

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
const itemKey = (item: StockItem) => `${item.product_id}:${item.sku}`;

/** Where outlets and sales book 3PGS stock and packing material, follow it, and confirm what arrived. */
export default function OutletBooking() {
  const navigate = useNavigate();
  const [context, setContext] = useState<OutletContext | null>(null);
  const [items, setItems] = useState<StockItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [quantities, setQuantities] = useState<Partial<Record<string, string>>>({});
  const [received, setReceived] = useState<Partial<Record<string, string>>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [orderNumber, setOrderNumber] = useState("");
  const [dispatchDate, setDispatchDate] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const keys = useRef(actionKeys());

  const load = useCallback(async () => {
    try {
      const own = await outletApi.context();
      setContext(own);
      if (own.outlet_code || own.is_sales_booker) {
        const [stock, mine] = await Promise.all([outletApi.items(), outletApi.bookings()]);
        setItems(stock);
        setBookings(mine);
      }
      setError(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (action: string, work: (key: string) => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await work(keys.current.for(action));
      keys.current.done(action);
      toast.success(done);
      return true;
    } catch (e) {
      toast.error(message(e));
      return false;
    } finally {
      await load();
      setBusy(false);
    }
  };

  const chosen = items.flatMap((item) => {
    const qty = parseQty(quantities[itemKey(item)] ?? "");
    return qty === null ? [] : [{ item, qty }];
  });
  // A limited edition cannot be bought again, so it cannot be asked for beyond what is free.
  const maxFor = (item: StockItem) => (item.supply_type === "limited" ? item.available_qty : undefined);
  const invalid = items.some((item) => (quantities[itemKey(item)] ?? "").trim() !== "" && parseQty(quantities[itemKey(item)] ?? "", { max: maxFor(item) }) === null);
  const missingOrder = !orderNumber.trim() || !dispatchDate || dispatchDate < istDate();
  const tooSoon = dispatchDate
    ? chosen.filter(({ item, qty }) => item.supply_type === "replenishable" && qty > item.available_qty && dispatchDate < istDate(item.lead_time_days ?? 0))
    : [];

  const send = async () => {
    // One item at a time: a failure leaves the rest typed in, and what was booked is cleared.
    for (const { item, qty } of chosen) {
      const ok = await run(`book:${itemKey(item)}:${qty}:${orderNumber.trim()}:${dispatchDate}`,
        (key) => outletApi.book(item, qty, key, { orderNumber, dispatchDate, note }), `Booked ${item.product_name}`);
      if (!ok) return;
      setQuantities((current) => ({ ...current, [itemKey(item)]: "" }));
    }
    setOrderNumber("");
    setDispatchDate("");
    setNote("");
  };

  const shown = items.filter((item) => `${item.product_name} ${item.sku}`.toLowerCase().includes(search.trim().toLowerCase()));

  const sales = context?.is_sales_booker === true;
  const canBook = Boolean(context?.outlet_code) || sales;

  return (
    <div className="appverse-shell min-h-screen bg-[#F7F5EF] font-ui">
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 pb-72 sm:pb-48">
        <header className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#1C1915]">{sales ? "Packing material" : context?.outlet_name ?? "Booking"}</h1>
            <p className="text-sm text-[#6B6358]">{sales ? "Book from the 3PGS store" : "Stock from the 3PGS store"}</p>
          </div>
          {sales
            ? <Link to="/sales/dashboard" className={`${plainButton} inline-flex items-center`}>Back to sales</Link>
            : <button type="button" className={plainButton} onClick={() => { void signOutAndClearSession().then(() => { navigate("/splash"); }); }}>Sign out</button>}
        </header>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-4 py-3 text-sm text-red-600">
            <span>{error}</span>
            <button type="button" className={plainButton} onClick={() => { void load(); }}>Try again</button>
          </div>
        )}
        {!loaded && <p className="text-sm text-[#6B6358]">Loading…</p>}
        {loaded && !error && context && !canBook && (
          <p className={`${card} text-sm text-[#6B6358]`}>This login cannot book yet. An outlet login has to be linked to its outlet by an admin.</p>
        )}

        {canBook && (
          <>
            <section aria-label="Book stock" className="space-y-2">
              <h2 className="text-sm font-semibold uppercase text-[#6B6358]">Catalogue</h2>
              {!error && items.length === 0 && <p className={`${card} text-sm text-[#6B6358]`}>The 3PGS store has not put any items in the catalogue yet.</p>}
              {items.length > 8 && (
                <input type="search" aria-label="Search items" placeholder="Search items" value={search} onChange={(e) => { setSearch(e.target.value); }}
                  className="min-h-11 w-full rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
              )}
              {shown.map((item, index) => (
                <Fragment key={itemKey(item)}>
                  {shown[index - 1]?.item_kind !== item.item_kind && (
                    <h3 className="pt-1 text-sm font-semibold text-[#1C1915]">{item.item_kind === "gift" ? "Gift products" : "Packing material"}</h3>
                  )}
                  <div className={`${card} flex items-center gap-3`}>
                    {item.image_url
                      ? <img src={item.image_url} alt="" loading="lazy" className="h-16 w-16 shrink-0 rounded-lg object-cover" />
                      : <div aria-hidden="true" className="h-16 w-16 shrink-0 rounded-lg bg-[#F1ECDF]" />}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-[#1C1915]">{item.product_name}</p>
                      <p className="text-sm text-[#6B6358]">{item.sku}</p>
                      <p className="text-sm text-[#6B6358]">{supplyLabel(item)}</p>
                    </div>
                    <input inputMode="decimal" aria-label={`Quantity of ${item.product_name}`} placeholder="Qty" className={qtyInput}
                      disabled={item.supply_type === "limited" && item.available_qty <= 0}
                      value={quantities[itemKey(item)] ?? ""} onChange={(e) => { setQuantities((current) => ({ ...current, [itemKey(item)]: e.target.value })); }} />
                  </div>
                </Fragment>
              ))}
            </section>

            <section aria-label="My bookings" className="space-y-2">
              <h2 className="text-sm font-semibold uppercase text-[#6B6358]">Bookings</h2>
              {!error && bookings.length === 0 && <p className={`${card} text-sm text-[#6B6358]`}>Nothing booked yet.</p>}
              {bookings.map((booking) => (
                <div key={booking.reservation_id} className={`${card} space-y-2`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#1C1915]">{booking.product_name ?? booking.sku}</p>
                      <p className="text-sm text-[#5D564B]">{bookingSummary(booking)}</p>
                      {bookingDetails(booking) && <p className="text-sm text-[#5D564B]">{bookingDetails(booking)}</p>}
                      {!booking.is_mine && <p className="text-xs font-semibold text-[#6B6358]">{booking.outlet_name}</p>}
                      <p className="text-xs text-[#6B6358]">{new Date(booking.booked_at).toLocaleString("en-GB", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
                    </div>
                    {isOpenBooking(booking) && (
                      <button type="button" disabled={busy} className={plainButton}
                        onClick={() => {
                          if (confirming !== booking.reservation_id) { setConfirming(booking.reservation_id); return; }
                          setConfirming(null);
                          void run(`cancel:${booking.reservation_id}`, (key) => outletApi.cancel(booking.reservation_id, key), "Booking cancelled");
                        }}>
                        {confirming === booking.reservation_id ? "Tap again to cancel" : "Cancel"}
                      </button>
                    )}
                  </div>
                  {booking.is_mine && booking.unconfirmed.map((delivery) => {
                    const typed = received[delivery.issue_id] ?? String(delivery.qty);
                    const qty = parseQty(typed, { max: delivery.qty, allowZero: true });
                    return (
                      <div key={delivery.issue_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F7F5EF] p-2 text-sm">
                        <span>{delivery.qty} sent to you. How many arrived?</span>
                        <span className="flex gap-2">
                          <input inputMode="decimal" aria-label={`Quantity received of ${booking.product_name ?? booking.sku}`} className={qtyInput}
                            value={typed} onChange={(e) => { setReceived((current) => ({ ...current, [delivery.issue_id]: e.target.value })); }} />
                          <button type="button" disabled={busy || qty === null} className={goldButton}
                            onClick={() => { if (qty !== null) void run(`confirm:${delivery.issue_id}:${qty}`, (key) => outletApi.confirm(delivery.issue_id, qty, key), "Delivery confirmed"); }}>
                            Confirm
                          </button>
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </section>
          </>
        )}
      </main>

      {chosen.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 border-t border-[#E3DCCB] bg-white/90 p-3 backdrop-blur">
          <div className="mx-auto mb-2 grid max-w-3xl gap-2 sm:grid-cols-3">
            <input aria-label="Order number" maxLength={60} placeholder="Order number (required)" value={orderNumber}
              onChange={(e) => { setOrderNumber(e.target.value); }} className="min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
            <label className="flex items-center gap-2 text-sm text-[#5D564B]">Dispatch date
              <input type="date" min={istDate()} value={dispatchDate} onChange={(e) => { setDispatchDate(e.target.value); }} className="min-h-11 flex-1 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
            </label>
            <input aria-label="Note" maxLength={500} placeholder={sales ? "Customer (optional)" : "Note (optional)"} value={note}
              onChange={(e) => { setNote(e.target.value); }} className="min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
          </div>
          {tooSoon.length > 0 && (
            <p role="status" className="mx-auto mb-2 max-w-3xl text-sm font-semibold text-amber-700">
              Restock may not arrive by the dispatch date: {tooSoon.map(({ item }) => item.product_name).join(", ")}.
            </p>
          )}
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[#1C1915]">{chosen.length} {chosen.length === 1 ? "item" : "items"}{invalid ? " · check the quantities" : missingOrder ? " · add order number and date" : ""}</p>
            <button type="button" disabled={busy || invalid || missingOrder} className={goldButton} onClick={() => { void send(); }}>{busy ? "Booking…" : "Book"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

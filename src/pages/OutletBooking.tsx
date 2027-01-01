import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { signOutAndClearSession } from "@/utils/authSession";
import { actionKeys, bookingSummary, isOpenBooking, outletApi, parseQty, type Booking, type OutletContext, type StockItem } from "@/lib/outlet3pgs/outletBooking";
import { card, goldButton, plainButton, qtyInput } from "@/components/outlet3pgs/styles";

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
const itemKey = (item: StockItem) => `${item.product_id}:${item.sku}`;

/** The outlet manager's one screen: book 3PGS stock, follow it, and confirm what arrived. */
export default function OutletBooking() {
  const navigate = useNavigate();
  const [context, setContext] = useState<OutletContext | null>(null);
  const [items, setItems] = useState<StockItem[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [quantities, setQuantities] = useState<Partial<Record<string, string>>>({});
  const [received, setReceived] = useState<Partial<Record<string, string>>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const keys = useRef(actionKeys());

  const load = useCallback(async () => {
    try {
      const own = await outletApi.context();
      setContext(own);
      if (own.outlet_code) {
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
  const invalid = items.some((item) => (quantities[itemKey(item)] ?? "").trim() !== "" && parseQty(quantities[itemKey(item)]) === null);

  const send = async () => {
    // One item at a time: a failure leaves the rest typed in, and what was booked is cleared.
    for (const { item, qty } of chosen) {
      const ok = await run(`book:${itemKey(item)}:${qty}`, (key) => outletApi.book(item, qty, key), `Booked ${item.product_name}`);
      if (!ok) return;
      setQuantities((current) => ({ ...current, [itemKey(item)]: "" }));
    }
  };

  const shown = items.filter((item) => `${item.product_name} ${item.sku}`.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="appverse-shell min-h-screen bg-[#F7F5EF] font-ui">
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-5 pb-28">
        <header className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-[#1C1915]">{context?.outlet_name ?? "Outlet"}</h1>
            <p className="text-sm text-[#6B6358]">Stock from the 3PGS store</p>
          </div>
          <button type="button" className={plainButton} onClick={() => { void signOutAndClearSession().then(() => { navigate("/splash"); }); }}>Sign out</button>
        </header>

        {error && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-4 py-3 text-sm text-red-600">
            <span>{error}</span>
            <button type="button" className={plainButton} onClick={() => { void load(); }}>Try again</button>
          </div>
        )}
        {!loaded && <p className="text-sm text-[#6B6358]">Loading…</p>}
        {loaded && !error && context && !context.outlet_code && (
          <p className={`${card} text-sm text-[#6B6358]`}>This login is not linked to an outlet yet. Ask an admin to link it.</p>
        )}

        {context?.outlet_code && (
          <>
            <section aria-label="Book stock" className="space-y-2">
              <h2 className="text-sm font-semibold uppercase text-[#6B6358]">Book stock</h2>
              {!error && items.length === 0 && <p className={`${card} text-sm text-[#6B6358]`}>The 3PGS store has no stock recorded yet.</p>}
              {items.length > 8 && (
                <input type="search" aria-label="Search items" placeholder="Search items" value={search} onChange={(e) => { setSearch(e.target.value); }}
                  className="min-h-11 w-full rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
              )}
              {shown.map((item) => (
                <div key={itemKey(item)} className={`${card} flex items-center justify-between gap-3`}>
                  <div>
                    <p className="font-semibold text-[#1C1915]">{item.product_name}</p>
                    <p className="text-sm text-[#6B6358]">{item.sku} · {item.available_qty > 0 ? `${item.available_qty} free` : "none free, will wait"}</p>
                  </div>
                  <input inputMode="decimal" aria-label={`Quantity of ${item.product_name}`} placeholder="Qty" className={qtyInput}
                    value={quantities[itemKey(item)] ?? ""} onChange={(e) => { setQuantities((current) => ({ ...current, [itemKey(item)]: e.target.value })); }} />
                </div>
              ))}
            </section>

            <section aria-label="My bookings" className="space-y-2">
              <h2 className="text-sm font-semibold uppercase text-[#6B6358]">My bookings</h2>
              {!error && bookings.length === 0 && <p className={`${card} text-sm text-[#6B6358]`}>Nothing booked yet.</p>}
              {bookings.map((booking) => (
                <div key={booking.reservation_id} className={`${card} space-y-2`}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#1C1915]">{booking.product_name ?? booking.sku}</p>
                      <p className="text-sm text-[#5D564B]">{bookingSummary(booking)}</p>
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
                  {booking.unconfirmed.map((delivery) => {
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
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <p className="text-sm font-semibold text-[#1C1915]">{chosen.length} {chosen.length === 1 ? "item" : "items"}{invalid ? " · check the quantities" : ""}</p>
            <button type="button" disabled={busy || invalid} className={goldButton} onClick={() => { void send(); }}>{busy ? "Booking…" : "Book"}</button>
          </div>
        </div>
      )}
    </div>
  );
}

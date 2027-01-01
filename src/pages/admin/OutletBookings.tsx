import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import OutletLoginsPanel from "@/components/outlet3pgs/OutletLoginsPanel";
import PackingItemsPanel from "@/components/outlet3pgs/PackingItemsPanel";
import { card, goldButton, plainButton, qtyInput } from "@/components/outlet3pgs/styles";
import { actionKeys, bookingDetails, bookingSummary, isOpenBooking, outletApi, parseQty, type Booking } from "@/lib/outlet3pgs/outletBooking";

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/** The 3PGS store's list of what outlets and sales have booked: hold, send, cancel. */
export default function OutletBookings() {
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [canAssign, setCanAssign] = useState(false);
  const [isStore, setIsStore] = useState(false);
  const [sendQty, setSendQty] = useState<Partial<Record<string, string>>>({});
  const [confirming, setConfirming] = useState<string | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const keys = useRef(actionKeys());

  const load = useCallback(async () => {
    try {
      const [context, rows] = await Promise.all([outletApi.context(), outletApi.bookings()]);
      setCanAssign(context.can_assign_logins);
      setIsStore(context.is_store_operator);
      setBookings(rows);
      setError(null);
    } catch (e) {
      setError(message(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { clearInterval(timer); };
  }, [load]);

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

  const open = (bookings ?? []).filter(isOpenBooking);
  const closed = (bookings ?? []).filter((booking) => !isOpenBooking(booking));

  return (
    <div className="mx-auto grid max-w-4xl gap-4 p-4">
      <header>
        <h1 className="text-2xl font-bold text-[#1C1915]">3PGS bookings</h1>
        <p className="text-sm text-[#6B6358]">Stock and packing material that outlets and sales have asked for</p>
      </header>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-white px-4 py-3 text-sm text-red-600">
          <span>{error}{bookings ? " Showing the last update." : ""}</span>
          <button type="button" className={plainButton} onClick={() => { void load(); }}>Try again</button>
        </div>
      )}
      {!bookings && !error && <p className="text-sm text-[#6B6358]">Loading…</p>}
      {bookings && open.length === 0 && <p className={`${card} text-sm text-[#6B6358]`}>Nobody is waiting for stock.</p>}

      {open.map((booking) => {
        const typed = sendQty[booking.reservation_id] ?? String(booking.held_qty);
        const qty = parseQty(typed, { max: booking.held_qty });
        const name = booking.product_name ?? booking.sku;
        return (
          <article key={booking.reservation_id} className={`${card} flex flex-wrap items-center justify-between gap-3`}>
            <div>
              <p className="font-semibold text-[#1C1915]">{booking.outlet_name}</p>
              <p className="text-sm text-[#1C1915]">{name} <span className="text-[#6B6358]">{booking.sku}</span></p>
              <p className="text-sm text-[#5D564B]">{bookingSummary(booking)}</p>
              {bookingDetails(booking) && <p className="text-sm text-[#5D564B]">{bookingDetails(booking)}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {booking.waiting_qty > 0 && (
                <button type="button" disabled={busy} className={plainButton}
                  onClick={() => { void run(`hold:${booking.reservation_id}`, (key) => outletApi.hold(booking.reservation_id, key), "Held what is free"); }}>
                  Hold stock
                </button>
              )}
              {booking.held_qty > 0 && (
                <>
                  <input inputMode="decimal" aria-label={`Quantity to send to ${booking.outlet_name} of ${name}`} className={qtyInput}
                    value={typed} onChange={(e) => { setSendQty((current) => ({ ...current, [booking.reservation_id]: e.target.value })); }} />
                  <button type="button" disabled={busy || qty === null} className={goldButton}
                    onClick={() => {
                      if (qty === null) return;
                      void run(`send:${booking.reservation_id}:${qty}`, (key) => outletApi.send(booking.reservation_id, qty, key), `Sent to ${booking.outlet_name}`)
                        .then((ok) => { if (ok) setSendQty(({ [booking.reservation_id]: _sent, ...rest }) => rest); });
                    }}>
                    Send
                  </button>
                </>
              )}
              <button type="button" disabled={busy} className={plainButton}
                onClick={() => {
                  if (confirming !== booking.reservation_id) { setConfirming(booking.reservation_id); return; }
                  setConfirming(null);
                  void run(`cancel:${booking.reservation_id}`, (key) => outletApi.cancel(booking.reservation_id, key), "Booking cancelled");
                }}>
                {confirming === booking.reservation_id ? "Tap again to cancel" : "Cancel"}
              </button>
            </div>
          </article>
        );
      })}

      {closed.length > 0 && (
        <section className="space-y-2">
          <button type="button" className={plainButton} aria-expanded={showClosed} onClick={() => { setShowClosed((v) => !v); }}>
            {showClosed ? "Hide" : "Show"} finished bookings ({closed.length})
          </button>
          {showClosed && closed.map((booking) => (
            <p key={booking.reservation_id} className={`${card} text-sm`}>
              <span className="font-semibold">{booking.outlet_name}</span> · {booking.product_name ?? booking.sku} · {bookingSummary(booking)}
              {booking.unconfirmed.length > 0 ? " · delivery not yet confirmed" : ""}
            </p>
          ))}
        </section>
      )}

      {isStore && <PackingItemsPanel />}
      {canAssign && <OutletLoginsPanel />}
    </div>
  );
}

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { card, plainButton } from "@/components/outlet3pgs/styles";
import { outletApi, supplyLabel, type CatalogueCandidate, type ItemKind, type StockItem, type SupplyType } from "@/lib/outlet3pgs/outletBooking";

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");
const field = "min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm";

/** The 3PGS store decides what can be booked, and whether each item can be bought again. */
export default function CataloguePanel() {
  const [listed, setListed] = useState<StockItem[] | null>(null);
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<CatalogueCandidate[] | null>(null);
  const [kind, setKind] = useState<ItemKind>("packing");
  const [supply, setSupply] = useState<SupplyType>("replenishable");
  const [days, setDays] = useState("6");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setListed(await outletApi.items());
    } catch (e) {
      toast.error(message(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  };

  const leadDays = Number(days);
  const daysOk = supply === "limited" || (Number.isInteger(leadDays) && leadDays >= 1 && leadDays <= 90);

  const add = (item: CatalogueCandidate) => run(async () => {
    await outletApi.saveCatalogueItem(item.product_id, kind, supply, supply === "limited" ? null : leadDays);
    toast.success(`${item.product_name} is in the catalogue`);
    setFound((current) => (current ?? []).filter((row) => row.product_id !== item.product_id));
    await load();
  });

  return (
    <section aria-label="Booking catalogue" className={`${card} space-y-3`}>
      <h2 className="font-semibold text-[#1C1915]">Booking catalogue</h2>
      <p className="text-sm text-[#6B6358]">Only these items can be booked. A product must already exist under Products.</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Kind of item" value={kind} onChange={(e) => { setKind(e.target.value === "gift" ? "gift" : "packing"); }} className={field}>
          <option value="packing">Packing material</option>
          <option value="gift">Gift product</option>
        </select>
        <select aria-label="Supply" value={supply} onChange={(e) => { setSupply(e.target.value === "limited" ? "limited" : "replenishable"); }} className={field}>
          <option value="replenishable">Replenishable (Indian or local)</option>
          <option value="limited">Limited edition (imported)</option>
        </select>
        {supply === "replenishable" && (
          <label className="flex items-center gap-2 text-sm text-[#5D564B]">Days to restock
            <input inputMode="numeric" value={days} onChange={(e) => { setDays(e.target.value); }} className={`${field} w-20`} />
          </label>
        )}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void run(async () => { setFound(await outletApi.catalogueCandidates(search.trim())); }); }}>
        <input aria-label="Find a product" placeholder="Product name or SKU" value={search} onChange={(e) => { setSearch(e.target.value); }} className={`${field} flex-1`} />
        <button type="submit" disabled={busy || search.trim().length < 2} className={plainButton}>Find</button>
      </form>
      {found?.length === 0 && <p className="text-sm text-[#6B6358]">No other product matches.</p>}
      {found?.map((item) => (
        <div key={item.product_id} className="flex items-center justify-between gap-3 text-sm">
          <span>{item.product_name} <span className="text-[#6B6358]">{item.sku}</span></span>
          <button type="button" disabled={busy || !daysOk} className={plainButton} onClick={() => { void add(item); }}>Add</button>
        </div>
      ))}
      {listed && listed.length > 0 && (
        <ul className="divide-y divide-[#E3DCCB] text-sm">
          {listed.map((item) => (
            <li key={`${item.product_id}:${item.sku}`} className="flex items-center justify-between gap-3 py-2">
              <span>{item.product_name} <span className="text-[#6B6358]">{item.item_kind === "gift" ? "Gift" : "Packing"} · {supplyLabel(item)}</span></span>
              <button type="button" disabled={busy} className={plainButton} aria-label={`Remove ${item.product_name}`}
                onClick={() => { void run(async () => { await outletApi.removeCatalogueItem(item.product_id, item.sku); await load(); }); }}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

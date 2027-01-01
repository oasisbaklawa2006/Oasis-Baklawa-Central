import { useState } from "react";
import { toast } from "sonner";
import { card, plainButton } from "@/components/outlet3pgs/styles";
import { outletApi, type PackingCandidate } from "@/lib/outlet3pgs/outletBooking";

const message = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

/** Lets the 3PGS store say which products it keeps as packing material, so people can ask for them. */
export default function PackingItemsPanel() {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<PackingCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);

  const find = async () => {
    setBusy(true);
    try {
      setFound(await outletApi.packingCandidates(search.trim()));
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  };

  const add = async (item: PackingCandidate) => {
    setBusy(true);
    try {
      await outletApi.addPackingItem(item.product_id);
      toast.success(`${item.product_name} added to packing material`);
      setFound((current) => (current ?? []).filter((row) => row.product_id !== item.product_id));
    } catch (e) {
      toast.error(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Packing material list" className={`${card} space-y-2`}>
      <h2 className="font-semibold text-[#1C1915]">Add packing material</h2>
      <p className="text-sm text-[#6B6358]">Find a product the 3PGS store keeps as packing material. It must already exist under Products.</p>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <input aria-label="Find a product" placeholder="Product name or SKU" value={search} onChange={(e) => { setSearch(e.target.value); }}
          className="min-h-11 flex-1 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm" />
        <button type="submit" disabled={busy || search.trim().length < 2} className={plainButton}>Find</button>
      </form>
      {found?.length === 0 && <p className="text-sm text-[#6B6358]">No other product matches.</p>}
      {found?.map((item) => (
        <div key={item.product_id} className="flex items-center justify-between gap-3 text-sm">
          <span>{item.product_name} <span className="text-[#6B6358]">{item.sku}</span></span>
          <button type="button" disabled={busy} className={plainButton} onClick={() => { void add(item); }}>Add</button>
        </div>
      ))}
    </section>
  );
}

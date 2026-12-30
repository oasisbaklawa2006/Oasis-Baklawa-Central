import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import JsBarcode from "jsbarcode";
import { ArrowLeft, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { BIN_STORES, STORAGE_CLASSES, groupRacks, storageLabel, type Bin } from "@/lib/inventoryBins/bins";

// Typed boundary until the project-wide Supabase definitions include these relations.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (relation: string) => any; rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

const FIELD = "mt-1 min-h-11 w-full rounded-md border bg-background px-3 text-base";
// The database stops at 20 shelves of 20 bins per request; a store is read in full up to this many.
const READ_LIMIT = 1000;

function Label({ bin }: { bin: Bin }) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (svg.current) JsBarcode(svg.current, bin.bin_code, { format: "CODE128", height: 48, width: 1.6, margin: 8, displayValue: false });
  }, [bin.bin_code]);
  return (
    <div className="bin-label">
      <svg ref={svg} />
      <b>{bin.bin_code}</b>
      <span>Zone {bin.zone_code}, rack {bin.rack_code}, shelf {bin.shelf_code}</span>
    </div>
  );
}

/** Only these labels reach the paper; the rest of the app is hidden while printing. */
const PRINT_CSS = `
#bin-labels { display: none; }
@media print {
  body > *:not(#bin-labels) { display: none !important; }
  #bin-labels { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4mm; color: #000; background: #fff; }
  #bin-labels .bin-label { display: flex; flex-direction: column; align-items: center; border: 1px dashed #888; padding: 3mm; break-inside: avoid; font-family: sans-serif; }
  #bin-labels svg { max-width: 100%; }
  #bin-labels b { font-size: 13pt; }
  #bin-labels span { font-size: 8pt; }
}`;

export default function InventoryBins() {
  const [store, setStore] = useState<string>(BIN_STORES[0].code);
  const [bins, setBins] = useState<Bin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState<Bin[]>([]);
  const [zone, setZone] = useState("");
  const [rack, setRack] = useState("");
  const [shelves, setShelves] = useState("4");
  const [perShelf, setPerShelf] = useState("4");
  const [storage, setStorage] = useState("ambient");
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    const result = await db.from("b2b_inventory_bins").select("id, zone_code, rack_code, shelf_code, bin_code, storage_class, active").eq("store_code", store).order("bin_code", { ascending: true }).limit(READ_LIMIT);
    // An answer for a store no longer on screen is dropped.
    if (request !== latest.current) return;
    setError(result.error ? result.error.message : null);
    setBins(result.error ? [] : ((result.data ?? []) as Bin[]));
    setLoading(false);
  }, [store]);

  useEffect(() => {
    setBins([]);
    void load();
  }, [load]);

  useEffect(() => {
    if (!printing.length) return;
    // The labels draw their barcodes in their own effects, which have run by the next frame.
    const frame = requestAnimationFrame(() => {
      window.print();
      setPrinting([]);
    });
    return () => { cancelAnimationFrame(frame); };
  }, [printing]);

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const { data, error: failed } = await db.rpc("add_b2b_inventory_bins", {
      p_store_code: store, p_zone_code: zone, p_rack_code: rack,
      p_shelves: Number(shelves), p_bins_per_shelf: Number(perShelf), p_storage_class: storage,
    });
    setBusy(false);
    if (failed) {
      toast.error(failed.message);
      return;
    }
    const made = Array.isArray(data) ? data.length : 0;
    toast.success(made ? `${made} bins added` : "Those bins already exist");
    void load();
  };

  const toggle = async (bin: Bin) => {
    if (bin.active && !window.confirm(`Switch off ${bin.bin_code}? New put-away will not use it.`)) return;
    setBusy(true);
    const { error: failed } = await db.rpc("set_b2b_inventory_bin_active", { p_bin_id: bin.id, p_active: !bin.active });
    setBusy(false);
    if (failed) toast.error(failed.message);
    else void load();
  };

  const racks = groupRacks(bins);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <style>{PRINT_CSS}</style>
      <div className="flex items-center gap-2">
        <Button size="icon" variant="ghost" asChild><Link to="/admin/inventory-receiving" aria-label="Back to receiving"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <div><h1 className="text-xl font-bold tracking-tight">Racks and bins</h1><p className="text-sm text-muted-foreground">Add a rack, print its labels and stick one on each bin. Receiving asks staff to scan them.</p></div>
      </div>

      <label className="block max-w-xs text-sm font-semibold">Store
        <select className={FIELD} value={store} disabled={busy} onChange={(e) => { setStore(e.target.value); }}>
          {BIN_STORES.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
        </select>
      </label>

      <form className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3 lg:grid-cols-6" onSubmit={(event) => { void add(event); }}>
        <label className="text-sm font-semibold">Zone<input className={FIELD} required maxLength={6} pattern="[A-Za-z0-9]+" placeholder="A" value={zone} onChange={(e) => { setZone(e.target.value); }} /></label>
        <label className="text-sm font-semibold">Rack<input className={FIELD} required maxLength={6} pattern="[A-Za-z0-9]+" placeholder="R1" value={rack} onChange={(e) => { setRack(e.target.value); }} /></label>
        <label className="text-sm font-semibold">Shelves<input className={FIELD} required type="number" inputMode="numeric" min={1} max={20} value={shelves} onChange={(e) => { setShelves(e.target.value); }} /></label>
        <label className="text-sm font-semibold">Bins per shelf<input className={FIELD} required type="number" inputMode="numeric" min={1} max={20} value={perShelf} onChange={(e) => { setPerShelf(e.target.value); }} /></label>
        <label className="text-sm font-semibold">Kind
          <select className={FIELD} value={storage} onChange={(e) => { setStorage(e.target.value); }}>
            {STORAGE_CLASSES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </label>
        <Button type="submit" className="min-h-11 self-end" disabled={busy}>Add bins</Button>
      </form>

      {error && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">Racks could not be read. {error}</p>}
      {loading && <p className="text-sm text-muted-foreground">Loading racks</p>}
      {!loading && !error && !racks.length && <p className="rounded-lg border p-6 text-center">No racks in this store yet.</p>}
      {bins.length === READ_LIMIT && <p role="alert" className="text-sm text-destructive">Only the first {READ_LIMIT} bins are shown.</p>}

      {racks.map((r) => (
        <section key={r.key} className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Zone {r.zone}, rack {r.rack}</h2>
            <Button variant="outline" disabled={!r.bins.some((b) => b.active)} onClick={() => { setPrinting(r.bins.filter((b) => b.active)); }}><Printer className="mr-2 h-4 w-4" />Print labels</Button>
          </div>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {r.bins.map((bin) => (
              <li key={bin.id} className={`flex items-center justify-between gap-2 rounded-md border p-2 ${bin.active ? "" : "bg-muted text-muted-foreground"}`}>
                <span><b className="block text-sm">{bin.bin_code}</b><span className="text-xs">{storageLabel(bin.storage_class)}{bin.active ? "" : ", off"}</span></span>
                <Button size="sm" variant="ghost" disabled={busy} aria-label={`Switch ${bin.active ? "off" : "on"} ${bin.bin_code}`} onClick={() => { void toggle(bin); }}>{bin.active ? "Off" : "On"}</Button>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {createPortal(<div id="bin-labels">{printing.map((bin) => <Label key={bin.id} bin={bin} />)}</div>, document.body)}
    </div>
  );
}

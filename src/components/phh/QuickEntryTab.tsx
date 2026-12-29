import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { productionGovernedRpc } from "@/lib/production-lifecycle";
import { toast } from "sonner";
import { Loader2, Image as ImageIcon, Store } from "lucide-react";
import { DepartmentProduct, canonicalDepartmentOf } from "./types";
import { WASTE_REASONS } from "./wasteReasons";

interface Props {
  department: string;
  departmentLabel: string;
  userId: string | undefined;
}

export default function QuickEntryTab({ department, departmentLabel, userId }: Props) {
  const [products, setProducts] = useState<DepartmentProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [wastage, setWastage] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  // One id per wastage-only line, kept until it saves, so pressing again after a lost answer records it once.
  const wasteAttempts = useRef(new Map<string, string>());

  useEffect(() => {
    const load = async () => {
      const { data } = await supabase
        .from("products")
        .select("id, name, image_url, sku, production_department")
        .eq("is_active", true);
      if (data) {
        // department is a canonical code (e.g. "ARABIC_SWEETS"); products still
        // carry the legacy production_department spelling (e.g. "arabic_sweets"
        // or "dragees"), so compare through the same canonical mapping the
        // server uses rather than a raw string match.
        const filtered = data
          .filter((p) => canonicalDepartmentOf(p.production_department) === department)
          .map((p) => ({ id: p.id, name: p.name, image_url: p.image_url, sku: p.sku }));
        setProducts(filtered);
        const initQ: Record<string, number> = {};
        const initW: Record<string, number> = {};
        filtered.forEach((p) => { initQ[p.id] = 0; initW[p.id] = 0; });
        setQuantities(initQ);
        setWastage(initW);
      }
      setLoading(false);
    };
    void load();
  }, [department]);

  const adjust = (id: string, delta: number, type: "qty" | "waste") => {
    const setter = type === "qty" ? setQuantities : setWastage;
    setter((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] || 0) + delta) }));
  };

  const setExact = (id: string, value: number, type: "qty" | "waste") => {
    const setter = type === "qty" ? setQuantities : setWastage;
    setter((prev) => ({ ...prev, [id]: Math.max(0, value) }));
  };

  const handleSubmit = async () => {
    const made = new Map(Object.entries(quantities));
    const wasted = new Map(Object.entries(wastage));
    const why = new Map(Object.entries(reasons));
    const rows = products
      .map((p) => ({ id: p.id, name: p.name, produced: made.get(p.id) ?? 0, wasted: wasted.get(p.id) ?? 0, reason: why.get(p.id) ?? "" }))
      .filter((r) => r.produced > 0 || r.wasted > 0);

    if (rows.length === 0) {
      toast.warning("No quantities entered");
      return;
    }
    const noReason = rows.filter((r) => r.produced <= 0 && !r.reason);
    if (noReason.length > 0) {
      toast.error(`Nothing saved. Choose why it was wasted: ${noReason.map((r) => r.name).join(", ")}.`);
      return;
    }

    setSubmitting(true);

    // Auto-generate batch ID
    const batchId = `B-${department.slice(0, 3).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

    // Good output goes through the same governed job -> output -> ready ->
    // dispatch lifecycle as routed shortage demand (quick_log_production_to_rgs),
    // not a direct write. RGS stock is not posted here -- only RGS acceptance
    // of the physical dispatch posts permanent stock. Wastage with nothing made
    // is only recorded; nothing is sent anywhere.
    const saved: string[] = [];
    for (const row of rows) {
      const attempt = wasteAttempts.current.get(row.id) ?? crypto.randomUUID();
      wasteAttempts.current.set(row.id, attempt);
      const { error } = row.produced > 0
        ? await productionGovernedRpc.quickLogToRgs({
            p_product_id: row.id,
            p_department: department,
            p_produced_qty: row.produced,
            p_wasted_qty: row.wasted,
            p_batch_number: batchId,
          })
        : await productionGovernedRpc.logWastage({
            p_product_id: row.id,
            p_department: department,
            p_wasted_qty: row.wasted,
            p_reason: row.reason,
            p_correlation_id: `quick-waste-${attempt}`,
          });
      if (error) {
        toast.error(`${row.name}: ${error.message}`);
      } else {
        saved.push(row.id);
        wasteAttempts.current.delete(row.id);
      }
    }

    const sent = rows.filter((r) => r.produced > 0 && saved.includes(r.id));
    const lost = rows.filter((r) => r.produced <= 0 && saved.includes(r.id));
    if (saved.length === rows.length) {
      const parts: string[] = [];
      if (sent.length > 0) parts.push(`${sent.reduce((s, r) => s + r.produced, 0)} units dispatched to RGS for acceptance (Batch: ${batchId})`);
      if (lost.length > 0) parts.push(`wastage recorded for ${lost.length} ${lost.length === 1 ? "product" : "products"}`);
      toast.success(`${parts.join("; ")} ✅`);
    } else if (saved.length > 0) {
      toast.warning(`${saved.length}/${rows.length} products logged; the rest are still on screen (see errors above)`);
    }
    // Only what was saved is cleared, so a failed line is not lost.
    const cleared = (prev: Record<string, number>) =>
      Object.fromEntries(Object.entries(prev).map(([id, qty]) => [id, saved.includes(id) ? 0 : qty]));
    setQuantities(cleared);
    setWastage(cleared);
    setReasons((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !saved.includes(id))));
    setSubmitting(false);
  };

  if (loading) return <div className="flex justify-center py-10"><Loader2 className="animate-spin text-[#6B6358]" size={24} /></div>;

  if (products.length === 0) {
    return <p className="text-center text-sm text-[#6B6358] font-bold mt-10">No products for {departmentLabel}</p>;
  }

  const hasEntries = Object.values(quantities).some((v) => v > 0) || Object.values(wastage).some((v) => v > 0);

  return (
    <div className="space-y-3 pb-24">
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 mb-2">
        <h3 className="font-bold text-emerald-800 text-sm flex items-center gap-2">
          <Store size={16} /> Photo-Based Quick Entry
        </h3>
        <p className="text-xs text-emerald-600 font-bold uppercase  mt-1">
          Tap photos to rapidly log daily production for {departmentLabel}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {products.map((product) => {
          const qty = quantities[product.id] || 0;
          const waste = wastage[product.id] || 0;
          const active = qty > 0;
          const reason = new Map(Object.entries(reasons)).get(product.id) ?? "";

          return (
            <div key={product.id} className={`bg-white rounded-2xl border-2 overflow-hidden shadow-sm transition-colors ${active ? "border-emerald-400" : "border-[#E3DCCB]"}`}>
              <div className="w-full aspect-square bg-[#F1EDE3] flex items-center justify-center relative">
                {product.image_url ? (
                  <img src={product.image_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={32} className="text-slate-300" />
                )}
                {active && (
                  <div className="absolute top-2 right-2 bg-emerald-500 text-white text-xs font-semibold rounded-full w-8 h-8 flex items-center justify-center shadow">
                    {qty}
                  </div>
                )}
              </div>
              <div className="p-2.5">
                <h4 className="font-bold text-xs text-[#1C1915] leading-tight line-clamp-2 mb-1.5">{product.name}</h4>
                
                {/* Multiplier buttons */}
                <div className="flex gap-1 mb-1.5">
                  {[10, 25, 50].map((n) => (
                    <button
                      key={n}
                      onClick={() => { adjust(product.id, n, "qty"); }}
                      className="flex-1 py-1.5 rounded-lg bg-emerald-100 text-emerald-700 font-semibold text-xs active:scale-95 active:bg-emerald-200 transition-all"
                    >
                      +{n}
                    </button>
                  ))}
                </div>

                <div className="flex items-center bg-[#F7F5EF] rounded-lg border border-[#E3DCCB] h-9 mb-1.5">
                  <button onClick={() => { adjust(product.id, -5, "qty"); }} className="w-9 h-full flex items-center justify-center text-[#6B6358] font-semibold active:bg-[#E3DCCB] rounded-l-lg text-sm">-</button>
                  <input
                    type="number"
                    value={qty || ""}
                    onChange={(e) => { setExact(product.id, parseInt(e.target.value) || 0, "qty"); }}
                    className="font-semibold text-sm flex-1 text-center text-[#1C1915] bg-transparent outline-none w-0"
                    placeholder="0"
                  />
                  <button onClick={() => { adjust(product.id, 5, "qty"); }} className="w-9 h-full flex items-center justify-center text-[#3A352D] font-semibold active:bg-[#E3DCCB] rounded-r-lg text-sm">+</button>
                </div>

                <div className="flex items-center bg-red-50 rounded-lg border border-red-200 h-7">
                  <button onClick={() => { adjust(product.id, -1, "waste"); }} className="w-7 h-full flex items-center justify-center text-red-400 font-semibold active:bg-red-100 rounded-l-lg text-xs">-</button>
                  <span className={`font-semibold text-xs flex-1 text-center ${waste > 0 ? "text-red-600" : "text-[#6B6358]"}`}>🗑 {waste}</span>
                  <button onClick={() => { adjust(product.id, 1, "waste"); }} className="w-7 h-full flex items-center justify-center text-red-500 font-semibold active:bg-red-100 rounded-r-lg text-xs">+</button>
                </div>
                {waste > 0 && qty <= 0 && (
                  <select
                    aria-label={`Why was ${product.name} wasted?`}
                    value={reason}
                    onChange={(e) => { setReasons((prev) => ({ ...prev, [product.id]: e.target.value })); }}
                    className="w-full mt-1.5 rounded-lg border border-red-200 bg-white p-1.5 text-xs font-semibold"
                  >
                    <option value="">Why was it wasted?</option>
                    {WASTE_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {hasEntries && (
        <div className="fixed bottom-0 left-0 right-0 p-4 bg-white border-t border-[#E3DCCB] shadow-[0_-10px_40px_rgba(0,0,0,0.05)] pb-safe z-10">
          <button
            onClick={() => { void handleSubmit(); }}
            disabled={submitting}
            className="mx-auto w-full max-w-3xl py-4 rounded-xl bg-emerald-600 text-white font-semibold text-sm uppercase  active:scale-95 shadow-lg shadow-emerald-600/20 flex justify-center items-center gap-2"
          >
            {submitting ? <Loader2 className="animate-spin" size={16} /> : Object.values(quantities).some((v) => v > 0) ? "Push to Store Inventory" : "Record wastage"}
          </button>
        </div>
      )}
    </div>
  );
}

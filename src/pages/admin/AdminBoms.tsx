import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PhoneCards } from "@/components/admin/PhoneCards";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { type Bom, type BomKind, loadBoms, rollUp } from "@/lib/boms/boms";
import { coreErrorText } from "@/lib/coreErrorText";

const SHOWN = 50;
type PageCopy = { title: string; about: string; empty: string; other: { to: string; label: string } };
const PACKAGING: PageCopy = {
  title: "Packaging BOMs",
  about: "What goes into one ready pack, box, jar or tin.",
  empty: "No packaging BOM has been entered yet.",
  other: { to: "/admin/boms/assembly", label: "Assembly BOMs" },
};
const ASSEMBLY: PageCopy = {
  title: "Assembly BOMs",
  about: "What goes into one assembled hamper.",
  empty: "No assembly BOM has been entered yet.",
  other: { to: "/admin/boms/packaging", label: "Packaging BOMs" },
};
const fmt = (value: number) => value.toLocaleString("en-IN", { maximumFractionDigits: 3 });

export default function AdminBoms({ kind }: { kind: BomKind }) {
  const page = kind === "internal_bom" ? PACKAGING : ASSEMBLY;
  const [boms, setBoms] = useState<Bom[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(SHOWN);
  const [wanted, setWanted] = useState<Partial<Record<string, string>>>({});

  const reload = useCallback(async () => {
    setError(null);
    try {
      setBoms(await loadBoms(kind));
    } catch (failure) {
      setError(coreErrorText(failure));
    }
  }, [kind]);
  useEffect(() => { void reload(); }, [reload]);

  const needle = search.trim().toLowerCase();
  const matches = (boms ?? []).filter((bom) =>
    !needle || [bom.name, bom.sku, ...bom.parts.flatMap((part) => [part.name, part.sku])].some((text) => text?.toLowerCase().includes(needle)));
  const totals = rollUp(boms ?? [], wanted);

  return (
    <div className="mx-auto max-w-5xl space-y-4 pb-24">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight">{page.title}</h1>
          <p className="text-sm text-muted-foreground">{page.about} Enter how many to make to total the material.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild size="sm" variant="outline"><Link to={page.other.to}>{page.other.label}</Link></Button>
          <Button asChild size="sm" variant="outline"><Link to="/admin/products">Edit on Products</Link></Button>
          <Button type="button" size="sm" variant="outline" onClick={() => void reload()}>Reload</Button>
        </div>
      </header>

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!boms && !error && <p role="status" className="text-sm text-muted-foreground">Loading BOMs…</p>}
      {boms?.length === 0 && <p className="text-sm text-muted-foreground">{page.empty} Add one from a product.</p>}

      {totals.length > 0 && (
        <section aria-label="Material needed" className="rounded-xl border border-primary/40 bg-card p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Material needed</h2>
            <Button type="button" size="sm" variant="ghost" onClick={() => { setWanted({}); }}>Clear</Button>
          </div>
          <PhoneCards><Table><TableHeader><TableRow><TableHead>Part</TableHead><TableHead>Store</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader><TableBody>
            {totals.map((part) => <TableRow key={part.key}><TableCell>{part.name}</TableCell><TableCell>{part.store}</TableCell><TableCell className="text-right font-semibold">{fmt(part.quantity)}</TableCell></TableRow>)}
          </TableBody></Table></PhoneCards>
        </section>
      )}

      {boms && boms.length > 0 && (
        <Input aria-label="Search product or part" placeholder="Search product or part" value={search} onChange={(event) => { setSearch(event.target.value); setLimit(SHOWN); }} />
      )}

      <ul className="space-y-2">
        {matches.slice(0, limit).map((bom) => (
          <li key={bom.productId} className="rounded-xl border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">{bom.name}</h2>
              <Input type="number" min="0" inputMode="numeric" className="h-9 w-28" aria-label={`How many ${bom.name}`} placeholder="How many"
                value={wanted[bom.productId] ?? ""} onChange={(event) => { setWanted((all) => ({ ...all, [bom.productId]: event.target.value })); }} />
            </div>
            <details>
              <summary className="min-h-10 cursor-pointer py-2 text-xs text-muted-foreground">{bom.sku ? `${bom.sku}, ` : ""}{bom.parts.length} {bom.parts.length === 1 ? "part" : "parts"}</summary>
              <PhoneCards><Table><TableHeader><TableRow><TableHead>Part</TableHead><TableHead>Store</TableHead><TableHead className="text-right">For one</TableHead></TableRow></TableHeader><TableBody>
                {bom.parts.map((part, at) => <TableRow key={`${part.key}-${at}`}><TableCell>{part.name}</TableCell><TableCell>{part.store}</TableCell><TableCell className="text-right">{fmt(part.quantity)}</TableCell></TableRow>)}
              </TableBody></Table></PhoneCards>
            </details>
          </li>
        ))}
      </ul>
      {matches.length > limit && <Button type="button" variant="outline" onClick={() => { setLimit(limit + SHOWN); }}>Show more ({matches.length - limit} left)</Button>}
    </div>
  );
}

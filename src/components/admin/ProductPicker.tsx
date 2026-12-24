import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";

export interface PickedProduct {
  id: string;
  name: string;
}

async function searchActiveProducts(term: string): Promise<PickedProduct[]> {
  const escaped = term.replace(/[\\%_]/g, (character) => `\\${character}`);
  const { data, error } = await supabase.from("products").select("id, name").eq("is_active", true).ilike("name", `%${escaped}%`).order("name").limit(20);
  if (error) throw new Error(error.message);
  return data;
}

interface Props {
  label: string;
  picked: PickedProduct | null;
  onPick: (product: PickedProduct | null) => void;
  disabled?: boolean;
}

/** Finds an active product by name, so staff never type an id. */
export function ProductPicker({ label, picked, onPick, disabled }: Props) {
  const id = useId();
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<PickedProduct[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const query = term.trim();
    setResults(null);
    setFailed(false);
    if (query.length < 2) return;
    let current = true;
    const timer = setTimeout(() => {
      searchActiveProducts(query).then(
        (products) => { if (current) setResults(products); },
        () => { if (current) setFailed(true); },
      );
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [term]);

  if (picked) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-xs font-medium">{label}:</span> {picked.name}
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={() => { onPick(null); }}>Choose another</Button>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <label htmlFor={id} className="text-xs font-medium">{label}</label>
      <Input id={id} type="search" placeholder="Type part of the name" value={term} disabled={disabled} onChange={(event) => { setTerm(event.target.value); }} />
      {failed && <p role="alert" className="text-xs text-destructive">Products could not be searched. Try again.</p>}
      {results?.length === 0 && <p role="status" className="text-xs text-muted-foreground">No active product has that name.</p>}
      {results && results.length > 0 && (
        <ul className="max-h-48 overflow-y-auto rounded-md border border-border">
          {results.map((product) => (
            <li key={product.id}>
              <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-muted" disabled={disabled} onClick={() => { onPick(product); }}>{product.name}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

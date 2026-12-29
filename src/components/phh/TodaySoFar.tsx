import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { summarise, type Line, type OutputRow } from "./todaySummary";

interface Query extends PromiseLike<{ data: unknown; error: { message?: string } | null }> {
  select: (columns: string) => Query;
  eq: (column: string, value: string) => Query;
  gte: (column: string, value: string) => Query;
}
const db = supabase as unknown as { from: (relation: string) => Query };

/** What the department has recorded today, shown before the day is signed. */
export default function TodaySoFar({ department, notSent, refreshKey }: { department: string; notSent: number; refreshKey?: number }) {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
    const result = await db.from("production_job_outputs")
      .select("produced_qty, wasted_qty, execution_metadata, job:production_jobs!inner(product_id, canonical_department, product:products(name))")
      .eq("job.canonical_department", department)
      .gte("created_at", `${today}T00:00:00+05:30`);
    if (result.error) {
      setError(result.error.message || "Could not load today's entries");
      return;
    }
    setError(null);
    setLines(summarise((result.data ?? []) as OutputRow[]));
  }, [department]);

  useEffect(() => {
    setLines(null);
  }, [department]);

  // refreshKey changes with every queue read, so entries made on another device appear here too.
  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return (
    <section className="mb-3 space-y-2 rounded-2xl border border-[#E3DCCB] bg-white p-4">
      <p className="text-sm font-semibold text-[#1C1915]">Today so far</p>
      {notSent > 0 && <p className="text-xs font-semibold text-[#7A4B00]">{notSent} finished job(s) have not left for Ready Goods.</p>}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {lines?.length === 0 && <p className="text-xs text-[#6B6358]">Nothing recorded today.</p>}
      {lines?.map((line) => (
        <div key={line.id} className="rounded-lg bg-[#F7F5EF] p-2 text-xs">
          <p className="font-semibold text-[#1C1915]">{line.name}</p>
          <p className="text-[#5D564B]">
            Made {line.made} · Wasted {line.wasted}
            {line.reasons.length > 0 ? ` (${line.reasons.join(", ")})` : ""}
          </p>
        </div>
      ))}
    </section>
  );
}

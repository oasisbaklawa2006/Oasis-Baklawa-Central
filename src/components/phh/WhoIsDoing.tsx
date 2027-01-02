import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

interface Failure { code?: string; message?: string }
interface Result { data: unknown; error: Failure | null }
interface Query extends PromiseLike<Result> {
  select: (columns: string) => Query;
  eq: (column: string, value: string) => Query;
  in: (column: string, values: string[]) => Query;
  order: (column: string, options: { ascending: boolean }) => Query;
}
const db = supabase as unknown as {
  from: (relation: string) => Query;
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<Result>;
};

interface Job { id: string; worker_name: string | null; product: { name: string | null } | null }

/** The department head types who is doing each open job. Floor workers need no login. */
export default function WhoIsDoing({ department, refreshKey }: { department: string; refreshKey?: number }) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [typed, setTyped] = useState(new Map<string, string>());
  const [error, setError] = useState("");
  const [saving, setSaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await db.from("production_jobs").select("id, worker_name, product:products(name)")
      .eq("canonical_department", department).in("status", ["pending", "accepted", "in_production", "paused"])
      .order("created_at", { ascending: true });
    // 42703: the database has no name column yet, so there is nothing to show.
    if (result.error?.code === "42703") {
      setJobs(null);
      return;
    }
    if (result.error) {
      setError(result.error.message || "Could not load the jobs");
      return;
    }
    setError("");
    setJobs((result.data ?? []) as Job[]);
  }, [department]);

  useEffect(() => { void load(); }, [load, refreshKey]);

  const save = async (job: Job, name: string) => {
    setSaving(job.id);
    const { error: failed } = await db.rpc("set_production_job_worker_v1", { p_job_id: job.id, p_worker_name: name });
    setSaving(null);
    if (failed) {
      setError(failed.message || "Could not save the name");
      return;
    }
    setTyped((map) => { const next = new Map(map); next.delete(job.id); return next; });
    await load();
  };

  if (!jobs && !error) return null;
  const names = [...new Set((jobs ?? []).map((job) => job.worker_name).filter((name): name is string => Boolean(name)))];
  return (
    <div className="rounded-2xl border border-[#E3DCCB] bg-white p-4">
      <p className="text-sm font-semibold text-[#1C1915]">Who is doing what</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      {jobs?.length === 0 && <p className="mt-2 text-xs text-[#6B6358]">No open job.</p>}
      <datalist id="floor-names">{names.map((name) => <option key={name} value={name} />)}</datalist>
      <ul className="mt-2 space-y-2">
        {jobs?.map((job) => {
          const value = typed.get(job.id) ?? job.worker_name ?? "";
          const product = job.product?.name ?? "Unknown product";
          return (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F7F5EF] p-2">
              <p className="text-sm font-semibold text-[#1C1915]">{product}</p>
              <div className="flex items-center gap-2">
                <input aria-label={`Worker for ${product}`} list="floor-names" maxLength={80} placeholder="Name" value={value}
                  onChange={(e) => { setTyped((map) => new Map(map).set(job.id, e.target.value)); }}
                  className="min-h-11 w-40 rounded-lg border border-[#E3DCCB] px-2 text-base" />
                <button type="button" disabled={saving === job.id || value.trim() === (job.worker_name ?? "")} onClick={() => { void save(job, value); }}
                  className="min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm font-semibold text-[#1C1915] disabled:opacity-50">
                  Save
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

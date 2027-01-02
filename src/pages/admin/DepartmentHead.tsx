import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { normalizeRole } from "@/lib/auth-routing";
import TopNavBar from "@/components/TopNavBar";
import TodaySoFar from "@/components/phh/TodaySoFar";
import TrayTags from "@/components/phh/TrayTags";
import WhoIsDoing from "@/components/phh/WhoIsDoing";
import DayEndSignoffTab from "@/components/phh/DayEndSignoffTab";
import { DEPARTMENTS, HOD_DEPARTMENT_MAP } from "@/components/phh/types";
import { needsAttention, type Group, type HeadJob, type InTransit, type OpenIssue, type OpenPause } from "@/lib/departmentHead/attention";

interface Result { data: unknown; error: { message?: string } | null }
interface Query extends PromiseLike<Result> {
  select: (columns: string) => Query;
  eq: (column: string, value: string) => Query;
  gte: (column: string, value: string) => Query;
  in: (column: string, values: string[]) => Query;
  is: (column: string, value: null) => Query;
  order: (column: string, options: { ascending: boolean }) => Query;
}
const db = supabase as unknown as { from: (relation: string) => Query };

interface Batch { id: string; batch_code: string; mfg_date: string; job: { product: { name: string | null } | null } | null }
interface Board { groups: Group[]; batches: Batch[]; notSent: number; at: Date }

const REFRESH_MS = 30_000;

function rows<T>(result: Result): T[] {
  if (result.error) throw new Error(result.error.message || "Could not load the department");
  return (result.data ?? []) as T[];
}

async function readBoard(department: string): Promise<Board> {
  // A night shift keeps the date it began on, so yesterday's batches are still on the floor.
  const since = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const [jobResult, transitResult, batchResult] = await Promise.all([
    db.from("production_jobs").select("id, status, produced_qty, product:products(name)")
      .eq("canonical_department", department).in("status", ["pending", "accepted", "in_production", "paused", "completed"])
      .order("created_at", { ascending: true }),
    db.from("production_rgs_transfers").select("id, quantity, batch_number, job:production_jobs!inner(canonical_department, product:products(name))")
      .eq("status", "in_transit").eq("job.canonical_department", department),
    db.from("production_batches_v1").select("id, batch_code, mfg_date, job:production_jobs!inner(canonical_department, product:products(name))")
      .eq("job.canonical_department", department).gte("mfg_date", since).order("created_at", { ascending: false }),
  ]);
  const jobs = rows<HeadJob>(jobResult);
  const ids = jobs.map((job) => job.id);
  const [pauseResult, issueResult] = ids.length
    ? await Promise.all([
      db.from("production_pauses").select("job_id, reason, comment").in("job_id", ids).is("resumed_at", null),
      db.from("production_issues").select("job_id, issue_type, comment").in("job_id", ids).eq("status", "open"),
    ])
    : [{ data: [], error: null }, { data: [], error: null }];
  return {
    groups: needsAttention(jobs, rows<OpenPause>(pauseResult), rows<OpenIssue>(issueResult), rows<InTransit>(transitResult)),
    batches: rows<Batch>(batchResult),
    notSent: jobs.filter((job) => job.status === "completed" && Number(job.produced_qty) > 0).length,
    at: new Date(),
  };
}

export default function DepartmentHead() {
  const { user, role } = useAuth();
  const normalized = normalizeRole(role);
  const ownDepartment = (normalized ? new Map(Object.entries(HOD_DEPARTMENT_MAP)).get(normalized) : null) ?? null;
  const [picked, setPicked] = useState(DEPARTMENTS[0].value);
  const department = ownDepartment ?? picked;
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await readBoard(department);
      // An answer for an older read or another department is dropped.
      if (request !== latest.current) return;
      setBoard(next);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setError(e instanceof Error ? e.message : "Could not load the department");
    }
  }, [department]);

  useEffect(() => {
    setBoard(null);
    setError(null);
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, REFRESH_MS);
    return () => { clearInterval(timer); };
  }, [load]);

  return (
    <div className="appverse-shell min-h-screen bg-[#F7F5EF] font-ui">
      <TopNavBar />
      <main className="mx-auto grid max-w-3xl gap-4 px-4 pb-10 pt-20 lg:max-w-6xl lg:grid-cols-2 lg:items-start">
        <header className="flex flex-wrap items-end justify-between gap-3 lg:col-span-2">
          <div>
            <h1 className="text-2xl font-bold text-[#1C1915]">Department head</h1>
            <p className="text-sm text-[#6B6358]">{board ? `Updated ${board.at.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` : "Loading…"}</p>
          </div>
          <div className="flex items-center gap-3">
            {!ownDepartment && (
              <select aria-label="Department" value={picked} onChange={(e) => { setPicked(e.target.value); }} className="min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-2 text-sm font-semibold">
                {DEPARTMENTS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            )}
            <Link to="/operations-controller" className="flex min-h-11 items-center rounded-lg bg-[#1B1915] px-4 text-sm font-semibold text-white">Open the station</Link>
          </div>
        </header>

        {error && (
          <p role="alert" className="rounded-lg border border-red-200 bg-white px-4 py-3 text-sm text-red-600 lg:col-span-2">
            {error}{board ? ". Showing the last update." : ""}
          </p>
        )}

        <section aria-label="Needs you" className="space-y-3">
          <h2 className="text-sm font-semibold uppercase text-[#6B6358]">Needs you</h2>
          {board && board.groups.length === 0 && <p className="rounded-2xl border border-[#E3DCCB] bg-white p-4 text-sm text-[#6B6358]">Nothing is waiting on you.</p>}
          {board?.groups.map((group) => (
            <div key={group.title} className="rounded-2xl border border-[#E3DCCB] bg-white p-4">
              <p className="text-sm font-semibold text-[#1C1915]">{group.title} ({group.items.length})</p>
              <ul className="mt-2 space-y-2">
                {group.items.map((item) => (
                  <li key={item.id} className="rounded-lg bg-[#F7F5EF] p-2 text-sm">
                    <p className="font-semibold text-[#1C1915]">{item.title}</p>
                    <p className="text-[#5D564B]">{item.detail}</p>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>

        <section aria-label="The day" className="space-y-3">
          <h2 className="text-sm font-semibold uppercase text-[#6B6358]">The day</h2>
          <TodaySoFar department={department} notSent={board?.notSent ?? 0} refreshKey={board?.at.getTime()} />
          <div className="rounded-2xl border border-[#E3DCCB] bg-white p-4">
            <p className="text-sm font-semibold text-[#1C1915]">Batches since yesterday</p>
            {board?.batches.length === 0 && <p className="mt-2 text-xs text-[#6B6358]">No batch yet.</p>}
            <ul className="mt-2 space-y-2">
              {board?.batches.map((batch) => (
                <li key={batch.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#F7F5EF] p-2">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1915]">{batch.job?.product?.name ?? "Unknown product"}</p>
                    <p className="text-xs text-[#5D564B]">{batch.batch_code}</p>
                  </div>
                  <TrayTags batchCode={batch.batch_code} product={batch.job?.product?.name ?? ""} madeOn={batch.mfg_date} />
                </li>
              ))}
            </ul>
          </div>
          <WhoIsDoing key={`who-${department}`} department={department} refreshKey={board?.at.getTime()} />
          <DayEndSignoffTab key={department} department={department} userId={user?.id} />
        </section>
      </main>
    </div>
  );
}

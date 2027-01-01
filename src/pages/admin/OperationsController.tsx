import { formatJobQuantity, JOB_RESERVATION_SELECT } from "@/lib/production-lifecycle/jobQuantity";
import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Link } from "react-router-dom";
import { Loader2, ClipboardList, Play, Camera, Zap, ClipboardCheck } from "lucide-react";
import TopNavBar from "@/components/TopNavBar";
import { normalizeRole } from "@/lib/auth-routing";
import JobIntakeTab from "@/components/phh/JobIntakeTab";
import JobExecutionTab from "@/components/phh/JobExecutionTab";
import QuickEntryTab from "@/components/phh/QuickEntryTab";
import DayEndSignoffTab from "@/components/phh/DayEndSignoffTab";
import TodaySoFar from "@/components/phh/TodaySoFar";
import { ProductionJob, HOD_DEPARTMENT_MAP, DEPARTMENTS } from "@/components/phh/types";

// Temporary typed boundary: canonical_department is a governed column added
// by oasis-supabase-core's 20260817090000 taxonomy migration, pending
// regenerated project-wide Supabase definitions (same pattern as
// ReadyGoodsStore.tsx's operationsDb).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const productionJobsDb = supabase as unknown as { from: (relation: string) => any };

/** Upper bound for one queue read; inside the 15 s poll so a hung request cannot freeze the controller silently. */
const FETCH_DEADLINE_MS = 10_000;

const getDepartmentForRole = (role?: string | null) => {
  const n = normalizeRole(role);
  return n ? HOD_DEPARTMENT_MAP[n] ?? null : null;
};

const OperationsController = () => {
  const { user, role } = useAuth();
  const roleDepartment = getDepartmentForRole(role);
  const [loading, setLoading] = useState(true);
  const [myDepartment, setMyDepartment] = useState(roleDepartment ?? "ARABIC_SWEETS");
  const [activeTab, setActiveTab] = useState<"intake" | "execution" | "quick_entry" | "day_end">("intake");
  const [jobs, setJobs] = useState<ProductionJob[]>([]);
  const [urgentCount, setUrgentCount] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastGoodAt, setLastGoodAt] = useState<Date | null>(null);
  // Ordering/ownership of reads: only the newest answer may publish, and never for a department that is no longer selected.
  const departmentRef = useRef(myDepartment);
  const requestSeq = useRef(0);
  const appliedSeq = useRef(0);
  const mounted = useRef(true);
  // The one transport request this controller may have in flight: starting a newer read, switching department,
  // hitting the deadline or unmounting aborts the previous one (bounded active transport operations).
  const activeRead = useRef<AbortController | null>(null);
  useEffect(() => {
    if (roleDepartment) setMyDepartment(roleDepartment);
  }, [roleDepartment]);

  const deptLabel = DEPARTMENTS.find((d) => d.value === myDepartment)?.label || myDepartment;

  const fetchJobs = useCallback(async () => {
    const department = myDepartment;
    // A refresh callback handed to a child tab for a department that is no longer selected (e.g. an accept that finished
    // after the operator switched department) must not supersede or abort the CURRENT department's read.
    if (department !== departmentRef.current) return;
    const seq = ++requestSeq.current;
    // A read that never settles is abandoned: the queue on screen stays (same department), the banner says the refresh
    // timed out, and a late answer is discarded.
    let expired = false;
    activeRead.current?.abort(); // a newer read supersedes (and stops) the previous request
    const controller = new AbortController();
    activeRead.current = controller;
    const deadline = setTimeout(() => {
      if (!mounted.current || department !== departmentRef.current || seq < appliedSeq.current) return;
      expired = true;
      appliedSeq.current = seq;
      controller.abort();
      setLoadError("Production queue refresh timed out");
      setLoading(false);
    }, FETCH_DEADLINE_MS);
    let data: ProductionJob[] | null = null;
    let error: { message?: string } | null = null;
    try {
      ({ data, error } = await productionJobsDb
      .from("production_jobs")
      .select(`*, product:products(name, image_url, sku), order:orders(id, order_number, created_at, status), ${JOB_RESERVATION_SELECT}`)
      // canonical_department is trigger-maintained server-side (see
      // canonical_production_department() in oasis-supabase-core) and
      // normalises every legacy department spelling a job's raw `department`
      // column might carry, so this queue is complete regardless of which
      // spelling created the job.
      .eq("canonical_department", myDepartment)
      .in("status", ["pending", "accepted", "in_production", "paused", "completed"])
      .order("created_at", { ascending: true })
      .abortSignal(controller.signal));
    } catch (e) {
      error = { message: e instanceof Error ? e.message : undefined }; // a thrown transport error is a failed read
    } finally {
      clearTimeout(deadline);
      if (activeRead.current === controller && expired) activeRead.current = null;
    }
    if (expired) return;
    // An aborted answer from a request that a newer read replaced is never an error to show.
    if (controller.signal.aborted && seq !== requestSeq.current) return;
    // Discard an answer for a department that is no longer selected, an older answer than one already applied, or one
    // arriving after unmount.
    if (!mounted.current || department !== departmentRef.current || seq < appliedSeq.current) return;
    appliedSeq.current = seq;
    if (error) {
      // Keep the last good queue of THIS department on screen (it is cleared on a department change); the banner
      // below says the queue could not be refreshed.
      setLoadError(error.message || "Could not load production jobs");
      setLoading(false);
      return;
    }
    setLoadError(null);
    const rows: ProductionJob[] = data ?? [];
    setJobs(rows);
    setLastGoodAt(new Date());
    const urgent = rows.filter((j) => j.priority === "urgent" || j.priority === "red");
    setUrgentCount(urgent.length);
    setLoading(false);
  }, [myDepartment]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeRead.current?.abort();
      activeRead.current = null;
    };
  }, []);

  useEffect(() => {
    // New department (or first mount): drop the previous department's queue before loading this one.
    departmentRef.current = myDepartment;
    appliedSeq.current = requestSeq.current;
    setJobs([]);
    setUrgentCount(0);
    setLastGoodAt(null);
    setLoading(true);
    void fetchJobs();
    const interval = setInterval(() => { void fetchJobs(); }, 15000);
    return () => { clearInterval(interval); };
  }, [fetchJobs, myDepartment]);

  // A department may work from a phone and a desktop at once, so whichever is picked up shows the latest straight away.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void fetchJobs(); };
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [fetchJobs]);

  const pendingCount = jobs.filter((j) => j.status === "pending").length;
  const urgentJobs = jobs.filter((j) => j.priority === "urgent" || j.priority === "red");
  const jobsView = activeTab === "intake" || activeTab === "execution";
  const notSentCount = jobs.filter((j) => j.status === "completed" && Number(j.produced_qty) > 0).length;
  // Finished jobs still waiting to leave count too, so nobody forgets to send them.
  const activeCount = jobs.filter((j) => ["accepted", "in_production", "paused"].includes(j.status)).length + notSentCount;

  if (loading) {
    return (
      <div className="appverse-shell flex h-screen items-center justify-center bg-ops-espresso">
        <Loader2 className="w-12 h-12 text-ops-gold-highlight animate-spin" />
      </div>
    );
  }

  const TABS = [
    { key: "intake" as const, label: "Queue", icon: ClipboardList, badge: pendingCount },
    { key: "execution" as const, label: "Active", icon: Play, badge: activeCount },
    { key: "quick_entry" as const, label: "Quick", icon: Camera, badge: 0 },
    { key: "day_end" as const, label: "Day end", icon: ClipboardCheck, badge: 0 },
  ];

  return (
    <div className="appverse-shell bg-[#F7F5EF] min-h-screen pb-safe font-ui" data-testid="macro-production-execution-surface">
      <TopNavBar />

      {loadError && (
        <div className="mx-4 mb-0 mt-20 rounded-lg border border-ops-copperwood/40 bg-ops-error-bg px-4 py-3 text-sm text-ops-error-ink">
          <p className="font-medium">Production queue unavailable</p>
          <p className="mt-1 text-xs">{loadError}</p>
          {lastGoodAt ? (
            <p className="mt-1 text-xs">
              Showing the last update from {lastGoodAt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}. Retrying automatically.
            </p>
          ) : null}
          <button
            type="button"
            className="mt-2 rounded border border-ops-copperwood/40 bg-ops-inverse px-3 py-1 text-xs font-semibold"
            onClick={function onRetryJobs() { void fetchJobs(); }}
          >
            Retry
          </button>
        </div>
      )}

      <header className="bg-[#1B1915] px-4 pb-4 pt-20 text-white">
        <div className="mx-auto flex max-w-3xl lg:max-w-6xl items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold uppercase text-[#E3BC6A]">{deptLabel}</p>
            <h1 className="text-[26px] font-bold leading-tight" style={{ fontFamily: "inherit" }}>Production Station</h1>
            <p className="mt-1 text-sm text-[#CFC8BB]">{lastGoodAt ? `Updated ${lastGoodAt.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}` : "Waiting for data"}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${loadError ? "bg-[#5C1219] text-[#FFB7BC]" : "bg-[#1C4A31] text-[#A8E6C3]"}`}>{loadError ? "NOT UPDATING" : "LIVE"}</span>
            {(normalizeRole(role)?.startsWith("HOD_") ?? false) && <Link to="/department-head" className="text-sm font-semibold text-[#E3BC6A] underline">Department head view</Link>}
            {!roleDepartment && (
              <select
                aria-label="Department"
                value={myDepartment}
                onChange={(e) => { setMyDepartment(e.target.value); }}
                className="min-h-11 max-w-[150px] rounded-lg border border-white/30 bg-[#353024] px-2 text-sm font-semibold text-white"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d.value} value={d.value}>{d.label}</option>
                ))}
              </select>
            )}
          </div>
        </div>
      </header>

      <nav aria-label="Station sections" className="sticky top-14 z-10 border-b border-[#E3DCCB] bg-[#F7F5EF] px-3 py-2">
        <div className="mx-auto grid max-w-3xl grid-cols-4 gap-1 lg:max-w-6xl lg:grid-cols-3">
          {/* A wide screen shows the queue and the active jobs together, so it has one tab for both. */}
          <button type="button" aria-current={jobsView ? "page" : undefined} onClick={() => { setActiveTab("intake"); }}
            className={`hidden min-h-12 items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold lg:flex ${jobsView ? "bg-[#1B1915] text-white" : "text-[#5D564B]"}`}>
            <ClipboardList size={16} aria-hidden="true" />
            Jobs
            {pendingCount + activeCount > 0 && <span className={`rounded-full px-1.5 text-xs tabular-nums ${jobsView ? "bg-white text-[#1B1915]" : "bg-[#1B1915] text-white"}`}>{pendingCount + activeCount}</span>}
          </button>
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button key={tab.key} type="button" aria-current={active ? "page" : undefined} onClick={() => { setActiveTab(tab.key); }}
                className={`flex min-h-12 items-center justify-center gap-1.5 rounded-xl text-[15px] font-semibold ${tab.key === "intake" || tab.key === "execution" ? "lg:hidden" : ""} ${active ? "bg-[#1B1915] text-white" : "text-[#5D564B]"}`}>
                <Icon size={16} aria-hidden="true" className="hidden sm:block" />
                {tab.label}
                {tab.badge > 0 && <span className={`rounded-full px-1.5 text-xs tabular-nums ${active ? "bg-white text-[#1B1915]" : "bg-[#1B1915] text-white"}`}>{tab.badge}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      {urgentCount > 0 && (
        <div role="status" className="mx-auto mt-4 max-w-3xl px-4 lg:max-w-6xl">
          <div className="rounded-xl bg-[#FBDDD9] px-4 py-3 text-[#8F1C16]">
            <p className="flex items-center gap-2 text-sm font-semibold"><Zap size={16} aria-hidden="true" />{urgentCount} URGENT/RED job{urgentCount > 1 ? "s" : ""} awaiting action</p>
            {urgentJobs[0]?.product?.name && <p className="mt-1 text-lg font-semibold text-[#1C1915]">{urgentJobs[0].product.name} • {formatJobQuantity(urgentJobs[0], Math.max(0, Number(urgentJobs[0].assigned_qty ?? 0) - Number(urgentJobs[0].produced_qty ?? 0)))} to make</p>}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="mx-auto max-w-3xl p-4 lg:max-w-6xl">
        {jobsView && (
          <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-4">
            <section aria-label="Queue" className={activeTab === "intake" ? "block" : "hidden lg:block"}>
              <h2 className="mb-2 hidden text-sm font-semibold uppercase text-[#6B6358] lg:block">Queue</h2>
              <JobIntakeTab jobs={jobs} unavailable={Boolean(loadError)} userId={user?.id} onRefresh={() => { void fetchJobs(); }} />
            </section>
            <section aria-label="Active jobs" className={activeTab === "execution" ? "block" : "hidden lg:block"}>
              <h2 className="mb-2 hidden text-sm font-semibold uppercase text-[#6B6358] lg:block">Active</h2>
              <JobExecutionTab key={myDepartment} jobs={jobs} unavailable={Boolean(loadError)} userId={user?.id} department={myDepartment} onRefresh={() => { void fetchJobs(); }} />
            </section>
          </div>
        )}
        {activeTab === "quick_entry" && (
          <>
            {/* Shows what was already entered, on this device or the other one, so it is not entered twice. */}
            <TodaySoFar department={myDepartment} notSent={notSentCount} refreshKey={lastGoodAt?.getTime()} />
            <QuickEntryTab key={myDepartment} department={myDepartment} departmentLabel={deptLabel} userId={user?.id} />
          </>
        )}
        {activeTab === "day_end" && (
          <>
            <TodaySoFar department={myDepartment} notSent={notSentCount} refreshKey={lastGoodAt?.getTime()} />
            <DayEndSignoffTab department={myDepartment} userId={user?.id} />
          </>
        )}
      </div>
    </div>
  );
};

export default OperationsController;

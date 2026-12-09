import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Loader2, ClipboardList, Play, Camera, AlertTriangle, Zap, ClipboardCheck } from "lucide-react";
import TopNavBar from "@/components/TopNavBar";
import { normalizeRole } from "@/lib/auth-routing";
import JobIntakeTab from "@/components/phh/JobIntakeTab";
import JobExecutionTab from "@/components/phh/JobExecutionTab";
import QuickEntryTab from "@/components/phh/QuickEntryTab";
import DayEndSignoffTab from "@/components/phh/DayEndSignoffTab";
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
      .select("*, product:products(name, image_url, sku), order:orders(id, created_at, status)")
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
    fetchJobs();
    const interval = setInterval(fetchJobs, 15000);
    return () => clearInterval(interval);
  }, [fetchJobs, myDepartment]);

  const pendingCount = jobs.filter((j) => j.status === "pending").length;
  const activeCount = jobs.filter((j) => ["accepted", "in_production", "paused"].includes(j.status)).length;

  if (loading) {
    return (
      <div className="appverse-shell flex h-screen items-center justify-center bg-ops-espresso">
        <Loader2 className="w-12 h-12 text-ops-gold-highlight animate-spin" />
      </div>
    );
  }

  const TABS = [
    { key: "intake" as const, label: "Intake", icon: ClipboardList, badge: pendingCount },
    { key: "execution" as const, label: "Execute", icon: Play, badge: activeCount },
    { key: "quick_entry" as const, label: "Quick Log", icon: Camera, badge: 0 },
    { key: "day_end" as const, label: "Day End", icon: ClipboardCheck, badge: 0 },
  ];

  return (
    <div className="appverse-shell bg-ops-parchment min-h-screen pb-safe font-ui" data-testid="macro-production-execution-surface">
      <TopNavBar />

      {loadError && (
        <div className="mx-4 mt-20 rounded-lg border border-ops-copperwood/40 bg-ops-error-bg px-4 py-3 text-sm text-ops-error-ink">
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

      {/* Urgent Flash Banner */}
      {urgentCount > 0 && (
        <div className="bg-ops-copperwood text-ops-espresso px-4 py-2.5 flex items-center gap-2 animate-pulse sticky top-16 z-20" style={{ animationDuration: "1.5s" }}>
          <Zap size={16} />
          <span className="text-xs font-semibold uppercase tracking-wider font-ui">
            {urgentCount} URGENT/RED job{urgentCount > 1 ? "s" : ""} awaiting action
          </span>
          <AlertTriangle size={16} className="ml-auto" />
        </div>
      )}

      {/* Header */}
      <div className="bg-ops-espresso text-ops-inverse pt-24 pb-4 px-4 sticky top-0 z-10 shadow-md">
        <div className="flex justify-between items-end mb-4">
          <div>
            <h1 className="font-ui text-2xl font-semibold tracking-wider uppercase">PHH Engine</h1>
            <p className="text-xs text-ops-champagne font-semibold tracking-widest mt-1">Production Handheld • {deptLabel}</p>
          </div>

          <div className="flex flex-col items-end">
            <span className="text-[9px] font-semibold text-ops-champagne uppercase tracking-widest mb-1">Department</span>
            {roleDepartment ? (
              <span className="text-xs font-semibold text-ops-gold-highlight bg-ops-inverse/10 px-3 py-2 rounded-lg">{deptLabel}</span>
            ) : (
              <select
                value={myDepartment}
                onChange={(e) => setMyDepartment(e.target.value)}
                className="bg-ops-inverse/10 border border-ops-inverse/20 text-ops-inverse text-xs font-semibold py-2 px-3 rounded-lg outline-none"
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d.value} value={d.value} className="text-black">{d.label}</option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Tab bar */}
        <div className="flex gap-1 bg-ops-secondary-ink p-1 rounded-xl">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`flex-1 py-2.5 rounded-lg text-[11px] font-semibold uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 relative font-ui ${
                  active ? "bg-ops-inverse text-ops-espresso shadow-sm" : "text-ops-champagne hover:text-ops-inverse"
                }`}
              >
                <Icon size={14} />
                {tab.label}
                {tab.badge > 0 && (
                  <span className={`absolute -top-1 -right-1 w-5 h-5 rounded-full text-[9px] font-semibold flex items-center justify-center tabular-nums ${
                    active ? "bg-ops-copperwood text-ops-espresso" : "bg-ops-copperwood/80 text-ops-espresso"
                  }`}>
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Content */}
      <div className="p-4">
        {activeTab === "intake" && (
          <JobIntakeTab jobs={jobs} userId={user?.id} onRefresh={fetchJobs} />
        )}
        {activeTab === "execution" && (
          <JobExecutionTab jobs={jobs} userId={user?.id} department={myDepartment} onRefresh={fetchJobs} />
        )}
        {activeTab === "quick_entry" && (
          <QuickEntryTab department={myDepartment} departmentLabel={deptLabel} userId={user?.id} />
        )}
        {activeTab === "day_end" && (
          <DayEndSignoffTab department={myDepartment} userId={user?.id} />
        )}
      </div>
    </div>
  );
};

export default OperationsController;

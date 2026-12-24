import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, Monitor, AlertTriangle, Package, Activity } from "lucide-react";
import TopNavBar from "@/components/TopNavBar";
import { motion } from "framer-motion";
import { applyKeysetWindow, loadKeysetPages } from "@/lib/rgs/rgsKeysetLoader";

const DEPARTMENTS = [
  "arabic_sweets",
  "dragees",
  "fusion_sweets",
  "chocolate",
  "bakery",
  "nuts_mixes",
];

const DEPT_LABELS: Record<string, string> = {
  arabic_sweets: "Arabic Sweets",
  dragees: "Dragées",
  fusion_sweets: "Fusion Sweets",
  chocolate: "Chocolate",
  bakery: "Bakery",
  nuts_mixes: "Nuts & Mixes",
};

/** Department matching is normalized because catalog values and internal tab keys use different naming formats. */
function normalizeDeptForMatch(raw: string | null | undefined): string {
  if (raw == null || raw === "") return "";
  const stripped = raw
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
  let s = stripped.replace(/_/g, " ");
  s = s.replace(/\s*&\s*/g, " and ");
  s = s.replace(/\s+/g, " ").trim();
  s = s.replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();
  return s;
}

function productDepartmentMatchesTab(activeDept: string, product: RequisitionItem["product"]): boolean {
  if (!product) return false;
  const tabVariants = [
    normalizeDeptForMatch(activeDept),
    normalizeDeptForMatch(DEPT_LABELS[activeDept]),
  ].filter((v) => v.length > 0);
  if (tabVariants.length === 0) return false;
  const d1 = normalizeDeptForMatch(product.department);
  const d2 = normalizeDeptForMatch(product.production_department);
  return tabVariants.some((t) => t === d1 || t === d2);
}

/** Core department codes that belong to a tab under a different name. */
const DEPT_BY_CANONICAL_CODE = new Map<string, string>([
  ["CHOCOLATES_CONFECTIONERY", "chocolate"],
  ["SEASONED_NUTS_MIXES", "nuts_mixes"],
]);
const DEPT_NAMES = Object.entries(DEPT_LABELS).map(([key, label]) => ({ key, names: [key, label].map(normalizeDeptForMatch) }));

/** A production job names its own department, so it matches a tab even when it has no product. */
function jobDepartmentTab(job: { department: string; canonical_department: string | null }): string | null {
  const byName = (raw: string | null) => DEPT_NAMES.find((d) => d.names.includes(normalizeDeptForMatch(raw)))?.key;
  return (
    byName(job.department) ??
    byName(job.canonical_department) ??
    DEPT_BY_CANONICAL_CODE.get((job.canonical_department ?? job.department).toUpperCase()) ??
    null
  );
}

interface RequisitionItem {
  id: string;
  product_id: string;
  requested_qty: number;
  fulfilled_qty: number | null;
  product?: { name: string; department: string | null; production_department: string | null } | null;
}

interface Requisition {
  id: string;
  kind: "requisition" | "job";
  /** Tab of a production job. A requisition is matched through its products instead. */
  jobTab?: string | null;
  order_id: string | null;
  target_store: string;
  status: string | null;
  created_at: string | null;
  notes: string | null;
  items: RequisitionItem[];
}

function getAgeHours(created_at: string | null, nowMs: number): number {
  if (!created_at) return 0;
  return (nowMs - new Date(created_at).getTime()) / (1000 * 60 * 60);
}

/** Data refresh cadence. Requisition ages are re-evaluated at the same cadence (minute-level labels). */
const POLL_MS = 15_000;
/** Upper bound for one whole refresh cycle (auth acquisition + both reads); shorter than one poll interval. */
const FETCH_DEADLINE_MS = 10_000;

/**
 * Wall clock isolated in its own component so the per-second tick re-renders only this text,
 * not the whole department board (cards, tabs and ticker).
 */
function LiveClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{now.toLocaleTimeString("en-IN", { hour12: true, hour: "2-digit", minute: "2-digit", second: "2-digit" })}</>;
}

type RequisitionRow = {
  id: string;
  order_id: string;
  target_store: string;
  status: string | null;
  created_at: string | null;
  notes: string | null;
  store_requisition_items: Array<{
    id: string;
    product_id: string;
    requested_qty: number;
    fulfilled_qty: number | null;
    product: RequisitionItem["product"];
  }> | null;
};

type ProductionJobRow = {
  id: string;
  order_id: string | null;
  product_id: string | null;
  department: string;
  canonical_department: string | null;
  assigned_qty: number;
  produced_qty: number | null;
  status: string;
  created_at: string | null;
  product: RequisitionItem["product"];
};

/** Core statuses of a job that still needs work on the floor. */
const OPEN_JOB_STATUSES = ["pending", "accepted", "in_production", "paused"];

const mapJob = (j: ProductionJobRow): Requisition => ({
  id: j.id,
  kind: "job",
  jobTab: jobDepartmentTab(j),
  order_id: j.order_id,
  target_store: j.status.replace(/_/g, " "),
  status: j.status,
  created_at: j.created_at,
  notes: null,
  items: [
    {
      id: j.id,
      product_id: j.product_id ?? "",
      requested_qty: j.assigned_qty,
      fulfilled_qty: j.produced_qty,
      product: j.product,
    },
  ],
});

const mapRequisition = (r: RequisitionRow): Requisition => ({
  id: r.id,
  kind: "requisition",
  order_id: r.order_id,
  target_store: r.target_store,
  status: r.status,
  created_at: r.created_at,
  notes: r.notes,
  items: (r.store_requisition_items || []).map((i) => ({
    id: i.id,
    product_id: i.product_id,
    requested_qty: i.requested_qty,
    fulfilled_qty: i.fulfilled_qty,
    product: i.product,
  })),
});

/** Oldest first; a missing created_at sorts last (the same placement PostgreSQL gives NULLs in an ascending order). */
const byAgeThenId = (a: Requisition, b: Requisition) => {
  const ta = a.created_at ? Date.parse(a.created_at) : Number.POSITIVE_INFINITY;
  const tb = b.created_at ? Date.parse(b.created_at) : Number.POSITIVE_INFINITY;
  if (ta !== tb) return ta < tb ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
};

/**
 * Reads every row matching `query()` with the fail-closed keyset loader and PROVES completeness independently of it:
 * the loader treats a short page as the end, so a server/API row limit below the page size would otherwise look like a
 * complete (but truncated) result. The exact total reported with the first page must be reached, else the read fails.
 * No page request starts once the owning cycle is closed (cancelled or expired), even if an earlier request that
 * ignored cancellation eventually returns.
 *
 * Known limitation (documented, not hidden): a multi-page read is a series of independent requests, NOT one transactional
 * snapshot. A commit between pages can change which rows are pending while the count still matches, so the board can
 * briefly show a mix of two database states; the next 15 s cycle replaces it. A consistent snapshot would need a Core-side
 * read (single RPC/view) - out of scope for Central, which must not create shadow read authority. Capped/short results are
 * still rejected above.
 */
async function readAllRows<T extends { id: string }>(label: string, query: () => unknown, isOpen: () => boolean): Promise<T[]> {
  const expected: { total: number | null } = { total: null };
  const rows = await loadKeysetPages<T>({
    label,
    idOnly: true, // page by the primary key: one request while the dataset fits a page, no nullable-timestamp phase
    getId: (r) => r.id,
    getTimestamp: () => null,
    fetchPage: async (request) => {
      if (!isOpen()) throw new Error(`${label}: read cancelled`);
      const result = await applyKeysetWindow(query(), "id", request);
      if (!isOpen()) throw new Error(`${label}: read cancelled`);
      const count = (result as { count?: number | null }).count;
      if (request.after === null && typeof count === "number") expected.total = count;
      return result;
    },
  });
  if (expected.total === null) throw new Error(`${label}: completeness could not be verified`);
  if (rows.length < expected.total) throw new Error(`${label}: incomplete read (${rows.length} of ${expected.total})`);
  return rows;
}

/** UTC calendar date. Core writes daily_production_logs.log_date with DEFAULT CURRENT_DATE (UTC); keep in step. */
const utcDate = (ms: number) => new Date(ms).toISOString().split("T")[0];

/** One refresh attempt. Results may be published only while it is neither cancelled nor expired. */
type Cycle = { cancelled: boolean; expired: boolean; controller: AbortController; timer?: ReturnType<typeof setTimeout>; wake?: () => void };

/** Freshness is tracked per dataset: requisitions and the production total can succeed or fail independently. */
type Freshness = { failed: boolean; okAt: Date | null };
const NEVER: Freshness = { failed: false, okAt: null };

const AdminDepartment = () => {
  // null = not read successfully yet (distinct from a genuine empty queue / zero production).
  const [requisitions, setRequisitions] = useState<Requisition[] | null>(null);
  const [jobs, setJobs] = useState<Requisition[] | null>(null);
  const [produced, setProduced] = useState<{ total: number; date: string } | null>(null);
  const [reqFresh, setReqFresh] = useState<Freshness>(NEVER);
  const [jobFresh, setJobFresh] = useState<Freshness>(NEVER);
  const [prodFresh, setProdFresh] = useState<Freshness>(NEVER);
  const [firstCycleDone, setFirstCycleDone] = useState(false);
  const [activeDept, setActiveDept] = useState("arabic_sweets");
  const [nowMs, setNowMs] = useState(() => Date.now());
  // The reporting day (UTC) the board is currently in. It flips exactly at UTC midnight (timer below), not at the next poll.
  const [reportDay, setReportDay] = useState(() => utcDate(Date.now()));
  const active = useRef<Cycle | null>(null);
  // A "tab became visible" refresh requested while a cycle was running: run it as soon as that cycle releases the slot,
  // so data read before the tab was hidden cannot linger until the next scheduled poll.
  const pendingVisibleRefresh = useRef(false);
  const refreshRef = useRef<() => Promise<void>>();

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), POLL_MS);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Re-arms itself when it wakes up on the SAME day (e.g. the wall clock was corrected backwards before midnight), so a
    // clock correction cannot leave the board on yesterday's reporting day.
    const arm = () => {
      const now = Date.now();
      const nextMidnight = Date.parse(`${utcDate(now)}T00:00:00Z`) + 24 * 60 * 60 * 1000;
      timer = setTimeout(() => {
        const today = utcDate(Date.now());
        if (today !== reportDay) setReportDay(today);
        else arm();
      }, nextMidnight - now + 50);
    };
    arm();
    return () => clearTimeout(timer);
  }, [reportDay]);

  const refresh = useCallback(async () => {
    // A slow cycle is never joined by another: skip this tick instead of overlapping.
    if (active.current) return;
    const cycle: Cycle = { cancelled: false, expired: false, controller: new AbortController() };
    active.current = cycle;
    const { signal } = cycle.controller;
    const open = () => !cycle.cancelled && !cycle.expired;
    const reportDate = utcDate(Date.now());
    // Reconcile the reporting day on every refresh: the midnight timer handles normal rollovers, but a forward wall-clock
    // correction would otherwise leave the board on yesterday's day until the timer fires. No-op when unchanged.
    setReportDay(reportDate);
    const done = { req: false, job: false, prod: false };

    // All reads start immediately and independently: one slow dataset can neither delay nor trigger another.
    // Each is read to completion with the fail-closed keyset loader (no implicit server row cap, no offset drift).
    const requisitionTask = (async () => {
      try {
        const rows = await readAllRows<RequisitionRow>(
          "store_requisitions",
          () =>
            supabase
              .from("store_requisitions")
              .select("id, order_id, target_store, status, created_at, notes, store_requisition_items(id, product_id, requested_qty, fulfilled_qty, product:products(name, department, production_department))", { count: "exact" })
              .eq("status", "pending")
              .abortSignal(signal),
          open,
        );
        if (!open()) return;
        setRequisitions(rows.map(mapRequisition).sort(byAgeThenId)); // oldest first, as before
        setReqFresh({ failed: false, okAt: new Date() });
      } catch {
        if (open()) setReqFresh((f) => ({ ...f, failed: true })); // keep the last authoritative list
      } finally {
        done.req = true;
      }
    })();

    const jobTask = (async () => {
      try {
        const rows = await readAllRows<ProductionJobRow>(
          "production_jobs",
          () =>
            supabase
              .from("production_jobs")
              .select("id, order_id, product_id, department, canonical_department, assigned_qty, produced_qty, status, created_at, product:products(name, department, production_department)", { count: "exact" })
              .in("status", OPEN_JOB_STATUSES)
              .abortSignal(signal),
          open,
        );
        if (!open()) return;
        setJobs(rows.map(mapJob).sort(byAgeThenId));
        setJobFresh({ failed: false, okAt: new Date() });
      } catch {
        if (open()) setJobFresh((f) => ({ ...f, failed: true })); // keep the last authoritative list
      } finally {
        done.job = true;
      }
    })();

    const productionTask = (async () => {
      try {
        const rows = await readAllRows<{ id: string; produced_qty: number | null }>(
          "daily_production_logs",
          () => supabase.from("daily_production_logs").select("id, produced_qty", { count: "exact" }).eq("log_date", reportDate).abortSignal(signal),
          open,
        );
        if (!open()) return;
        setProduced({ total: rows.reduce((sum, l) => sum + (l.produced_qty || 0), 0), date: reportDate });
        setProdFresh({ failed: false, okAt: new Date() });
      } catch {
        if (open()) setProdFresh((f) => ({ ...f, failed: true })); // keep the last total (shown only for its own date)
      } finally {
        done.prod = true;
      }
    })();

    // Bound the WHOLE cycle (auth/session acquisition + all reads). The abort signal cancels network calls;
    // the deadline also covers work that never settles at all.
    const deadline = new Promise<void>((resolve) => {
      cycle.wake = resolve;
      cycle.timer = setTimeout(() => {
        if (open()) {
          if (!done.req) setReqFresh((f) => ({ ...f, failed: true }));
          if (!done.job) setJobFresh((f) => ({ ...f, failed: true }));
          if (!done.prod) setProdFresh((f) => ({ ...f, failed: true }));
        }
        cycle.expired = true;
        cycle.controller.abort();
        resolve();
      }, FETCH_DEADLINE_MS);
    });

    await Promise.race([Promise.allSettled([requisitionTask, jobTask, productionTask]), deadline]);
    clearTimeout(cycle.timer);
    if (active.current === cycle) active.current = null; // never release a newer cycle's slot
    if (!cycle.cancelled) {
      setFirstCycleDone(true);
      if (pendingVisibleRefresh.current) {
        pendingVisibleRefresh.current = false;
        // The tab may have been hidden again while the cycle ran: a hidden tab must not poll.
        if (!document.hidden) void refreshRef.current?.();
      }
    }
  }, []);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    void refresh();
    // Visibility-aware: a hidden tab does not poll; returning to the tab refreshes immediately.
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) {
        setNowMs(Date.now());
        setReportDay(utcDate(Date.now()));
        if (active.current) pendingVisibleRefresh.current = true;
        else void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      // Unmount (or StrictMode's simulated unmount): cancel the running cycle so it can neither publish nor hold the slot.
      pendingVisibleRefresh.current = false;
      const cycle = active.current;
      if (cycle) {
        cycle.cancelled = true;
        clearTimeout(cycle.timer);
        cycle.controller.abort();
        cycle.wake?.();
        active.current = null;
      }
    };
  }, [refresh]);

  // A slow or failed requisition read must not hide production jobs that are ready to work on.
  const hasQueueData = requisitions !== null || (jobs !== null && jobs.length > 0);
  const loading = !firstCycleDone && !hasQueueData;
  // "Produced today" is shown only if the stored total is for the CURRENT reporting date; after a rollover with
  // a failed refresh, yesterday's total must not masquerade as today's.
  const todayProduced = produced !== null && produced.date === reportDay ? produced.total : null;
  const delayed: string[] = [];
  const stamp = (f: Freshness) => (f.okAt ? `last updated ${f.okAt.toLocaleTimeString("en-IN", { hour12: true })}` : "not yet loaded");
  const unavailable: string[] = [];
  if (reqFresh.failed) {
    if (requisitions !== null) delayed.push(`requisitions (${stamp(reqFresh)})`);
    else unavailable.push("requisitions");
  }
  if (jobFresh.failed) {
    if (jobs !== null) delayed.push(`production jobs (${stamp(jobFresh)})`);
    else unavailable.push("production jobs");
  }
  if (prodFresh.failed) {
    // A retained total is only shown for its own reporting date; otherwise the ticker hides it, so say so.
    if (todayProduced !== null) delayed.push(`production total (${stamp(prodFresh)})`);
    else unavailable.push("today's production total");
  }

  // Requisitions match a tab through their products (normalized); production jobs name their own department.
  const queue = useMemo(
    () =>
      [
        ...(requisitions ?? []).filter((r) => r.items.some((i) => productDepartmentMatchesTab(activeDept, i.product))),
        ...(jobs ?? []).filter((j) => j.jobTab === activeDept),
      ].sort(byAgeThenId),
    [requisitions, jobs, activeDept],
  );

  // Split: URGENT = needed for a sales order, STANDBY = production for stock (no order).
  const urgentReqs = queue.filter((r) => r.order_id !== null);
  const standbyReqs = queue.filter((r) => r.order_id === null);
  const emptyText = (text: string) =>
    jobs === null
      ? jobFresh.failed ? "Production jobs could not be loaded." : "Loading production jobs…"
      : requisitions === null
        ? reqFresh.failed ? "Requisitions could not be loaded." : "Loading requisitions…"
        : text;

  const DAILY_TARGET = 5000;

  if (loading)
    return (
      <div className="flex h-screen items-center justify-center bg-[#0B101E]">
        <Loader2 className="w-12 h-12 text-slate-500 animate-spin" />
      </div>
    );

  // Nothing could be read: never present that as "no requirements". Polling keeps retrying.
  if (!hasQueueData)
    return (
      <div className="flex min-h-screen flex-col bg-[#0B101E] text-white">
        <TopNavBar />
        <div className="flex flex-1 items-center justify-center px-6">
          <div role="alert" className="max-w-lg rounded-2xl border border-red-500/40 bg-[#161D2F] p-8 text-center">
            <AlertTriangle size={40} className="mx-auto mb-4 text-red-500" />
            <p className="text-2xl font-black tracking-wide">Unable to load factory floor data</p>
            <p className="mt-2 text-slate-400">Retrying automatically every {POLL_MS / 1000} seconds.</p>
          </div>
        </div>
      </div>
    );

  return (
    <div className="bg-[#0B101E] min-h-screen text-white font-sans overflow-hidden flex flex-col">
      <TopNavBar />

      <div className="flex-1 flex flex-col px-6 pt-24 pb-4 overflow-hidden">
        {(delayed.length > 0 || unavailable.length > 0) && (
          <div
            role="status"
            className="mb-4 shrink-0 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-bold text-amber-300"
          >
            Live data delayed
            {delayed.length > 0 && <> — showing the last update: {delayed.join("; ")}</>}
            {unavailable.length > 0 && <>{delayed.length > 0 ? "; " : " — "}unavailable: {unavailable.join("; ")}</>}. Retrying…
          </div>
        )}
        {/* HEADER & DEPARTMENT TABS */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6 shrink-0">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 bg-[#C4A052]/20 rounded-2xl flex items-center justify-center border border-[#C4A052]/30 shrink-0">
              <Monitor size={32} className="text-[#C4A052]" />
            </div>
            <div>
              <h1 className="text-3xl font-bold tracking-wide text-white">FACTORY FLOOR — LIVE</h1>
              <p className="text-slate-400 font-medium">
                Department Queue • <LiveClock />
              </p>
            </div>
          </div>

          <div className="flex overflow-x-auto gap-3 pb-2 scrollbar-hide">
            {DEPARTMENTS.map((dept) => (
              <button
                key={dept}
                onClick={() => setActiveDept(dept)}
                className={`px-6 py-3 rounded-xl font-bold whitespace-nowrap transition-all text-lg ${
                  activeDept === dept
                    ? "bg-white text-[#0B101E] shadow-lg"
                    : "bg-[#161D2F] text-slate-300 hover:bg-[#1E273C] border border-white/5"
                }`}
              >
                {DEPT_LABELS[dept] || dept}
              </button>
            ))}
          </div>
        </div>

        {/* TWO COLUMN LAYOUT */}
        <div className="flex-1 grid grid-cols-1 lg:grid-cols-2 gap-6 overflow-y-auto min-h-0">
          {/* URGENT REQUIREMENTS */}
          <section className="flex flex-col min-h-0">
            <div className="flex items-center gap-3 mb-4 shrink-0">
              <AlertTriangle size={26} className="text-red-500" />
              <h2 className="text-2xl font-black tracking-widest uppercase text-white">URGENT REQUIREMENTS</h2>
              <span className="bg-red-500/20 text-red-400 border border-red-500/30 px-3 py-1 rounded-full text-base font-bold ml-2">
                {urgentReqs.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto space-y-4 pr-2">
              {urgentReqs.length === 0 ? (
                <div className="bg-[#161D2F] border border-white/5 rounded-2xl p-10 text-center text-slate-500 font-bold text-xl">
                  {emptyText("No urgent requirements.")}
                </div>
              ) : (
                urgentReqs.map((req) => <RequisitionCard key={req.id} req={req} nowMs={nowMs} />)
              )}
            </div>
          </section>

          {/* STANDBY LOG */}
          <section className="flex flex-col min-h-0">
            <div className="flex items-center gap-3 mb-4 shrink-0">
              <Package size={26} className="text-emerald-500" />
              <h2 className="text-2xl font-black tracking-widest uppercase text-white">STANDBY LOG</h2>
              <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-3 py-1 rounded-full text-base font-bold ml-2">
                {standbyReqs.length}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto space-y-4 pr-2">
              {standbyReqs.length === 0 ? (
                <div className="bg-[#161D2F] border border-white/5 rounded-2xl p-10 text-center text-slate-500 font-bold text-xl">
                  {emptyText("No standby production tasks.")}
                </div>
              ) : (
                standbyReqs.map((req) => <RequisitionCard key={req.id} req={req} nowMs={nowMs} />)
              )}
            </div>
          </section>
        </div>

        {/* PRODUCTION TICKER */}
        <div className="shrink-0 mt-4">
          <div className="bg-[#161D2F] border border-white/5 rounded-2xl overflow-hidden">
            <motion.div
              className="flex items-center gap-8 px-6 py-4"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <Activity size={28} className="text-[#C4A052] shrink-0" />
              <div className="flex items-center gap-6 overflow-hidden">
                <TickerItem label="PRODUCED TODAY" value={todayProduced} color={todayProduced !== null && todayProduced >= DAILY_TARGET ? "text-emerald-400" : "text-[#C4A052]"} />
                <span className="text-slate-600 text-3xl font-thin">/</span>
                <TickerItem label="DAILY TARGET" value={DAILY_TARGET} color="text-slate-300" />
                <span className="text-slate-600 text-3xl font-thin">•</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-black tracking-widest text-slate-500 uppercase">Progress</span>
                  <div className="w-48 h-4 bg-[#0B101E] rounded-full overflow-hidden border border-white/5">
                    <motion.div
                      className={`h-full rounded-full ${todayProduced !== null && todayProduced >= DAILY_TARGET ? "bg-emerald-500" : "bg-[#C4A052]"}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${Math.min(((todayProduced ?? 0) / DAILY_TARGET) * 100, 100)}%` }}
                      transition={{ duration: 1, ease: "easeOut" }}
                    />
                  </div>
                  <span className="text-xl font-black text-white">{todayProduced === null ? "—" : `${Math.round((todayProduced / DAILY_TARGET) * 100)}%`}</span>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </div>
  );
};

/* ── Sub-Components ── */

const RequisitionCard = memo(function RequisitionCard({ req, nowMs }: { req: Requisition; nowMs: number }) {
  const ageHours = getAgeHours(req.created_at, nowMs);
  const isOverdue = ageHours > 4;

  const borderClass = isOverdue
    ? "border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.3)]"
    : "border-emerald-500/40";

  const ageLabel = ageHours < 1
    ? `${Math.round(ageHours * 60)}m ago`
    : `${Math.round(ageHours)}h ago`;

  return (
    <motion.div
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      className={`bg-[#161D2F] border-2 rounded-2xl overflow-hidden ${borderClass} ${isOverdue ? "animate-pulse" : ""}`}
    >
      <div className="p-5">
        <div className="flex justify-between items-center mb-4">
          <div>
            <p className="text-xs font-black tracking-widest text-slate-500 uppercase mb-1">{req.kind === "job" ? "Production job" : "Requisition"}</p>
            <p className="text-2xl font-mono font-bold text-white">{req.id.split("-")[0].toUpperCase()}</p>
          </div>
          <div className="text-right">
            <p className="text-xs font-black tracking-widest text-slate-500 uppercase mb-1">{req.kind === "job" ? "Status" : "Store"}</p>
            <p className="text-lg font-bold text-[#C4A052]">{req.target_store}</p>
          </div>
          <div className={`px-4 py-2 rounded-xl font-black text-lg ${isOverdue ? "bg-red-500/20 text-red-400" : "bg-emerald-500/20 text-emerald-400"}`}>
            {ageLabel}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {req.items.map((item) => (
            <div
              key={item.id}
              className="bg-[#0B101E] rounded-xl p-3 flex justify-between items-center border border-white/5"
            >
              <span className="font-bold text-slate-300 truncate pr-3 text-lg">{item.product?.name || "Unknown"}</span>
              <span className={`text-2xl font-black px-4 py-1 rounded-lg ${isOverdue ? "text-red-400 bg-red-500/10" : "text-emerald-400 bg-emerald-500/10"}`}>
                {req.kind === "job" && item.fulfilled_qty ? `${item.fulfilled_qty} / ${item.requested_qty}` : item.requested_qty}
              </span>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
});

function TickerItem({ label, value, color }: { label: string; value: number | null; color: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-sm font-black tracking-widest text-slate-500 uppercase">{label}</span>
      <span className={`text-3xl font-black ${color}`}>{value === null ? "—" : value.toLocaleString()}</span>
    </div>
  );
}

export default AdminDepartment;

import { useEffect, useState, useCallback, useContext, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Loader2, RefreshCw, Clock, Package, AlertTriangle, Zap } from "lucide-react";
import { getPackDescription, getPrimaryPackWeightKg } from "@/utils/pricing";
import { tvGroupOf } from "@/lib/productProductionDepartments";
import { productionJobsDb } from "@/lib/production-jobs/productionJobsDatabase";
import {
  TvDeviceSessionContext,
  fetchTvDepartmentProductionQueue,
  tvProductLabel,
  type TvRpcClient,
} from "@/lib/tvDevice";

// production_jobs is the governed production execution authority (RGS
// shortage demand -> create_production_shortage_demand -> production_jobs,
// and the PHH lifecycle RPCs that drive it through accepted/in_production/
// paused/completed). A TV built from `orders`/`order_items` alone -- as this
// module previously was -- never shows a job like an RGS-created shortage
// job unless it happens to also carry `urgent`/`red` priority, because that
// was the only production_jobs query this component ran. Central issue
// (owner runtime report, 2026-08-25): job E3ED28B0 (ARABIC_SWEETS, status
// pending, priority normal) was invisible on this TV for exactly that
// reason. This module now reads production_jobs directly, scoped to this
// TV's canonical department group, for every open job regardless of
// priority; priority only changes visual treatment (flash banner + red
// card), never whether a job appears at all.
type ProductRow = Database["public"]["Tables"]["products"]["Row"];
type ProductionJobBase = Database["public"]["Tables"]["production_jobs"]["Row"];

type ProductionJobProduct = Pick<
  ProductRow,
  | "name"
  | "sku"
  | "image_url"
  | "uom"
  | "net_weight_grams"
  | "avg_weight_per_pack"
  | "category"
  | "sub_category"
  | "packs_per_master_carton"
  | "pcs_per_master_carton"
  | "moq"
> | null;

type ProductionJobRow = Pick<
  ProductionJobBase,
  | "id"
  | "order_id"
  | "assigned_qty"
  | "produced_qty"
  | "priority"
  | "status"
  | "department"
  | "created_at"
> & {
  product: ProductionJobProduct;
  // Present on device-session rows; a device may not read `products`, so Core's named queue supplies these.
  product_id?: string | null;
  device_product_name?: string | null;
  device_sku?: string | null;
};

interface OrderLookup {
  id: string;
  company: { business_name: string } | null;
}

interface FactoryTVModuleProps {
  category: string;
  departmentFilter: string;
  title: string;
}

const REFRESH_INTERVAL = 30_000;
/** Upper bound for one queue read; inside the refresh interval so hung reads cannot pile up or hide staleness. */
const FETCH_DEADLINE_MS = 20_000;
const OPEN_STATUSES = ["pending", "accepted", "in_production", "paused"];

const FactoryTVModule = ({ category, departmentFilter, title }: FactoryTVModuleProps) => {
  const [jobs, setJobs] = useState<ProductionJobRow[]>([]);
  const [orderLookup, setOrderLookup] = useState<Map<string, OrderLookup>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // null until a request has actually succeeded: mount time is not a confirmed refresh.
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const tvGroup = tvGroupOf(departmentFilter);
  // True only under TvDeviceRoute's ACTIVE device branch. A dedicated TV identity is denied every table by RLS, so it
  // reads only Core's group-scoped department queue, which supplies the product name and SKU. If Core has not deployed
  // that RPC yet the board shows a short product reference, never an invented name.
  const deviceSession = useContext(TvDeviceSessionContext);
  const jobLabel = (job: ProductionJobRow, fallback: string) =>
    job.product?.name ||
    (deviceSession ? tvProductLabel(job.product_id, job.device_sku, job.device_product_name) : fallback);

  // Only the newest refresh may update the board: a slow older response must not overwrite a newer one, nor
  // re-stamp lastRefresh as fresh.
  const latestRequest = useRef(0);
  // The one table-read transport request this wall may have in flight (the device RPC path is a protected contract and
  // is not cancellable from here): a newer read, the deadline or unmount aborts the previous one.
  const activeRead = useRef<AbortController | null>(null);

  const fetchJobs = useCallback(async () => {
    const requestId = ++latestRequest.current;
    // A read that never settles is abandoned at the deadline: the wall shows the (existing) error state instead of
    // spinning or sitting silently on stale data, and a late answer is discarded.
    let expired = false;
    const isLatest = () => requestId === latestRequest.current && !expired;
    activeRead.current?.abort();
    const controller = new AbortController();
    activeRead.current = controller;
    const withSignal = <Q,>(query: Q): Q =>
      typeof (query as { abortSignal?: unknown }).abortSignal === "function"
        ? (query as unknown as { abortSignal: (s: AbortSignal) => Q }).abortSignal(controller.signal)
        : query;
    const deadline = setTimeout(() => {
      if (requestId !== latestRequest.current) return;
      expired = true;
      controller.abort();
      setError("Production queue timed out");
      setLoading(false);
    }, FETCH_DEADLINE_MS);
    try {
      if (!tvGroup) {
        setError(`Unrecognised department filter: ${departmentFilter}`);
        setLoading(false);
        return;
      }

      if (deviceSession) {
        try {
          const queue = await fetchTvDepartmentProductionQueue(supabase as unknown as TvRpcClient);
          if (!isLatest()) return;
          setJobs(
            queue.map((row) => ({
              id: row.id,
              order_id: row.order_id,
              assigned_qty: row.assigned_qty ?? 0,
              produced_qty: row.produced_qty ?? 0,
              priority: row.priority ?? "normal",
              status: row.status ?? "pending",
              department: row.department ?? "",
              created_at: row.created_at ?? "",
              product_id: row.product_id,
              device_product_name: row.product_name ?? null,
              device_sku: row.sku ?? null,
              product: null,
            })) as unknown as ProductionJobRow[],
          );
          setOrderLookup(new Map());
          setError(null);
          setLastRefresh(new Date());
        } catch (queueError) {
          if (!isLatest()) return;
          console.error("TV device queue error:", queueError);
          setError(queueError instanceof Error ? queueError.message : "TV production queue unavailable");
        }
        setLoading(false);
        return;
      }

      const { data, error: jobsError } = await withSignal(productionJobsDb
        .from("production_jobs")
        .select(
          "id, order_id, assigned_qty, produced_qty, priority, status, department, created_at, product:products(name, sku, image_url, uom, net_weight_grams, avg_weight_per_pack, category, sub_category, packs_per_master_carton, pcs_per_master_carton, moq)",
        )
        .eq("canonical_department", tvGroup)
        .in("status", OPEN_STATUSES)
        .order("created_at", { ascending: true }));

      if (!isLatest()) return;
      if (jobsError) {
        console.error("TV fetch error:", jobsError);
        setError(jobsError.message);
        setLoading(false);
        return;
      }

      const rows = (data as unknown as ProductionJobRow[]) ?? [];
      setJobs(rows);
      setError(null);

      const orderIds = Array.from(new Set(rows.map((r) => r.order_id).filter((id): id is string => !!id)));
      if (orderIds.length > 0) {
        const { data: orderRows, error: orderErr } = await withSignal(supabase
          .from("orders")
          .select("id, company:companies(business_name)")
          .in("id", orderIds));
        if (!isLatest()) return;
        if (!orderErr && orderRows) {
          setOrderLookup(new Map((orderRows as unknown as OrderLookup[]).map((o) => [o.id, o])));
        }
      } else {
        setOrderLookup(new Map());
      }

      setLastRefresh(new Date());
      setLoading(false);
    } finally {
      clearTimeout(deadline);
    }
  }, [tvGroup, departmentFilter, deviceSession]);

  useEffect(() => {
    fetchJobs();
    const interval = setInterval(fetchJobs, REFRESH_INTERVAL);
    return () => {
      clearInterval(interval);
      activeRead.current?.abort();
      activeRead.current = null;
    };
  }, [fetchJobs]);

  const urgentJobs = jobs.filter((j) => j.priority === "urgent" || j.priority === "red");
  const totalAssigned = jobs.reduce((s, j) => s + (j.assigned_qty ?? 0), 0);

  if (loading) {
    return (
      <div className="appverse-shell fixed inset-0 bg-ops-espresso flex items-center justify-center z-[100]">
        <Loader2 size={72} className="animate-spin text-ops-gold-highlight" />
      </div>
    );
  }

  if (error) {
    // V07 (Display stale/offline): the board's own 30s poll keeps retrying underneath this view, so
    // "Reconnecting" is real, not decorative -- the next successful fetchJobs() replaces this screen itself.
    return (
      <div className="appverse-shell fixed inset-0 bg-ops-espresso text-ops-inverse z-[100] flex flex-col items-center justify-center gap-5 px-8 text-center">
        <AlertTriangle size={72} className="text-ops-copperwood" />
        <p className="font-ui text-5xl font-semibold tracking-wide">Could not load {title}</p>
        <p className="font-ui text-xl text-ops-inverse/70">{error}</p>
        <p className="font-ui text-2xl font-semibold uppercase tracking-[0.18em] text-ops-sunlit-clay">
          {lastRefresh ? (
            <>
              Last confirmed{" "}
              <span className="tabular-nums">
                {lastRefresh.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
              </span>
            </>
          ) : (
            "No successful refresh yet"
          )}
        </p>
        <p className="font-ui text-lg text-ops-inverse/60">Reconnecting · resumes automatically</p>
      </div>
    );
  }

  return (
    <div
      className="appverse-shell fixed inset-0 bg-ops-espresso text-ops-inverse z-[100] flex flex-col overflow-hidden"
      data-testid="macro-factory-tv-surface"
    >
      <header className="flex items-center justify-between px-10 py-6 bg-ops-secondary-ink border-b-2 border-ops-champagne shrink-0">
        <div className="flex items-center gap-5">
          <Package size={44} className="text-ops-gold-highlight" />
          <h1 className="font-ui text-5xl font-semibold tracking-wide uppercase">{title}</h1>
        </div>
        <div className="flex items-center gap-8">
          <div className="text-right">
            <p className="font-ui text-xl font-semibold uppercase tracking-[0.18em] text-ops-inverse/70">Open Jobs</p>
            <p className="font-ui tabular-nums text-7xl font-semibold text-ops-gold-highlight">{jobs.length}</p>
          </div>
          <div className="text-right">
            <p className="font-ui text-xl font-semibold uppercase tracking-[0.18em] text-ops-inverse/70">Total Assigned</p>
            <p className="font-ui tabular-nums text-7xl font-semibold text-ops-sunlit-clay">{totalAssigned}</p>
          </div>
          <div className="flex items-center gap-2 text-ops-inverse/70 text-lg ml-4">
            <RefreshCw size={18} className="animate-spin" style={{ animationDuration: "4s" }} />
            <span className="tabular-nums">
              {lastRefresh
                ? lastRefresh.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })
                : "--:--:--"}
            </span>
          </div>
        </div>
      </header>

      {urgentJobs.length > 0 && (
        <div className="bg-ops-copperwood px-10 py-4 flex items-center gap-5 animate-pulse shrink-0" style={{ animationDuration: "1.5s" }}>
          <Zap size={32} className="text-ops-inverse shrink-0" />
          <div className="flex gap-8 overflow-x-auto flex-1">
            {urgentJobs.map((job) => (
              <div key={job.id} className="flex items-center gap-3 shrink-0">
                <span
                  className={`px-3 py-1 rounded font-ui text-base font-semibold uppercase ${
                    job.priority === "red" ? "bg-ops-inverse text-ops-copperwood" : "bg-ops-sunlit-clay text-ops-espresso"
                  }`}
                >
                  {job.priority}
                </span>
                <span className="font-ui font-semibold text-2xl text-ops-inverse">{jobLabel(job, "Unknown")}</span>
                <span className="font-ui tabular-nums font-semibold text-2xl text-ops-inverse/80">×{job.assigned_qty}</span>
              </div>
            ))}
          </div>
          <AlertTriangle size={32} className="text-ops-inverse shrink-0" />
        </div>
      )}

      <main className="flex-1 overflow-auto p-8">
        {jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-ops-inverse/70">
            <Package size={96} className="mb-5 opacity-40" />
            <p className="font-ui text-4xl font-semibold">No Open Production Jobs</p>
            <p className="font-ui text-2xl mt-2">All caught up for {title}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-7">
            {jobs.map((job) => {
              const daysSince = job.created_at
                ? Math.floor((Date.now() - new Date(job.created_at).getTime()) / 86400000)
                : 0;
              const hoursSince = job.created_at
                ? Math.floor((Date.now() - new Date(job.created_at).getTime()) / 3600000)
                : 0;
              const isPriorityUrgent = job.priority === "urgent" || job.priority === "red";
              const isAgingUrgent = hoursSince > 4;
              // Hard stop / blocked / overdue band (Copperwood) takes precedence over every other status band.
              const isUrgent = isPriorityUrgent || isAgingUrgent;
              const order = job.order_id ? orderLookup.get(job.order_id) : null;
              const remaining = Math.max(0, (job.assigned_qty ?? 0) - (job.produced_qty ?? 0));

              // Status color band: hard stop (Copperwood) > active/on track (Olive Leaf) > at risk/paused (Sunlit Clay) > queued (Parchment).
              const band = isUrgent
                ? "border-2 border-ops-copperwood bg-ops-copperwood/15 animate-pulse"
                : job.status === "in_production"
                  ? "border border-ops-olive-leaf bg-ops-black-forest/30"
                  : job.status === "paused"
                    ? "border border-ops-sunlit-clay bg-ops-sunlit-clay/10"
                    : "border border-ops-border bg-ops-parchment/10";

              const statusBadge =
                job.status === "in_production"
                  ? "bg-ops-olive-leaf text-ops-inverse"
                  : job.status === "paused"
                    ? "bg-ops-sunlit-clay text-ops-espresso"
                    : "bg-ops-parchment text-ops-espresso";

              return (
                <div
                  key={job.id}
                  data-job-id={job.id}
                  data-job-short-id={job.id.slice(0, 8).toUpperCase()}
                  data-job-status={job.status}
                  data-priority={job.priority}
                  data-canonical-department={tvGroup}
                  data-assigned-qty={job.assigned_qty}
                  data-produced-qty={job.produced_qty ?? 0}
                  className={`rounded-2xl p-7 flex flex-col gap-4 transition-all ${band}`}
                  style={isUrgent ? { animationDuration: "3s" } : undefined}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <p className="font-ui tabular-nums text-4xl font-semibold text-ops-inverse tracking-wide">
                        #{job.id.slice(0, 8).toUpperCase()}
                      </p>
                      <p className="font-ui text-xl text-ops-inverse/70 mt-1">
                        {order?.company?.business_name ?? "RGS / Internal Demand"}
                      </p>
                    </div>
                    <div className="text-right">
                      {isPriorityUrgent && (
                        <div className="flex items-center gap-1 text-ops-copperwood mb-1">
                          <AlertTriangle size={20} />
                          <span className="font-ui text-base font-semibold">{job.priority.toUpperCase()}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1 text-ops-inverse/70">
                        <Clock size={16} />
                        <span className="font-ui tabular-nums text-base">{daysSince > 0 ? `${daysSince}d ago` : `${hoursSince}h ago`}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 space-y-2">
                    <div className="flex justify-between items-center bg-ops-espresso/40 rounded-lg px-5 py-4">
                      <div className="flex-1">
                        <p className="font-ui text-2xl font-semibold text-ops-inverse truncate">
                          {jobLabel(job, "Unknown Item")}
                        </p>
                        <p className="font-ui text-base text-ops-inverse/70">
                          {job.product ? getPackDescription(job.product) : ""}
                        </p>
                      </div>
                      <span className="font-ui tabular-nums text-4xl font-semibold text-ops-sunlit-clay ml-4">
                        {job.product?.uom?.toLowerCase() === "kg"
                          ? `${remaining} × ${getPrimaryPackWeightKg(job.product)}kg`
                          : `×${remaining}`}
                      </span>
                    </div>
                  </div>

                  <div className="bg-ops-espresso/60 rounded-xl px-5 py-4 flex items-center justify-between">
                    <span className="font-ui text-xl text-ops-inverse/70">Assigned / Produced</span>
                    <span className="font-ui tabular-nums text-3xl font-semibold text-ops-gold-highlight">
                      {job.assigned_qty} / {job.produced_qty ?? 0}
                    </span>
                  </div>

                  <div className="pt-2 border-t border-ops-border/40">
                    <span className={`inline-block px-4 py-1.5 rounded-full font-ui text-base font-semibold uppercase tracking-wider ${statusBadge}`}>
                      {job.status.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <footer className="bg-ops-secondary-ink border-t border-ops-border/30 px-10 py-4 flex items-center justify-between shrink-0">
        <p className="font-ui text-base text-ops-inverse/70">
          {title} • Factory TV Module • Auto-refreshes every 30s
        </p>
        <p className="font-ui text-base text-ops-inverse/70">
          Oasis Baklawa B2B Platform
        </p>
      </footer>
    </div>
  );
};

export default FactoryTVModule;

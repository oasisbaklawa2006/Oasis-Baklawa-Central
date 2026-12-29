import { formatJobQuantity, jobPackWeightKg, JOB_RESERVATION_SELECT } from "@/lib/production-lifecycle/jobQuantity";
import { useEffect, useState, useCallback, useContext, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Loader2, AlertTriangle } from "lucide-react";
import { DepartmentWall, type WallCard, type WallRow, type WallTone } from "@/components/tv/DepartmentWall";
import { productionRoles } from "@/lib/tv/roleActions";
import { dueOf } from "@/lib/tv/dueDate";
import { factoryTime, formatQty } from "@/lib/packingFloor/packingFloor";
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
  reservation?: { order_conversion_v1?: unknown } | null;
  // Present on device-session rows; a device may not read `products`, so Core's named queue supplies these.
  product_id?: string | null;
  device_product_name?: string | null;
  device_sku?: string | null;
  device_image_url?: string | null;
  device_order_number?: string | null;
  device_customer_name?: string | null;
  device_due_date?: string | null;
};

interface OrderLookup {
  id: string;
  order_number?: string | null;
  company: { business_name: string } | null;
  admin_promised_date?: string | null;
  requested_dispatch_date?: string | null;
  system_estimated_date?: string | null;
  estimated_despatch_date?: string | null;
}

interface FactoryTVModuleProps {
  category: string;
  departmentFilter: string;
  title: string;
}

/** The wall already marked a job as ageing after four hours. */
const LONG_OPEN_HOURS = 4;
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
              device_image_url: row.image_url ?? null,
              device_order_number: row.order_number ?? null,
              device_customer_name: row.customer_name ?? null,
              device_due_date: row.due_date ?? null,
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
          `id, order_id, assigned_qty, produced_qty, priority, status, department, created_at, product:products(name, sku, image_url, uom, net_weight_grams, avg_weight_per_pack, category, sub_category, packs_per_master_carton, pcs_per_master_carton, moq), ${JOB_RESERVATION_SELECT}`,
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
          .select("id, order_number, admin_promised_date, requested_dispatch_date, system_estimated_date, estimated_despatch_date, company:companies(business_name)")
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
    void fetchJobs();
    const interval = setInterval(() => { void fetchJobs(); }, REFRESH_INTERVAL);
    return () => {
      clearInterval(interval);
      activeRead.current?.abort();
      activeRead.current = null;
    };
  }, [fetchJobs]);

  const urgentJobs = jobs.filter((j) => j.priority === "urgent" || j.priority === "red");
  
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

  const now = Date.now();
  const hoursOpen = (job: ProductionJobRow) => (job.created_at ? Math.floor((now - new Date(job.created_at).getTime()) / 3_600_000) : 0);
  const isUrgent = (job: ProductionJobRow) => job.priority === "urgent" || job.priority === "red";
  const isLong = (job: ProductionJobRow) => hoursOpen(job) > LONG_OPEN_HOURS;
  const orderOf = (job: ProductionJobRow) => (job.order_id ? orderLookup.get(job.order_id) : undefined);
  const dueFor = (job: ProductionJobRow) => {
    const order = orderOf(job);
    return dueOf(job.device_due_date ?? order?.admin_promised_date ?? order?.requested_dispatch_date ?? order?.system_estimated_date ?? order?.estimated_despatch_date, now);
  };
  // Urgent, then due today or overdue, then paused, then by dispatch date, so page one is always the work that matters most.
  const rank = (job: ProductionJobRow) => {
    const days = dueFor(job)?.days;
    return isUrgent(job) ? 0 : days !== undefined && days <= 0 ? 1 : job.status === "paused" ? 2 : isLong(job) ? 3 : 4;
  };
  const ordered = [...jobs].sort((a, b) => rank(a) - rank(b) || (dueFor(a)?.days ?? Number.MAX_SAFE_INTEGER) - (dueFor(b)?.days ?? Number.MAX_SAFE_INTEGER));
  const roles = productionRoles(ordered.map((job) => {
    const toGo = Math.max(0, (job.assigned_qty ?? 0) - (job.produced_qty ?? 0));
    const count = jobPackWeightKg(job) !== null ? formatJobQuantity(job, toGo) : `${formatQty(toGo)} ${job.product?.uom?.toLowerCase() ?? ""}`.trim();
    return { name: jobLabel(job, "an unnamed item"), status: job.status, toGo, left: `${count} to go` };
  }));
  const cards: WallCard[] = ordered.map((job) => {
    const made = job.produced_qty ?? 0;
    const short = Math.max(0, (job.assigned_qty ?? 0) - made);
    const hours = hoursOpen(job);
    // An order job counts sealed packs here and keeps kilograms underneath; the unit of an older job is the product's own.
    const inPacks = jobPackWeightKg(job) !== null;
    const count = (kg: number) => (inPacks ? formatJobQuantity(job, kg) : formatQty(kg));
    const customer = job.device_customer_name ?? orderOf(job)?.company?.business_name;
    const orderNumber = job.device_order_number || orderOf(job)?.order_number;
    const due = dueFor(job);
    const age = hours >= 48 ? `${Math.floor(hours / 24)} days open` : hours < 1 ? "New" : `${hours}h open`;
    const [badge, tone]: [string, WallTone] = isUrgent(job) ? [job.priority === "red" ? "Emergency" : "Urgent", "urgent"]
      : job.status === "paused" ? ["Paused", "urgent"]
      : short === 0 ? ["All made", "ok"]
      : isLong(job) ? ["Late", "partial"]
      : job.status === "in_production" ? [made > 0 ? "Partial" : "On track", made > 0 ? "partial" : "ok"]
      : [job.status === "accepted" ? "Accepted" : "New", "idle"];
    return {
      key: job.id, tone, badge,
      title: `${job.order_id ? orderNumber || `SO-${job.order_id.slice(0, 8).toUpperCase()}` : `JOB-${job.id.slice(0, 8).toUpperCase()}`} • ${customer ?? (job.order_id ? "Customer order" : "Ready Goods Store")}`,
      item: jobLabel(job, "Unknown Item"),
      quantity: inPacks ? formatJobQuantity(job) : `× ${formatQty(job.assigned_qty ?? 0)}${job.product?.uom ? ` ${job.product.uom.toLowerCase()}` : ""}`,
      note: `${made > 0 ? `${count(made)} made${short > 0 ? `, ${count(short)} to go` : ""}` : "Nothing made yet"} • ${job.status === "pending" ? "not accepted yet" : job.status.replace(/_/g, " ")}`,
      aside: due ? `${due.label} • ${age}` : age,
      dueNow: !!due && (due.today || due.late),
      image: job.device_image_url || job.product?.image_url || undefined,
      data: {
        "data-job-id": job.id, "data-job-short-id": job.id.slice(0, 8).toUpperCase(), "data-job-status": job.status, "data-priority": job.priority,
        "data-canonical-department": tvGroup ?? undefined, "data-assigned-qty": job.assigned_qty, "data-produced-qty": made,
      },
    };
  });

  // Kilograms and packs must never be added up, so an item keeps the unit of its jobs.
  const bySku = new Map<string, { name: string; unit: string; demand: number; ready: number }>();
  for (const job of jobs) {
    const pack = jobPackWeightKg(job);
    const unit = pack === null ? job.product?.uom?.toLowerCase() ?? "" : "packs";
    const name = jobLabel(job, job.product?.sku ?? "Unknown item");
    const key = `${job.product?.sku || job.device_sku || name}|${unit}`;
    const row = bySku.get(key) ?? { name, unit, demand: 0, ready: 0 };
    row.demand += (job.assigned_qty ?? 0) / (pack ?? 1);
    row.ready += (job.produced_qty ?? 0) / (pack ?? 1);
    bySku.set(key, row);
  }
  const rows: WallRow[] = [...bySku].map(([key, v]) => ({ key, ...v, gap: Math.max(0, v.demand - v.ready) })).sort((a, b) => b.gap - a.gap)
    .map((v) => ({ key: v.key, cells: [v.name, `${formatQty(v.demand)} ${v.unit}`.trim(), formatQty(v.ready), formatQty(v.gap)], alert: v.gap > 0 }));

  const paused = jobs.filter((j) => j.status === "paused").length;
  const waiting = jobs.filter((j) => j.status === "pending").length;
  const long = jobs.filter(isLong).length;
  const dueNow = jobs.filter((j) => (dueFor(j)?.days ?? 1) <= 0).length;
  const plural = (n: number) => `${n} job${n === 1 ? "" : "s"}`;
  const alert = [
    dueNow ? `${plural(dueNow)} due today or overdue` : "",
    urgentJobs.length ? `${plural(urgentJobs.length)} marked urgent` : "",
    paused ? `${plural(paused)} paused` : "",
    long ? `${plural(long)} open more than ${LONG_OPEN_HOURS} hours` : "",
  ].filter(Boolean).join(" • ");

  return (
    <DepartmentWall
      testId="macro-factory-tv-surface"
      roles={roles}
      title={title}
      subtitle={category}
      clock={factoryTime(now)}
      updated={lastRefresh ? `Updated ${factoryTime(lastRefresh)}` : "Waiting for data"}
      alert={alert}
      cardsTitle="Orders for this department"
      cards={cards}
      empty={<><p className="text-[34px] font-semibold">No Open Production Jobs</p><p className="mt-2 text-[24px]">All caught up for {title}</p></>}
      tableTitle="Totals to make"
      columns={["ITEM", "NEEDED", "MADE", "TO MAKE"]}
      rows={rows}
      factsTitle="Floor status"
      facts={[
        { tone: "ok", text: `${plural(jobs.filter((j) => j.status === "in_production").length)} in production` },
        { tone: waiting ? "partial" : "ok", text: waiting ? `${plural(waiting)} waiting to be accepted` : "Every job is accepted" },
        { tone: paused ? "urgent" : "ok", text: paused ? `${plural(paused)} paused` : "Nothing is paused" },
      ]}
      footer="This screen is read only. Operators act on the handheld. Goods count as stock only after Ready Goods accepts them."
    />
  );
};

export default FactoryTVModule;

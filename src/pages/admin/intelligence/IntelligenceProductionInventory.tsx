import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { useOpenProductionJobsCount } from "@/hooks/useOpenProductionJobsCount";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";
import GovernedMetricTile from "@/components/appverse/GovernedMetricTile";

export default function IntelligenceProductionInventory() {
  const { role } = useAuth();
  const { loading, error, projection } = useManagementCommandCenter();
  const { count: openJobsCount, error: openJobsError, loading: openJobsLoading } = useOpenProductionJobsCount();
  const allowedModules = getAllowedModulesForRole(role);

  return (
    <IntelligenceShell
      activeKey="I04"
      title="Production & inventory"
      subtitle="Open production jobs, beside the production and packing picture from orders."
      allowedModules={allowedModules}
    >
      {loading ? (
        <p className="text-sm text-ops-olive-grey">Loading...</p>
      ) : error ? (
        <p role="alert" className="text-sm font-medium text-destructive">Could not load this page: {error}</p>
      ) : !projection ? (
        <p className="text-sm text-ops-olive-grey">No figures available.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-ops-olive-grey">Open production jobs</span>
              <span className="rounded-full border border-ops-border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-ops-secondary-ink">
                {openJobsLoading ? "Loading" : openJobsError ? "Unavailable" : "Observed"}
              </span>
            </div>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-ops-espresso">
              {openJobsLoading ? "Loading..." : openJobsError || openJobsCount === null ? "Unavailable" : openJobsCount.toLocaleString("en-IN")}
            </p>
            <p className="mt-1 text-xs text-ops-olive-grey">From production jobs</p>
          </div>
          <GovernedMetricTile label="Production in flight (orders-derived)" metric={projection.operational.productionInFlight} />
          <GovernedMetricTile label="Packed, awaiting dispatch" metric={projection.operational.packedAwaitingDispatch} />
        </div>
      )}
    </IntelligenceShell>
  );
}

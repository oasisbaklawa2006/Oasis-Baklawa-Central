import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";
import GovernedMetricTile from "@/components/appverse/GovernedMetricTile";

export default function IntelligenceTraceDispatch() {
  const { role } = useAuth();
  const { loading, error, projection } = useManagementCommandCenter();
  const allowedModules = getAllowedModulesForRole(role);
  const delayRisk = projection?.delayRisk;

  return (
    <IntelligenceShell
      activeKey="I05"
      title="Trace & dispatch"
      subtitle="Dispatch volume and packed orders still waiting. Carton-level Trace identity and gate scans live in the separate Oasis Trace application and are not duplicated here."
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
          <GovernedMetricTile label="Dispatched" metric={projection.operational.dispatchedCount} />
          {delayRisk ? (
            <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
              <p className="text-xs font-medium text-ops-olive-grey">Packed, awaiting dispatch</p>
              <p className="mt-2 text-xl font-semibold tabular-nums text-ops-espresso">
                {delayRisk.orderDerivedSemantics === "unavailable" || delayRisk.dispatchBottleneckCount === null
                  ? "Unavailable"
                  : delayRisk.dispatchBottleneckCount.toLocaleString("en-IN")}
              </p>
            </div>
          ) : null}
        </div>
      )}
    </IntelligenceShell>
  );
}

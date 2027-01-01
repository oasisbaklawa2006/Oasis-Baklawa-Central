import { useAuth } from "@/hooks/useAuth";
import { useCurrency } from "@/hooks/useCurrency";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";
import GovernedMetricTile from "@/components/appverse/GovernedMetricTile";

export default function IntelligenceOverview() {
  const { role } = useAuth();
  const { format } = useCurrency();
  const { loading, error, projection } = useManagementCommandCenter();
  const allowedModules = getAllowedModulesForRole(role);

  return (
    <IntelligenceShell
      activeKey="I01"
      title="Intelligence overview"
      subtitle="Governed operating position as of now, across all actionable orders (not limited to a period). Every figure below states its own provenance -- observed, forecast, or unavailable -- never inferred."
      allowedModules={allowedModules}
    >
      {loading ? (
        <p className="text-sm text-ops-olive-grey">Loading governed metrics...</p>
      ) : error ? (
        <p role="alert" className="text-sm font-medium text-destructive">Could not load this page: {error}</p>
      ) : projection ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <GovernedMetricTile label="Sales orders" metric={projection.operational.salesOrderCount} />
          <GovernedMetricTile
            label="Sales order value"
            metric={projection.operational.salesOrderValue}
            formatValue={format}
          />
          <GovernedMetricTile label="Production in flight" metric={projection.operational.productionInFlight} />
          <GovernedMetricTile label="Packed, awaiting dispatch" metric={projection.operational.packedAwaitingDispatch} />
          <GovernedMetricTile label="Dispatched" metric={projection.operational.dispatchedCount} />
          <GovernedMetricTile
            label="Collections pending"
            metric={projection.operational.collectionsPending}
            formatValue={format}
          />
        </div>
      ) : (
        <p className="text-sm text-ops-olive-grey">No figures available.</p>
      )}
    </IntelligenceShell>
  );
}

import { useAuth } from "@/hooks/useAuth";
import { useCurrency } from "@/hooks/useCurrency";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";
import GovernedMetricTile from "@/components/appverse/GovernedMetricTile";

export default function IntelligenceFinanceCollections() {
  const { role } = useAuth();
  const { format } = useCurrency();
  const { loading, error, projection, canViewFinance } = useManagementCommandCenter();
  const allowedModules = getAllowedModulesForRole(role);
  const collections = projection?.collections ?? null;

  return (
    <IntelligenceShell
      activeKey="I03"
      title="Finance & collections"
      subtitle="Collections exposure and recoverability, sourced from Core #255 finance bindings. Collections is null where the backend has not supplied this slice."
      allowedModules={allowedModules}
    >
      {loading ? (
        <p className="text-sm text-ops-olive-grey">Loading...</p>
      ) : error ? (
        <p className="text-sm text-ops-copperwood">{error}</p>
      ) : !canViewFinance ? (
        <p className="text-sm text-ops-olive-grey">Finance figures are gated by role and are not available to your account.</p>
      ) : !collections ? (
        <p className="text-sm text-ops-copperwood">Unavailable -- no finance/collections contract supplied by the backend for this period.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <GovernedMetricTile label="Recoverable outstanding" metric={collections.recoverableOutstanding} formatValue={format} />
          <GovernedMetricTile label="Recovered in period" metric={collections.recoveredInPeriod} formatValue={format} />
          <GovernedMetricTile label="Disputed or held" metric={collections.disputedOrHeld} formatValue={format} />
          <GovernedMetricTile label="Wallet exposure" metric={collections.walletExposure} formatValue={format} />
          <GovernedMetricTile label="Credit exposure" metric={collections.creditExposure} formatValue={format} />
          <GovernedMetricTile label="Profitability" metric={collections.profitability} formatValue={format} />
        </div>
      )}
    </IntelligenceShell>
  );
}

import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";

function cellValue(value: number | null, semantics: "observed" | "forecast" | "unavailable", blocker?: string) {
  if (semantics === "unavailable" || value === null) {
    return <span className="text-ops-copperwood">{blocker ?? "Unavailable"}</span>;
  }
  return <span className="tabular-nums text-ops-espresso">{value.toLocaleString("en-IN")}</span>;
}

export default function IntelligenceOrdersRisk() {
  const { role } = useAuth();
  const { loading, error, projection } = useManagementCommandCenter();
  const allowedModules = getAllowedModulesForRole(role);
  const delayRisk = projection?.delayRisk;

  return (
    <IntelligenceShell
      activeKey="I02"
      title="Orders & customer risk"
      subtitle="Delay and credit risk signals derived from orders. Fields the backend has not yet wired report Unavailable rather than a guessed value."
      allowedModules={allowedModules}
    >
      {loading ? (
        <p className="text-sm text-ops-olive-grey">Loading...</p>
      ) : error ? (
        <p role="alert" className="text-sm font-medium text-destructive">Could not load this page: {error}</p>
      ) : !delayRisk ? (
        <p className="text-sm text-ops-olive-grey">No figures available.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
            <p className="text-xs font-medium text-ops-olive-grey">Finance holds</p>
            <p className="mt-2 text-xl font-semibold">
              {cellValue(delayRisk.financeHoldCount, delayRisk.orderDerivedSemantics, delayRisk.orderDerivedBlocker)}
            </p>
          </div>
          <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
            <p className="text-xs font-medium text-ops-olive-grey">Awaiting final payment</p>
            <p className="mt-2 text-xl font-semibold">
              {cellValue(
                delayRisk.awaitingFinalPaymentCount,
                delayRisk.orderDerivedSemantics,
                delayRisk.orderDerivedBlocker,
              )}
            </p>
          </div>
          <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
            <p className="text-xs font-medium text-ops-olive-grey">Packed, awaiting dispatch</p>
            <p className="mt-2 text-xl font-semibold">
              {cellValue(
                delayRisk.dispatchBottleneckCount,
                delayRisk.orderDerivedSemantics,
                delayRisk.orderDerivedBlocker,
              )}
            </p>
          </div>
          <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
            <p className="text-xs font-medium text-ops-olive-grey">Disputed ledger entries</p>
            <p className="mt-2 text-xl font-semibold">
              {cellValue(
                delayRisk.disputedLedgerCount,
                delayRisk.disputedLedgerSemantics,
                delayRisk.disputedLedgerBlocker,
              )}
            </p>
          </div>
        </div>
      )}
    </IntelligenceShell>
  );
}

import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";

export default function IntelligenceComplianceGovernance() {
  const { role } = useAuth();
  const { loading, error, projection } = useManagementCommandCenter();
  const allowedModules = getAllowedModulesForRole(role);

  return (
    <IntelligenceShell
      activeKey="I07"
      title="Compliance & governance"
      subtitle="EAN/FSSAI/label/HSN-GST compliance exceptions from the registry. Each exception links directly to the record it was raised against."
      allowedModules={allowedModules}
    >
      {loading ? (
        <p className="text-sm text-ops-olive-grey">Loading...</p>
      ) : error ? (
        <p className="text-sm text-ops-copperwood">{error}</p>
      ) : !projection ? (
        <p className="text-sm text-ops-olive-grey">No governed projection available.</p>
      ) : projection.complianceDataUnavailable ? (
        <p className="text-sm text-ops-copperwood">Unavailable -- compliance registry could not be read for this period.</p>
      ) : projection.complianceExceptions.length === 0 ? (
        <p className="text-sm text-ops-olive-grey">No open compliance exceptions.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {projection.complianceExceptions.map((exception) => (
            <li
              key={exception.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-ops-border bg-ops-panel p-3"
            >
              <div>
                <p className="text-sm font-medium text-ops-espresso">{exception.entityLabel}</p>
                <p className="text-xs text-ops-olive-grey">{exception.message}</p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${
                    exception.severity === "critical"
                      ? "border-ops-copperwood/50 text-ops-copperwood"
                      : exception.severity === "high"
                        ? "border-ops-sunlit-clay/50 text-ops-sunlit-clay"
                        : "border-ops-border text-ops-secondary-ink"
                  }`}
                >
                  {exception.severity}
                </span>
                <Link to={exception.drillRoute} className="text-xs font-medium text-ops-olive-leaf hover:underline">
                  Review
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </IntelligenceShell>
  );
}

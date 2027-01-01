import { Link } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import { isAuthorizedForAdminPath } from "@/lib/appverse/routeAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";
import ShowFirst from "@/components/appverse/ShowFirst";

/** AdminProducts selects a record from `?productId=`; the registry emits `?highlight=`. Company routes pass through. */
function productRecordRoute(route: string): string {
  const prefix = "/admin/products?highlight=";
  return route.startsWith(prefix) ? `/admin/products?productId=${route.slice(prefix.length)}` : route;
}

interface ReviewableException {
  category: string;
  entityType: string;
  entityId: string;
  drillRoute: string;
}

/** Where Review goes: label exceptions open the affected product record; others use the registry route. */
function reviewRoute(exception: ReviewableException): string {
  if (exception.category === "label" && exception.entityType === "product") {
    return `/admin/products?productId=${encodeURIComponent(exception.entityId)}`;
  }
  return productRecordRoute(exception.drillRoute);
}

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
        <p role="alert" className="text-sm font-medium text-destructive">Could not load this page: {error}</p>
      ) : !projection ? (
        <p className="text-sm text-ops-olive-grey">No figures available.</p>
      ) : projection.complianceDataUnavailable ? (
        <p className="text-sm text-ops-copperwood">Unavailable -- compliance registry could not be read for this period.</p>
      ) : projection.complianceExceptions.length === 0 ? (
        <p className="text-sm text-ops-olive-grey">No open compliance exceptions.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          <ShowFirst inList>{projection.complianceExceptions.map((exception) => (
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
                {isAuthorizedForAdminPath(reviewRoute(exception).split("?")[0], role) ? (
                  <Link to={reviewRoute(exception)} className="text-xs font-medium text-ops-olive-leaf hover:underline">
                    Review
                  </Link>
                ) : (
                  <span className="text-xs text-ops-muted-ink">Your role cannot open this record</span>
                )}
              </div>
            </li>
          ))}</ShowFirst>
        </ul>
      )}
    </IntelligenceShell>
  );
}

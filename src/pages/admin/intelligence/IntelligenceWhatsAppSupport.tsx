import { useAuth } from "@/hooks/useAuth";
import { useManagementCommandCenter } from "@/hooks/useManagementCommandCenter";
import { useWhatsAppNeedsActionCount } from "@/hooks/useWhatsAppNeedsActionCount";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import IntelligenceShell from "@/components/appverse/IntelligenceShell";

export default function IntelligenceWhatsAppSupport() {
  const { role, user } = useAuth();
  const { loading, error, projection } = useManagementCommandCenter();
  const waPermissions = useWhatsAppPermissions();
  const canSeeWhatsAppInbox = !waPermissions.loading && waPermissions.has("wa.intake.read");
  const needsAction = useWhatsAppNeedsActionCount(canSeeWhatsAppInbox, user?.id ?? null);
  const allowedModules = getAllowedModulesForRole(role);
  const delayRisk = projection?.delayRisk;

  return (
    <IntelligenceShell
      activeKey="I06"
      title="WhatsApp & support"
      subtitle="Live inbox needs-action volume alongside the SLA-breach signal from the governed operating snapshot."
      allowedModules={allowedModules}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
          <p className="text-xs font-medium text-ops-olive-grey">Needs action (inbox)</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-ops-espresso">
            {waPermissions.loading
              ? "Loading..."
              : !canSeeWhatsAppInbox || needsAction === null
                ? "Unavailable"
                : needsAction.toLocaleString("en-IN")}
          </p>
          <p className="mt-1 text-[10px] text-ops-olive-grey">
            {waPermissions.loading
              ? "Checking permission..."
              : waPermissions.error
                ? "Permission check failed; count unavailable"
                : canSeeWhatsAppInbox
                  ? "WhatsApp Inbox (live)"
                  : "Gated by wa.intake.read"}
          </p>
        </div>
        <div className="rounded-xl border border-ops-border bg-ops-panel p-4">
          <p className="text-xs font-medium text-ops-olive-grey">SLA-breached support tickets</p>
          <p className="mt-2 text-xl font-semibold tabular-nums text-ops-espresso">
            {loading
              ? "Loading..."
              : error || !delayRisk || delayRisk.slaBreachedSemantics === "unavailable" || delayRisk.slaBreachedSupportCount === null
                ? "Unavailable"
                : delayRisk.slaBreachedSupportCount.toLocaleString("en-IN")}
          </p>
          {delayRisk?.slaBreachedBlocker ? (
            <p className="mt-1 text-[10px] text-ops-copperwood">{delayRisk.slaBreachedBlocker}</p>
          ) : null}
        </div>
      </div>
    </IntelligenceShell>
  );
}

import { Link } from "react-router-dom";
import { ArrowRight, ExternalLink, ShieldOff } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import {
  getVisibleLaunchDestinations,
  type LaunchDestination,
  type LaunchDestinationGroup,
} from "@/lib/appverse/launchDestinations";

// Exhaustive over the closed LaunchDestinationGroup union: a new group fails to compile here, and no
// dynamic property lookup (object-injection pattern) is needed.
function groupLabel(group: LaunchDestinationGroup): string {
  switch (group) {
    case "central":
      return "Central";
    case "operations_governance":
      return "Operations and governance";
    case "trace":
      return "Trace · approved scope only";
  }
}

const GROUP_ORDER: LaunchDestinationGroup[] = ["central", "operations_governance", "trace"];

/**
 * L01 (Appverse launch) + L04 (No permitted destination, its own empty
 * state below). Every destination is already permission-filtered by
 * getVisibleLaunchDestinations -- this page never shows one the actor's
 * role/module grants don't cover.
 */
export default function AppverseLaunch() {
  const { role } = useAuth();
  const { permissions: whatsAppPermissions } = useWhatsAppPermissions();
  const allowedModules = getAllowedModulesForRole(role);
  const visible = getVisibleLaunchDestinations({ allowedModules, role, whatsAppPermissions });

  const grouped = GROUP_ORDER.map((group) => ({
    group,
    destinations: visible.filter((destination) => destination.group === group),
  })).filter((section) => section.destinations.length > 0);

  return (
    <div className="space-y-8">
      <div>
        <p className="eyebrow">Operations workspace</p>
        <h1 className="mt-1 text-2xl font-semibold text-[hsl(var(--appverse-espresso))]">Appverse launch</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Only destinations permitted by your current role are shown below.
        </p>
      </div>

      {grouped.length === 0 ? (
        <section
          className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border p-10 text-center"
          data-testid="appverse-launch-empty"
        >
          <ShieldOff className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">No permitted destination</h2>
          <p className="max-w-md text-sm text-muted-foreground">
            Your role is not granted any App-Verse launch destination. Contact an administrator if you believe this
            is incorrect.
          </p>
        </section>
      ) : (
        grouped.map(({ group, destinations }) => (
          <section key={group} aria-labelledby={`launch-group-${group}`}>
            <h2 id={`launch-group-${group}`} className="eyebrow mb-3">
              {groupLabel(group)}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {destinations.map((destination) => (
                <DestinationCard key={destination.key} destination={destination} />
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}

function DestinationCard({ destination }: { destination: LaunchDestination }) {
  const to =
    destination.kind === "separate_session"
      ? `/admin/appverse-launch/handoff/${destination.key}`
      : destination.to;

  return (
    <Link
      to={to}
      data-testid={`launch-destination-${destination.key}`}
      className="group flex items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card p-4 transition-colors hover:border-[hsl(var(--appverse-gold)/0.36)] hover:bg-[hsl(var(--appverse-utility))]"
    >
      <div>
        <p className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">{destination.label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{destination.requirement}</p>
      </div>
      {destination.kind === "separate_session" ? (
        <ExternalLink className="h-4 w-4 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
      ) : (
        <ArrowRight className="h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      )}
    </Link>
  );
}

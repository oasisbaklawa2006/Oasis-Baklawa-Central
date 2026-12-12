import { Link, Navigate, useParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import { getAllowedModulesForRole } from "@/lib/appverse/roleAccess";
import { getLaunchDestination } from "@/lib/appverse/launchDestinations";

/**
 * L02 (Destination sign-in). Shown before leaving this session for a
 * destination that lives in its own separate session (currently: Trace --
 * its own deep links such as /gate, /cartons, /dpl, /dispatch, /trace
 * belong to the separate oasis-trace app, which this session has no
 * verified base URL for, so this hands off to the real in-repo
 * Trace-context entry point instead).
 */
export default function AppverseLaunchHandoff() {
  const { destinationKey } = useParams<{ destinationKey: string }>();
  const { role } = useAuth();
  const { permissions: whatsAppPermissions } = useWhatsAppPermissions();
  const allowedModules = getAllowedModulesForRole(role);

  const destination = destinationKey ? getLaunchDestination(destinationKey) : undefined;

  if (!destination || destination.kind !== "separate_session") {
    return <Navigate to="/admin/appverse-launch" replace />;
  }

  const permitted = destination.isVisible({ allowedModules, role, whatsAppPermissions });
  if (!permitted) {
    return <Navigate to="/admin/appverse-launch" replace />;
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">Operations workspace</p>
        <h1 className="mt-1 text-2xl font-semibold text-[hsl(var(--appverse-espresso))]">Destination sign-in</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {destination.label} opens in its own session and may ask you to sign in again.
        </p>
      </div>

      <section className="rounded-2xl border border-border/80 bg-card p-5">
        <h2 className="eyebrow mb-2">Separate session</h2>
        <p className="text-sm text-muted-foreground">
          This destination is not part of your Central session. Continuing passes a validated return path only --
          no record state, owner, or SLA data is carried across.
        </p>
      </section>

      <div className="flex gap-3">
        <Link
          to={destination.to}
          data-testid="handoff-continue"
          className="inline-flex min-h-10 items-center justify-center rounded-xl bg-[hsl(var(--appverse-gold))] px-5 text-sm font-semibold text-[hsl(var(--appverse-espresso))]"
        >
          Continue to {destination.label}
        </Link>
        <Link
          to="/admin/appverse-launch"
          className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border px-5 text-sm font-semibold text-muted-foreground hover:bg-muted"
        >
          Back to Appverse launch
        </Link>
      </div>
    </div>
  );
}

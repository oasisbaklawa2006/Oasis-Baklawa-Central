import { Link } from "react-router-dom";
import AppverseRoleHome from "@/components/appverse/AppverseRoleHome";
import AppverseWave1Launchpad from "@/components/appverse/AppverseWave1Launchpad";
import AttentionStrip from "@/components/appverse/AttentionStrip";
import CoreTriageQueue from "@/components/appverse/CoreTriageQueue";
import StaffAlertRecipientsCard from "@/components/appverse/StaffAlertRecipientsCard";
import TriageTeamOwnersCard from "@/components/appverse/TriageTeamOwnersCard";
import OtherAppLinks from "@/components/appverse/OtherAppLinks";
import { useAuth } from "@/hooks/useAuth";
import { useAttentionItems } from "@/hooks/useAttentionItems";
import { useMyTriageItems } from "@/hooks/useMyTriageItems";
import { useTriageItemNames } from "@/hooks/useTriageItemNames";
import { useTriageSnoozes } from "@/hooks/useTriageSnoozes";
import { getAllowedModulesForRole, hasModuleAccess } from "@/lib/appverse/roleAccess";
import { getInternalApps } from "@/lib/appverse/appRegistry";
import { getTvSurfacesForRole } from "@/lib/appverse/tvSurfaces";
import { getVisibleRoleHomeCards } from "@/lib/appverse/roleHome";
import WhatNeedsMeNowPanel from "@/components/appverse/WhatNeedsMeNowPanel";
import { useWhatNeedsMeNow } from "@/hooks/useWhatNeedsMeNow";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";

export default function AppverseAdminHome() {
  const { role, user } = useAuth();
  const allowedModules = getAllowedModulesForRole(role);
  const tvSurfaces = getTvSurfacesForRole(role);
  const internalApps = getInternalApps();
  const normalizedRole = role?.trim().toUpperCase() ?? null;
  const isExecutive = normalizedRole === "SUPER_ADMIN" || normalizedRole === "ADMIN";
  const canOpenManagementCmd = hasModuleAccess(allowedModules, "management_reporting");
  const waPermissions = useWhatsAppPermissions();
  const canSeeWhatsAppInbox =
    hasModuleAccess(allowedModules, "support") &&
    !waPermissions.loading &&
    waPermissions.has("wa.intake.read");
  const whatNeedsMeNow = useWhatNeedsMeNow(role, user?.id ?? null, canSeeWhatsAppInbox);
  const attention = useAttentionItems();
  const triage = useTriageSnoozes();
  const coreTriage = useMyTriageItems(user?.id ?? null);
  const triageNames = useTriageItemNames(coreTriage.items);
  const mainActions = [...getVisibleRoleHomeCards(role, allowedModules)]
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 3);
  // A confirmed empty queue is not a task. Loading and failed reads still show.
  const hasNoTriageWork = coreTriage.status === "ready" && !coreTriage.stale && coreTriage.items.length === 0;

  return (
    <div className="space-y-8">
      <h1 className="sr-only">Home</h1>
      {whatNeedsMeNow.enabled ? (
        <WhatNeedsMeNowPanel
          status={whatNeedsMeNow.status}
          result={whatNeedsMeNow.result}
          loadError={whatNeedsMeNow.loadError}
          onRetry={() => void whatNeedsMeNow.reload()}
        />
      ) : null}
      <AttentionStrip
        items={attention.items}
        isLoading={attention.loading}
        unavailableReason={attention.error}
        onRetry={attention.refresh}
        triage={triage}
      />
      {!hasNoTriageWork && (
        <CoreTriageQueue triage={coreTriage} snoozedUntilByItemId={triage.snoozedUntilByItemId} names={triageNames} />
      )}

      {mainActions.length > 0 && (
        <nav aria-label="Main screens" className="grid gap-2 sm:grid-cols-3">
          {mainActions.map((action) => (
            <Link
              key={action.key}
              to={action.route}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[hsl(var(--appverse-gold)/0.38)] bg-[hsl(var(--appverse-premium))] px-4 text-sm font-semibold text-[hsl(var(--appverse-espresso))] hover:bg-muted"
            >
              {action.label}
            </Link>
          ))}
        </nav>
      )}

      <OtherAppLinks />

      <details className="rounded-2xl border border-border/80 bg-background">
        <summary className="min-h-12 cursor-pointer px-4 py-3 text-sm font-semibold">
          {isExecutive ? "More screens and settings" : "More screens"}
        </summary>
        <div className="space-y-8 border-t border-border/70 p-4">
          {isExecutive && <TriageTeamOwnersCard onRefreshed={() => void coreTriage.reload()} />}
          {isExecutive && <StaffAlertRecipientsCard />}
          <Link
            to="/admin/appverse-launch"
            className="inline-flex text-xs font-semibold text-[hsl(var(--appverse-olive))] hover:underline"
          >
            Open Appverse launch
          </Link>

          <AppverseRoleHome role={role} allowedModules={allowedModules} />

          <AppverseWave1Launchpad allowedModules={allowedModules} />

          {canOpenManagementCmd && (
            <section className="rounded-2xl border border-border/80 bg-[hsl(var(--appverse-utility))] p-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">Management intelligence</h2>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Governed operational, finance, Tally export, and compliance oversight in one command center.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to="/admin/management-command-center"
                    className="inline-flex min-h-10 items-center justify-center rounded-xl border border-[hsl(var(--appverse-gold)/0.35)] bg-background px-4 text-xs font-semibold text-[hsl(var(--appverse-espresso))] hover:bg-[hsl(var(--appverse-premium))]"
                  >
                    Open management CMD
                  </Link>
                  {isExecutive ? (
                    <Link
                      to="/admin/heartbeat"
                      className="inline-flex min-h-10 items-center justify-center rounded-xl border border-border bg-background px-4 text-xs font-semibold text-muted-foreground hover:bg-muted"
                    >
                      Executive dashboard
                    </Link>
                  ) : null}
                </div>
              </div>
            </section>
          )}

          <section>
            <div className="mb-3">
              <h2 className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">Oasis App-Verse</h2>
              <p className="mt-1 text-xs text-muted-foreground">Application boundaries are explicit; backend authority is not duplicated here.</p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              {internalApps.map((app) => (
                <div key={app.key} className="rounded-2xl border border-border/75 bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">{app.label}</h3>
                      <p className="mt-1 text-xs leading-5 text-muted-foreground">{app.description}</p>
                    </div>
                    <span className="rounded-full border border-border bg-background/70 px-2 py-1 text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                      {app.status === "active" ? "Active" : "Integration"}
                    </span>
                  </div>
                  {app.defaultPath && (
                    <Link to={app.defaultPath} className="mt-4 inline-flex text-xs font-semibold text-[hsl(var(--appverse-olive))]">
                      Open {app.label}
                    </Link>
                  )}
                </div>
              ))}
            </div>
          </section>

          {tvSurfaces.length > 0 && (
            <section>
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-[hsl(var(--appverse-espresso))]">Display surfaces</h2>
                <p className="mt-1 text-xs text-muted-foreground">Only TV views relevant to this role are exposed.</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {tvSurfaces.map((surface) => (
                  <Link
                    key={surface.key}
                    to={surface.route}
                    className="rounded-2xl border border-border/75 bg-card p-4 transition-colors hover:bg-[hsl(var(--appverse-utility))]"
                  >
                    <span className="block text-sm font-semibold text-[hsl(var(--appverse-espresso))]">{surface.label}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">{surface.purpose}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      </details>
    </div>
  );
}

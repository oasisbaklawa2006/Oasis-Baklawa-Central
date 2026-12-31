import { isAuthorizedForAdminPath } from "./routeAccess";
import { APPVERSE_WORKSPACES, canAccessWorkspace, type AppVerseWorkspace } from "./workspaces";
import type { AppVerseGrantedModule } from "./roleAccess";

/** Real screens to open, in order, when a role cannot open a workspace's usual first screen. */
const FALLBACKS: Partial<Record<AppVerseWorkspace["key"], string[]>> = {
  "customers-sales": ["/admin/operator-inbox", "/admin/support"],
  "orders-finance": ["/admin/accounts-release", "/admin/finance"],
  operations: ["/admin/assembly-tasks", "/admin/ready-goods", "/admin/dispatch-mgmt"],
  "trace-dispatch": ["/security-gate"],
  governance: ["/admin/users", "/admin/audit"],
};

/**
 * The workspaces to show a role, each pointing at a screen that role may open.
 * A workspace with no such screen is left out: showing it only produced a
 * "Security Violation" message and an audit entry when tapped.
 */
export function getVisibleWorkspaces(
  allowedModules: readonly AppVerseGrantedModule[],
  role: string | null | undefined,
): AppVerseWorkspace[] {
  const permitted = APPVERSE_WORKSPACES.filter((workspace) => canAccessWorkspace(workspace, allowedModules));
  if (role === undefined) return permitted;
  return permitted.flatMap((workspace) => {
    const landingPath = [workspace.landingPath, ...(FALLBACKS[workspace.key] ?? [])].find((path) =>
      isAuthorizedForAdminPath(path, role),
    );
    return landingPath ? [{ ...workspace, landingPath }] : [];
  });
}

import { NavLink, useLocation } from "react-router-dom";
import {
  APPVERSE_WORKSPACES,
  canAccessWorkspace,
  getWorkspaceForPath,
} from "@/lib/appverse/workspaces";
import type { AppVerseGrantedModule } from "@/lib/appverse/roleAccess";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useAppverseShellContainer } from "./AppverseShellContainer";

interface AppverseMobileWorkspaceMenuProps {
  allowedModules: readonly AppVerseGrantedModule[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * H08 (Mobile workspace menu). The bottom tab bar (AppverseMobileNav) shows
 * at most 5 of the up to 7 permitted workspaces; this full-list menu is how
 * a mobile operator reaches whatever didn't fit in the tab bar, without
 * showing any workspace their role isn't granted.
 */
export default function AppverseMobileWorkspaceMenu({
  allowedModules,
  open,
  onOpenChange,
}: AppverseMobileWorkspaceMenuProps) {
  const location = useLocation();
  const activeWorkspace = getWorkspaceForPath(location.pathname);
  const visible = APPVERSE_WORKSPACES.filter((workspace) => canAccessWorkspace(workspace, allowedModules));
  const shellContainer = useAppverseShellContainer();

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="max-h-[85vh] overflow-y-auto"
        data-testid="mobile-workspace-menu"
        container={shellContainer}
      >
        <SheetHeader>
          <SheetTitle>Workspaces</SheetTitle>
          <SheetDescription>Permitted workspaces for your role.</SheetDescription>
        </SheetHeader>
        <nav aria-label="All permitted workspaces" className="mt-4 space-y-1">
          {visible.map((workspace) => {
            const Icon = workspace.icon;
            const isActive = workspace.key === activeWorkspace.key;
            return (
              <NavLink
                key={workspace.key}
                to={workspace.landingPath}
                aria-current={isActive ? "page" : undefined}
                onClick={() => {
                  onOpenChange(false);
                }}
                className={[
                  "flex min-h-[41px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-[hsl(var(--appverse-premium))] text-[hsl(var(--appverse-olive))]"
                    : "text-foreground hover:bg-[hsl(var(--appverse-utility))]",
                ].join(" ")}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
                <span>{workspace.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </SheetContent>
    </Sheet>
  );
}

import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import {
  getWorkspaceForPath,
  type AppVerseWorkspace,
} from "@/lib/appverse/workspaces";
import { getVisibleWorkspaces } from "@/lib/appverse/workspaceLanding";
import type { AppVerseGrantedModule } from "@/lib/appverse/roleAccess";
import AppverseMobileWorkspaceMenu from "./AppverseMobileWorkspaceMenu";

type AppverseMobileNavProps = { allowedModules: readonly AppVerseGrantedModule[]; role?: string | null };

function scoreWorkspace(workspace: AppVerseWorkspace) {
  const preferredOrder = ["home", "customers-sales", "orders-finance", "operations", "products-catalogue", "trace-dispatch", "governance"];
  return preferredOrder.indexOf(workspace.key);
}

export default function AppverseMobileNav({ allowedModules, role }: AppverseMobileNavProps) {
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeWorkspace = getWorkspaceForPath(location.pathname);
  const visible = getVisibleWorkspaces(allowedModules, role).sort((a, b) => scoreWorkspace(a) - scoreWorkspace(b));
  const primary = visible.slice(0, 4);
  const governance = visible.find((workspace) => workspace.key === "governance");
  const items = governance && !primary.some((workspace) => workspace.key === governance.key) ? [...primary, governance] : visible.slice(0, 5);
  const hasHiddenWorkspaces = visible.length > items.length;
  const tabs = hasHiddenWorkspaces ? items.slice(0, 4) : items;
  return (
    <>
      {/* An open conversation is the whole screen. iOS Safari paints this bar over it whatever the z-index, so hide it. */}
      <nav aria-label="Mobile App-Verse workspaces" className="[body:has([data-conversation-open])_&]:hidden fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur lg:hidden">
        <div className="mx-auto grid max-w-lg grid-cols-5 gap-1">
          {tabs.map((workspace) => { const Icon = workspace.icon; const isActive = workspace.key === activeWorkspace.key; return (
            <NavLink key={workspace.key} to={workspace.landingPath} aria-current={isActive ? "page" : undefined} className={["flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-medium transition-colors", isActive ? "bg-[hsl(var(--appverse-premium))] text-[hsl(var(--appverse-olive))]" : "text-muted-foreground hover:bg-[hsl(var(--appverse-utility))] hover:text-foreground"].join(" ")}>
              <Icon className="h-4 w-4" aria-hidden="true" /><span className="max-w-full truncate">{workspace.shortLabel}</span>
            </NavLink>
          ); })}
          {hasHiddenWorkspaces && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(true);
              }}
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              className="flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-medium text-muted-foreground transition-colors hover:bg-[hsl(var(--appverse-utility))] hover:text-foreground"
            >
              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              <span className="max-w-full truncate">More</span>
            </button>
          )}
        </div>
      </nav>
      {hasHiddenWorkspaces && (
        <AppverseMobileWorkspaceMenu role={role} allowedModules={allowedModules} open={menuOpen} onOpenChange={setMenuOpen} />
      )}
    </>
  );
}

import { Gauge, Menu } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { findActiveSection, getTabSections, type AdminNavSection } from "./adminNavModel";

type AppverseMobileNavProps = {
  sections: readonly AdminNavSection[];
  role: string | null;
  onOpenMenu: () => void;
};

const tabClass = (isActive: boolean): string =>
  `flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl px-1 text-[10px] font-medium transition-colors ${
    isActive
      ? "bg-[hsl(var(--appverse-premium))] text-[hsl(var(--appverse-olive))]"
      : "text-muted-foreground hover:bg-[hsl(var(--appverse-utility))] hover:text-foreground"
  }`;

/** Phone tabs: Home, the role's main groups, and the full menu. */
export default function AppverseMobileNav({ sections, role, onOpenMenu }: AppverseMobileNavProps) {
  const { pathname, search } = useLocation();
  const activeKey = findActiveSection(sections, pathname, search);

  return (
    // An open conversation is the whole screen. iOS Safari paints this bar over it whatever the z-index, so hide it.
    <nav aria-label="Mobile App-Verse workspaces" className="[body:has([data-conversation-open])_&]:hidden fixed inset-x-0 bottom-0 z-30 border-t border-border/80 bg-background/95 px-2 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2 backdrop-blur lg:hidden">
      <div className="mx-auto flex max-w-lg gap-1 [&>*]:flex-1">
        {/* Only for roles that may open Home: a tab the route guard refuses is worse than none. */}
        {sections.some((section) => section.key === "home") && (
          <NavLink to="/admin" end className={({ isActive }) => tabClass(isActive)}>
            <Gauge className="h-4 w-4" aria-hidden="true" />
            <span>Home</span>
          </NavLink>
        )}
        {getTabSections(sections, role).map((section) => (
          <NavLink key={section.key} to={section.items[0].to} className={() => tabClass(section.key === activeKey)}>
            <section.icon className="h-4 w-4" aria-hidden="true" />
            <span className="max-w-full truncate">{section.shortTitle}</span>
          </NavLink>
        ))}
        <button type="button" onClick={onOpenMenu} className={tabClass(false)}>
          <Menu className="h-4 w-4" aria-hidden="true" />
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
}

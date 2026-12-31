import { useEffect, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { NavLink, useLocation } from "react-router-dom";
import { showsPendingApplicationBadge } from "@/components/adminNavBadges";
import { findActiveSection, type AdminNavItem, type AdminNavKey, type AdminNavSection } from "./adminNavModel";

type Props = {
  sections: readonly AdminNavSection[];
  pendingApplications: number;
  onNavigate: () => void;
  onSearch: () => void;
};

const linkClass = (isActive: boolean): string =>
  `flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive ? "bg-primary/10 font-semibold text-primary" : "text-foreground/75 hover:bg-muted hover:text-foreground"
  }`;

/** The whole menu: Home, then one folding group per job. The group in use starts open. */
export default function AdminSidebarNav({ sections, pendingApplications, onNavigate, onSearch }: Props) {
  const { pathname, search } = useLocation();
  const activeKey = findActiveSection(sections, pathname, search);
  const [open, setOpen] = useState<ReadonlySet<AdminNavKey>>(new Set());

  useEffect(() => {
    if (activeKey !== null) setOpen((current) => new Set(current).add(activeKey));
  }, [activeKey]);

  const toggle = (key: AdminNavKey): void => {
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const renderItem = (item: AdminNavItem) => {
    const current = `${pathname}${search}`;
    const isQueryView = item.to.includes("?");
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        className={({ isActive }) =>
          linkClass(isQueryView ? current === item.to : isActive && !(item.to === "/admin/order-management" && search !== ""))
        }
      >
        <item.icon size={16} aria-hidden="true" />
        <span className="flex-1">{item.label}</span>
        {showsPendingApplicationBadge(item.to, pendingApplications) && (
          <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">
            {pendingApplications}
          </span>
        )}
      </NavLink>
    );
  };

  return (
    <nav aria-label="Central menu" className="space-y-1">
      <button
        type="button"
        onClick={onSearch}
        className="mb-2 flex min-h-10 w-full items-center gap-3 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:bg-muted"
      >
        <Search size={16} aria-hidden="true" />
        Find a screen
      </button>
      {sections.map((section) => {
        if (section.key === "home") return section.items.map(renderItem);
        const isOpen = open.has(section.key);
        return (
          <div key={section.key}>
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                toggle(section.key);
              }}
              className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm font-semibold text-foreground hover:bg-muted"
            >
              <section.icon size={17} aria-hidden="true" />
              <span className="flex-1 text-left">{section.title}</span>
              <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && <div className="ml-4 space-y-0.5 border-l border-border pl-2">{section.items.map(renderItem)}</div>}
          </div>
        );
      })}
    </nav>
  );
}

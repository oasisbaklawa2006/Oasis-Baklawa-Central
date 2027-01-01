import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import type { AppVerseGrantedModule } from "@/lib/appverse/roleAccess";
import {
  INTELLIGENCE_COMPETENCIES,
  getVisibleIntelligenceTools,
  type IntelligenceCompetencyKey,
} from "@/lib/appverse/intelligenceNav";

type Props = {
  activeKey: IntelligenceCompetencyKey | "I01";
  eyebrow?: string;
  title: string;
  subtitle: string;
  allowedModules: readonly AppVerseGrantedModule[];
  children: ReactNode;
};

export default function IntelligenceShell({
  activeKey,
  eyebrow = "MANAGEMENT INTELLIGENCE",
  title,
  subtitle,
  allowedModules,
  children,
}: Props) {
  const tools = getVisibleIntelligenceTools(allowedModules);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[hsl(var(--primary-text))]">
          {eyebrow}
        </p>
        <h1 className="text-2xl font-semibold text-ops-espresso">{title}</h1>
        <p className="max-w-2xl text-sm leading-5 text-ops-olive-grey">{subtitle}</p>
      </header>

      <nav
        aria-label="Intelligence competencies"
        className="flex flex-wrap gap-2 border-b border-ops-border pb-3"
      >
        <NavLink
          to="/admin/intelligence"
          end
          className={({ isActive }) =>
            [
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              isActive || activeKey === "I01"
                ? "border-ops-gold-highlight bg-ops-olive-leaf text-ops-inverse"
                : "border-ops-border bg-ops-panel text-ops-secondary-ink hover:bg-ops-hover",
            ].join(" ")
          }
        >
          Overview
        </NavLink>
        {INTELLIGENCE_COMPETENCIES.map((competency) => (
          <NavLink
            key={competency.key}
            to={competency.route}
            className={({ isActive }) =>
              [
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                isActive
                  ? "border-ops-gold-highlight bg-ops-olive-leaf text-ops-inverse"
                  : "border-ops-border bg-ops-panel text-ops-secondary-ink hover:bg-ops-hover",
              ].join(" ")
            }
          >
            {competency.label}
          </NavLink>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-[1fr_220px]">
        <section aria-label="Evidence" className="min-w-0">
          {children}
        </section>

        <aside aria-label="Tools" className="flex flex-col gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-ops-olive-grey">
            TOOLS
          </p>
          {tools.length > 0 ? (
            tools.map((tool) => (
              <NavLink
                key={tool.key}
                to={tool.route}
                className="rounded-lg border border-ops-border bg-ops-panel px-3 py-2 text-xs font-medium text-ops-secondary-ink transition-colors hover:border-ops-gold-highlight hover:bg-ops-hover"
              >
                {tool.label}
              </NavLink>
            ))
          ) : (
            <p className="rounded-lg border border-ops-border bg-ops-panel px-3 py-2 text-xs text-ops-olive-grey">
              Unavailable -- no tools are permitted for your role.
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

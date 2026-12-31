import { useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { getAllowedModulesForRole, hasModuleAccess } from "@/lib/appverse/roleAccess";

export const AI_STUDIO_URL = "https://oasis-ai-studio.vercel.app";
export const TRACE_URL = "https://oasis-trace.vercel.app";

const TRACE_MODULES = ["inventory", "packing", "dispatch"] as const;

/** AI Studio admits only approved members; ask Core the same question Studio itself asks. */
function useStudioAccess(userId: string | null): boolean {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setAllowed(false);
    const check = async (): Promise<void> => {
      try {
        const { data, error } = await supabase.rpc("has_ai_studio_permission_v1", { p_key: "ai_studio.app.access" });
        if (!cancelled) setAllowed(!error && data === true);
      } catch {
        // The link stays hidden when the answer cannot be read.
      }
    };
    if (userId !== null) check().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return allowed;
}

/**
 * Links to the two other staff apps. Each is a separate site with its own
 * sign-in (same email and password), so they open in a new tab and leave the
 * Central session where it is.
 */
export default function OtherAppLinks() {
  const { role, user } = useAuth();
  const canOpenStudio = useStudioAccess(user?.id ?? null);
  const modules = getAllowedModulesForRole(role);
  const canOpenTrace = TRACE_MODULES.some((key) => hasModuleAccess(modules, key));

  const apps = [
    ...(canOpenStudio ? [{ label: "AI Studio", href: AI_STUDIO_URL }] : []),
    ...(canOpenTrace ? [{ label: "Trace", href: TRACE_URL }] : []),
  ];
  if (apps.length === 0) return null;

  return (
    <nav aria-label="Other Oasis apps" className="flex flex-wrap gap-2">
      {apps.map((app) => (
        <a
          key={app.label}
          href={app.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground hover:bg-muted"
        >
          Open {app.label}
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
      ))}
    </nav>
  );
}

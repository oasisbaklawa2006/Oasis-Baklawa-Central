import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchNeedsActionCount } from "@/components/whatsapp/workQueue/workQueueData";

const POLL_MS = 90_000;

/**
 * Live count for the primary-navigation WhatsApp Inbox badge. Read-only, RLS-scoped, and quiet on failure:
 * null means "unknown", and the badge is hidden rather than showing a wrong number.
 */
export function useWhatsAppNeedsActionCount(enabled: boolean, meUserId: string | null): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) {
      setCount(null);
      return;
    }
    let cancelled = false;
    let latest = 0;
    const load = async () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const request = ++latest;
      const next = await fetchNeedsActionCount(supabase, meUserId);
      // Only the newest request may write, so a slow older load cannot overwrite a fresher count.
      if (!cancelled && request === latest) setCount(next);
    };
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    const onVisible = () => void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, meUserId]);

  return count;
}

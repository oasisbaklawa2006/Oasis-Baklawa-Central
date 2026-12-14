import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AlertTriangle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

type CriticalAlert = {
  id: string;
  message_body: string | null;
  event_type: string | null;
};

const POLL_MS = 15_000;
const REQUEST_TIMEOUT_MS = 12_000;

const PanicAlertBanner = () => {
  const [alerts, setAlerts] = useState<CriticalAlert[]>([]);
  const [feedUnavailable, setFeedUnavailable] = useState(false);

  useEffect(() => {
    let disposed = false;
    let active: AbortController | null = null;
    const fetchCritical = async () => {
      if (disposed || active || document.hidden) return;
      const controller = new AbortController();
      active = controller;
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const aborted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new Error("Critical alert read aborted")), { once: true });
      });
      try {
        // Race the whole SDK operation, including token acquisition, not just fetch.
        const { data, error } = await Promise.race([
          supabase
            .from("notification_outbox")
            .select("id, message_body, event_type, created_at")
            .eq("priority", "critical")
            .in("status", ["pending", "failed"])
            .order("created_at", { ascending: false })
            .limit(5)
            .abortSignal(controller.signal),
          aborted,
        ]);
        if (disposed) return;
        if (error || !Array.isArray(data)) {
          setFeedUnavailable(true);
          return;
        }
        // A late result from a timed-out race cannot reach these state updates.
        setAlerts(data);
        setFeedUnavailable(false);
      } catch {
        if (!disposed) setFeedUnavailable(true);
      } finally {
        clearTimeout(timer);
        active = null;
      }
    };

    const onVisibility = () => {
      if (!document.hidden) void fetchCritical();
    };
    void fetchCritical();
    const interval = setInterval(() => void fetchCritical(), POLL_MS);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      disposed = true;
      clearInterval(interval);
      active?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  if (alerts.length === 0 && !feedUnavailable) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ height: 0, opacity: 0 }}
        animate={{ height: "auto", opacity: 1 }}
        exit={{ height: 0, opacity: 0 }}
        className="bg-destructive/15 border-b-2 border-destructive/40 overflow-hidden"
      >
        {feedUnavailable && (
          <p role="alert" className="px-5 py-2.5 text-xs font-semibold text-destructive">
            Critical alert feed unavailable. {alerts.length > 0 ? "Showing last known alerts." : "Current alert status is unknown."}
          </p>
        )}
        {alerts.map((a) => (
          <div key={a.id} className="flex items-center gap-3 px-5 py-2.5">
            <AlertTriangle size={16} className="text-destructive flex-shrink-0 animate-pulse" />
            <p className="text-xs font-semibold text-destructive flex-1">
              🚨 CRITICAL: {a.event_type || "Panic Alert"} — {a.message_body?.slice(0, 120)}
            </p>
            <span className="text-[10px] text-destructive/70 font-mono flex-shrink-0">{feedUnavailable ? "LAST KNOWN" : "UNSENT"}</span>
          </div>
        ))}
      </motion.div>
    </AnimatePresence>
  );
};

export default PanicAlertBanner;

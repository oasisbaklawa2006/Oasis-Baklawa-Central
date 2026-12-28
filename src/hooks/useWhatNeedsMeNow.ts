import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import {
  fetchWhatNeedsMeNow,
  usesWhatNeedsMeNowHome,
  type WhatNeedsMeNowResult,
} from "@/lib/appverse/whatNeedsMeNow";

const REFRESH_MS = 60_000;

export type WhatNeedsMeNowStatus = "idle" | "loading" | "ready" | "error";

export function useWhatNeedsMeNow(
  role: string | null | undefined,
  userId: string | null,
  whatsappEnabled: boolean,
) {
  const enabled = usesWhatNeedsMeNowHome(role);
  const [status, setStatus] = useState<WhatNeedsMeNowStatus>(enabled ? "loading" : "idle");
  const [result, setResult] = useState<WhatNeedsMeNowResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const alive = useRef(true);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    if (!enabled) return;
    const id = ++seq.current;
    setStatus((s) => (s === "ready" ? "ready" : "loading"));
    setLoadError(null);
    try {
      const next = await fetchWhatNeedsMeNow({
        client: supabase,
        meUserId: userId,
        role: role ?? null,
        whatsappEnabled,
      });
      if (!alive.current || id !== seq.current) return;
      setResult(next);
      setStatus("ready");
    } catch {
      if (!alive.current || id !== seq.current) return;
      setLoadError("The home work list could not be loaded.");
      setStatus("error");
    }
  }, [enabled, role, userId, whatsappEnabled]);

  useEffect(() => {
    alive.current = true;
    seq.current += 1;
    setResult(null);
    setLoadError(null);
    if (!enabled) {
      setStatus("idle");
      return () => {
        alive.current = false;
      };
    }
    setStatus("loading");
    void reload();
    const timer = window.setInterval(() => void reload(), REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void reload();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled, reload]);

  return { enabled, status, result, loadError, reload };
}
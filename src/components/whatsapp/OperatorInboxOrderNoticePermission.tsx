import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  fetchOrderNoticePermission,
  ORDER_NOTICE_METHODS,
  recordOrderNoticePermission,
  type OrderNoticeMethod,
  type OrderNoticePermission,
} from "@/lib/wa-governance/orderNoticePermission";

function permissionText(permission: OrderNoticePermission): string {
  const date = permission.recordedAt ? ` (recorded ${new Date(permission.recordedAt).toLocaleDateString()})` : "";
  if (permission.status === "OPTED_OUT") return `This customer does not want order updates${date}.`;
  if (permission.status !== "OPTED_IN") return "No permission is recorded, so this customer gets no order updates.";
  return permission.authorizedUntil
    ? `This customer agreed to order updates${date}.`
    : `This customer agreed to order updates${date}, but their sales order authority has ended. Renew it in step 1.`;
}

/** Records whether a customer agreed to automatic order updates, and how. It sends nothing. */
export function OperatorInboxOrderNoticePermission({
  caseId,
  refreshKey,
  canOptIn,
  canOptOut,
}: {
  caseId: string;
  refreshKey: unknown;
  canOptIn: boolean;
  canOptOut: boolean;
}) {
  const [loaded, setLoaded] = useState<OrderNoticePermission | null>(null);
  const [method, setMethod] = useState<OrderNoticeMethod | "">("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savesByCase = useRef(new Map<string, number>());

  useEffect(() => {
    let cancelled = false;
    // A read that started before a save can answer after it, with the old value.
    const savesAtStart = savesByCase.current.get(caseId) ?? 0;
    const isStale = () => cancelled || (savesByCase.current.get(caseId) ?? 0) !== savesAtStart;
    fetchOrderNoticePermission(supabase, caseId).then(
      (next) => {
        if (!isStale()) setLoaded(next);
      },
      (caught) => {
        console.warn("[OperatorInbox] order notice permission:", caught);
        if (!isStale()) setLoaded(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [caseId, refreshKey]);

  // Never show one customer's permission on another customer's case.
  const permission = loaded?.caseId === caseId ? loaded : null;
  if (!permission) return null;

  const save = async (status: "OPTED_IN" | "OPTED_OUT") => {
    if (!method) return;
    setSaving(true);
    setError(null);
    try {
      const saved = await recordOrderNoticePermission(supabase, { caseId, status, method, note });
      savesByCase.current.set(caseId, (savesByCase.current.get(caseId) ?? 0) + 1);
      // Another case may have been opened and loaded meanwhile: leave its permission on screen.
      setLoaded((current) => (current && current.caseId !== caseId ? current : saved));
      setMethod("");
      setNote("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The change was not saved.");
    } finally {
      setSaving(false);
    }
  };
  const incomplete = saving || !method || note.trim().length < 5;

  return (
    <details className="rounded border border-slate-200 bg-white" data-operator-inbox-order-notice-permission>
      <summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-slate-800">WhatsApp order updates</summary>
      <div className="border-t border-slate-100 p-3 text-xs">
        <p role="status">{permissionText(permission)}</p>
        {canOptIn || canOptOut ? (
          <>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label>
                How did they tell us?
                <select
                  className="mt-1 h-9 w-full rounded-md border border-input bg-background px-2"
                  value={method}
                  onChange={(event) => { setMethod(event.target.value as OrderNoticeMethod | ""); }}
                >
                  <option value="">Choose</option>
                  {ORDER_NOTICE_METHODS.map((item) => (
                    <option key={item.value} value={item.value}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Who agreed, and what they said
                <Input className="mt-1" maxLength={500} value={note} onChange={(event) => { setNote(event.target.value); }} />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {canOptIn && permission.status !== "OPTED_IN" ? (
                <Button type="button" size="sm" disabled={incomplete} onClick={() => void save("OPTED_IN")}>
                  Customer agreed
                </Button>
              ) : null}
              {canOptOut && permission.status !== "OPTED_OUT" ? (
                <Button type="button" size="sm" variant="outline" disabled={incomplete} onClick={() => void save("OPTED_OUT")}>
                  Customer said no
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
        {error ? <p className="mt-2 text-red-700" role="alert">{error}</p> : null}
      </div>
    </details>
  );
}

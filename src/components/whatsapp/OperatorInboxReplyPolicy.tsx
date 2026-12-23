import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import {
  activeReplyBlock,
  fetchWhatsAppReplyPolicy,
  recordWhatsAppContactConsent,
  replyBlockText,
  type WhatsAppReplyPolicy,
} from "@/lib/wa-governance/replyPolicy";

/** Current reply policy for one contact; `null` while unknown, which never blocks the composer. */
export function useWhatsAppReplyPolicy(contactId: string | null, refreshKey: number) {
  const [policy, setPolicy] = useState<WhatsAppReplyPolicy | null>(null);

  useEffect(() => {
    if (!contactId) return;
    let cancelled = false;
    fetchWhatsAppReplyPolicy(supabase, contactId).then(
      (next) => {
        if (!cancelled) setPolicy(next);
      },
      (error) => {
        console.warn("[OperatorInbox] reply policy:", error);
        if (!cancelled) setPolicy(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [contactId, refreshKey]);

  // Never show one customer's policy on another customer's conversation.
  const current = policy && policy.contactId === contactId ? policy : null;
  return { policy: current, block: activeReplyBlock(current), setPolicy };
}

export function OperatorInboxReplyPolicyNotice({
  policy,
  block,
  canOptOut,
  canOptIn,
  onChanged,
}: {
  policy: WhatsAppReplyPolicy | null;
  block: string | null;
  canOptOut: boolean;
  canOptIn: boolean;
  onChanged: (policy: WhatsAppReplyPolicy) => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const contactId = policy?.contactId ?? null;
  const status = policy?.optedOut ? "OPTED_IN" : "OPTED_OUT";
  const save = useCallback(async () => {
    if (!contactId) return;
    setSaving(true);
    setError(null);
    try {
      onChanged(await recordWhatsAppContactConsent(supabase, { contactId, status, reason }));
      setOpen(false);
      setReason("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The change was not saved.");
    } finally {
      setSaving(false);
    }
  }, [contactId, onChanged, reason, status]);

  if (!policy) return null;
  const canChange = policy.optedOut ? canOptIn : canOptOut;
  const actionLabel = policy.optedOut ? "Customer agreed to messages again" : "Record opt-out";

  return (
    <div
      className={`mb-2 rounded-md border px-3 py-2 text-xs ${
        block ? "border-amber-300 bg-amber-50 text-amber-950" : "border-gray-200 bg-white text-gray-700"
      }`}
      data-operator-inbox-reply-policy={block ?? "open"}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status">
          {block
            ? replyBlockText(block)
            : policy.windowExpiresAt
              ? `You can reply until ${new Date(policy.windowExpiresAt).toLocaleString()}.`
              : "You can reply."}
        </p>
        {canChange && !open ? (
          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => { setOpen(true); }}>
            {actionLabel}
          </Button>
        ) : null}
      </div>
      {canChange && open ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={reason}
            maxLength={500}
            onChange={(e) => { setReason(e.target.value); }}
            placeholder={policy.optedOut ? "How did they agree?" : "What did they ask for?"}
            aria-label={`Reason: ${actionLabel}`}
            className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-2 py-1"
          />
          <Button
            type="button"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={saving || reason.trim().length < 5}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : actionLabel}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => { setOpen(false); }}>
            Cancel
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className="mt-1 text-red-700" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

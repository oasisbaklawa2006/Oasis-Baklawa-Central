import { useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";
import { useAuth } from "@/hooks/useAuth";
import {
  CheckCircle2, XCircle, MessageSquare, Loader2, Building2,
  AlertTriangle, Image as ImageIcon, ChevronDown, ChevronUp,
} from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { buildWarRoomClarificationReplyIdempotencyKey } from "@/lib/wa-governance/warRoomClarificationIdempotency";

/* ─── types ─── */

interface ExtractedItem {
  product_name: string;
  quantity: number | null;
  unit: string | null;
  notes: string | null;
  raw_source?: string;
}

interface SuggestedOrder {
  id: string;
  created_at: string;
  sender_phone: string;
  sender_name: string | null;
  extracted_business_name: string | null;
  extracted_items: unknown;
  extracted_delivery_date: string | null;
  extracted_notes: string | null;
  ai_confidence: number | null;
  ai_model: string | null;
  source_image_url: string | null;
  source_text: string | null;
  matched_company_id: string | null;
  shadow_client_id: string | null;
  promoted_order_id: string | null;
  rejection_reason: string | null;
  status: string;
}

interface ActiveCompany {
  id: string;
  business_name: string;
}

interface Props {
  activeCompanies: ActiveCompany[];
}

/* ─── helpers ─── */

function parseItems(raw: unknown): ExtractedItem[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Record<string, unknown>[]).map((it) => ({
    product_name: String(it?.product_name ?? "Unknown item"),
    quantity: typeof it?.quantity === "number" ? it.quantity : null,
    unit: typeof it?.unit === "string" ? it.unit : null,
    notes: typeof it?.notes === "string" ? it.notes : null,
    raw_source: typeof it?.raw_source === "string" ? it.raw_source : undefined,
  }));
}

function confidenceColor(c: number | null): string {
  if (c == null) return "bg-muted text-muted-foreground";
  if (c >= 0.85) return "bg-emerald-500/15 text-emerald-700";
  if (c >= 0.5) return "bg-amber-500/15 text-amber-700";
  return "bg-red-500/15 text-red-700";
}

function relTime(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "Just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function buildClarificationTemplate(row: SuggestedOrder, items: ExtractedItem[]): string {
  const ambiguous = items.filter((i) => i.quantity == null || (i.notes && i.notes.includes("ambiguous")));
  const date = new Date(row.created_at).toLocaleDateString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  });

  const itemLines = ambiguous.length > 0
    ? ambiguous.map((i) => `• ${i.product_name}${i.raw_source ? ` (received as: "${i.raw_source}")` : ""}`)
    : items.map((i) => `• ${i.product_name} × ${i.quantity ?? "?"} ${i.unit ?? ""}`.trim());

  return [
    `Oasis Operations has received your order request dated ${date}.`,
    ``,
    `To proceed, please confirm the following details:`,
    ``,
    ...itemLines,
    ``,
    `Please reply with corrected product names and quantities so we can prepare your draft sales order.`,
    ``,
    `— Oasis Operations`,
  ].join("\n");
}

/* ─── session guard ─── */

// Module-scoped so a blocked clarification stays blocked after this tab unmounts
// (e.g. navigating to /admin/operator-inbox and back). Cleared on full page reload.
// Volatile UI-session protection only; cross-session safety requires Core event keys.
const sessionBlockedClarifications = new Set<string>();
const sessionBlockedClarificationReasons = new Map<string, string>();
// Confirmed provider acceptance permits status-only recovery, never a resend.
const sessionAcceptedClarifications = new Map<string, string>();
// Shared across tab remounts while a provider request is pending.
const sessionInFlightClarifications = new Set<string>();

function blockClarificationForSession(id: string): void {
  sessionBlockedClarifications.add(id);
}

/* ─── component ─── */

export default function SuggestedOrdersTab({ activeCompanies }: Props) {
  const { user } = useAuth();
  const whatsappAuthority = useWhatsAppPermissions();
  const [rows, setRows] = useState<SuggestedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // Promote state

  // Reject state
  const [rejectTarget, setRejectTarget] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});
  const [rejecting, setRejecting] = useState<string | null>(null);

  // Clarification dialog state
  const [clarifyTarget, setClarifyTarget] = useState<SuggestedOrder | null>(null);
  const [clarifyMessage, setClarifyMessage] = useState("");
  const [clarifying, setClarifying] = useState(false);
  // Volatile protection only. Cross-session safety requires Core event keys.
  const [nonRetryableClarifications, setNonRetryableClarifications] = useState<Set<string>>(
    () => new Set(sessionBlockedClarifications),
  );
  const clarificationInFlight = useRef(false);

  const fetchRows = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("suggested_orders")
      .select("*")
      .eq("status", "pending_review")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      toast.error("Failed to load suggested orders");
    } else {
      setRows((data as SuggestedOrder[]) ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchRows(); }, [fetchRows]);

  const toggleExpand = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) { next.delete(id); } else { next.add(id); }
      return next;
    });

  /* ─── Reject ─── */
  const handleReject = async (row: SuggestedOrder) => {
    setRejecting(row.id);
    try {
      const { error: updateError } = await supabase
        .from("suggested_orders")
        .update({
          status: "rejected",
          rejection_reason: rejectReason[row.id]?.trim() || null,
          reviewed_at: new Date().toISOString(),
          reviewed_by: user?.id ?? null,
        } as Parameters<ReturnType<typeof supabase.from>["update"]>[0])
        .eq("id", row.id);

      if (updateError) {
        toast.error("Failed to reject suggestion: " + updateError.message);
        return;
      }

      toast.success("Suggestion rejected.");
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      setRejectTarget(null);
    } catch (e: unknown) {
      toast.error((e instanceof Error ? e.message : null) ?? "Reject failed");
    } finally {
      setRejecting(null);
    }
  };

  /* ─── Open clarification dialog ─── */
  const openClarify = (row: SuggestedOrder) => {
    if (sessionInFlightClarifications.has(row.id)) {
      toast.warning("A clarification request is still in progress. Do not send it again.");
      return;
    }
    if (sessionBlockedClarifications.has(row.id) && !sessionAcceptedClarifications.has(row.id)) {
      toast.warning(sessionBlockedClarificationReasons.get(row.id) ?? "WhatsApp acceptance is unconfirmed. Reconcile the provider timeline before any resend.");
      return;
    }
    const items = parseItems(row.extracted_items);
    setClarifyTarget(row);
    setClarifyMessage(sessionAcceptedClarifications.get(row.id) ?? buildClarificationTemplate(row, items));
  };

  // Retry only the local status transition after a confirmed provider acceptance.
  const persistAcceptedClarification = async (target: SuggestedOrder) => {
    try {
      // Only a still-pending suggestion may transition. RLS alone does not
      // protect against an intervening operator decision.
      const { data: updatedRows, error: updateError } = await supabase
        .from("suggested_orders")
        .update({
          status: "needs_clarification",
          reviewed_at: new Date().toISOString(),
          reviewed_by: user?.id ?? null,
        } as Parameters<ReturnType<typeof supabase.from>["update"]>[0])
        .eq("id", target.id)
        .eq("status", "pending_review")
        .select("id, status");

      // PostgREST can return HTTP 2xx with zero rows updated. Never tell an
      // operator it succeeded unless the expected transition was returned.
      if (updateError || !updatedRows?.some(
        (row) => row.id === target.id && row.status === "needs_clarification"
      )) {
        toast.error("Provider accepted the message, but saving the suggestion failed: " +
          (updateError?.message ?? "The suggestion was already changed or is unavailable") +
          ". Retry only after reconciliation; do not resend.");
        return;
      }

      toast.success("Provider accepted the clarification; suggestion updated. Delivery is not yet confirmed.");
      setRows((prev) => prev.filter((r) => r.id !== target.id));
      setClarifyTarget((current) => current?.id === target.id ? null : current);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message : "Unknown error";
      toast.error("Provider accepted the message, but saving the suggestion failed: " +
        reason + ". Retry the status update only; do not resend.");
    }
  };

  /* ─── Send clarification through the governed operator reply edge function ─── */
  const handleSendClarification = async () => {
    if (!clarifyTarget || clarificationInFlight.current ||
        sessionInFlightClarifications.has(clarifyTarget.id) ||
        (sessionBlockedClarifications.has(clarifyTarget.id) && !sessionAcceptedClarifications.has(clarifyTarget.id))) return;
    if (!whatsappAuthority.has("wa.reply.send")) {
      toast.error("You do not have permission to send WhatsApp replies.");
      return;
    }
    sessionInFlightClarifications.add(clarifyTarget.id);
    clarificationInFlight.current = true;
    setClarifying(true);
    let replyInvocationStarted = false;
    try {
      if (sessionAcceptedClarifications.has(clarifyTarget.id)) {
        await persistAcceptedClarification(clarifyTarget);
        return;
      }

      const submittedMessage = clarifyMessage.trim();
      if (!submittedMessage) {
        toast.error("Enter a clarification message before sending.");
        return;
      }

      // Resolve exactly one active governed packet for this sender. The suggestions
      // table is diagnostic input and is never itself an authorization to send.
      const digits = clarifyTarget.sender_phone.replace(/\D/g, "");
      const phoneVariants = [...new Set([clarifyTarget.sender_phone, digits, `+${digits}`,
        ...(digits.length === 10 ? [`91${digits}`, `+91${digits}`] : [])])];
      const { data: contacts, error: contactsError } = await supabase
        .from("whatsapp_contacts").select("id,phone_number").in("phone_number", phoneVariants).limit(2);
      if (contactsError) throw contactsError;
      if (contacts?.length !== 1) {
        toast.error("A unique WhatsApp contact could not be verified. Open Operator Inbox and select the correct conversation.");
        return;
      }
      const { data: packets, error: packetsError } = await supabase
        .from("whatsapp_message_packets").select("id,contact_id,last_message_at")
        .eq("contact_id", contacts[0].id).eq("status", "open")
        .order("last_message_at", { ascending: false }).limit(20);
      if (packetsError) throw packetsError;
      const suggestionTime = new Date(clarifyTarget.created_at).getTime();
      const candidates = (packets ?? []).filter((packet) => {
        const packetTime = packet.last_message_at ? new Date(packet.last_message_at).getTime() : NaN;
        return Number.isFinite(packetTime) && Math.abs(packetTime - suggestionTime) <= 24 * 60 * 60 * 1000;
      });
      const packet = candidates.length === 1 ? candidates[0] : null;
      if (!packet) {
        toast.error("A unique matching conversation could not be verified. Open Operator Inbox and select the correct conversation.");
        return;
      }

      const phoneNumber = contacts[0].phone_number;
      if (!phoneNumber) {
        toast.error("The matching conversation has no verified phone number.");
        return;
      }
      const idempotencyKey = await buildWarRoomClarificationReplyIdempotencyKey(clarifyTarget.id, submittedMessage);
      replyInvocationStarted = true;
      const { data, error } = await supabase.functions.invoke("whatsapp-operator-reply", {
        body: {
          packet_id: packet.id,
          contact_id: packet.contact_id,
          phone_number: phoneNumber,
          message: submittedMessage,
          idempotency_key: idempotencyKey,
          potential_order_id: null,
        },
      });
      const result = data as { success?: boolean; status?: string; error?: string } | null;
      if (error) {
        const response = (error as { context?: Response }).context;
        let errorBody: { status?: string; error?: string } | null = null;
        try {
          errorBody = response ? await response.clone().json() as { status?: string; error?: string } : null;
        } catch {
          errorBody = null;
        }
        if (response?.status === 403) {
          toast.error("Governed WhatsApp reply was rejected: " + (errorBody?.error ?? error.message));
          return;
        }
        if (response?.status === 502) {
          // Core persists FAILED_RETRYABLE with backoff or FAILED_FINAL.
          // An immediate replay cannot reclaim either before eligibility, and
          // a new idempotency key would bypass Core's durable retry policy.
          const reason = errorBody?.status === "FAILED_RETRYABLE"
            ? "Provider rejected reply. Core will manage any eligible retry; reconcile in Operator Inbox before sending again."
            : errorBody?.status === "FAILED_FINAL"
              ? "Provider rejected reply permanently. Resolve the failure in Operator Inbox before another send."
              : "Provider rejected reply. Retry eligibility was not confirmed; reconcile in Operator Inbox before sending again.";
          sessionBlockedClarificationReasons.set(clarifyTarget.id, reason);
          blockClarificationForSession(clarifyTarget.id);
          setNonRetryableClarifications(new Set(sessionBlockedClarifications));
          toast.error(reason);
          return;
        }
        blockClarificationForSession(clarifyTarget.id);
        setNonRetryableClarifications(new Set(sessionBlockedClarifications));
        toast.warning("Reply acceptance is unconfirmed. Do not resend until the provider timeline is reconciled.");
        return;
      }
      if (result?.status === "ACCEPTANCE_UNKNOWN" || result?.status === "RECONCILIATION_PENDING") {
        blockClarificationForSession(clarifyTarget.id);
        setNonRetryableClarifications(new Set(sessionBlockedClarifications));
        toast.warning("Reply acceptance is unconfirmed. Do not resend until the provider timeline is reconciled.");
        return;
      }
      if (!result?.success) {
        toast.error("Governed WhatsApp reply was not accepted: " + (result?.error ?? "Unknown error"));
        return;
      }

      sessionAcceptedClarifications.set(clarifyTarget.id, submittedMessage);
      blockClarificationForSession(clarifyTarget.id);
      setNonRetryableClarifications(new Set(sessionBlockedClarifications));
      await persistAcceptedClarification(clarifyTarget);
    } catch (error: unknown) {
      if (!replyInvocationStarted) {
        toast.error("Could not verify the WhatsApp conversation: " +
          (error instanceof Error ? error.message : "Please try again."));
        return;
      }
      blockClarificationForSession(clarifyTarget.id);
      setNonRetryableClarifications(new Set(sessionBlockedClarifications));
      toast.warning("Reply acceptance is unconfirmed. Do not resend until the provider timeline is reconciled.");
    } finally {
      sessionInFlightClarifications.delete(clarifyTarget.id);
      clarificationInFlight.current = false;
      setClarifying(false);
    }
  };

  /* ─── Render ─── */
  if (loading) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 size={22} className="animate-spin text-primary" />
      </div>
    );
  }

  if (rows.length === 0) {
    return (
      <div className="py-16 text-center space-y-2">
        <CheckCircle2 size={32} className="mx-auto text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground">No suggested orders pending review.</p>
        <p className="text-xs text-muted-foreground/60">
          The Banyan Parser will surface new suggestions here after processing inbound WhatsApp bundles.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-3" role="region" aria-label="Suggested orders">
        {/* Header */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            <span className="font-semibold text-foreground">{rows.length}</span> suggestion{rows.length !== 1 ? "s" : ""} awaiting review
          </p>
          <button
            type="button" aria-label="Refresh suggested orders"
            onClick={fetchRows}
            className="text-xs text-muted-foreground hover:text-foreground border border-border rounded-md px-2 py-1 transition-colors"
          >
            Refresh
          </button>
        </div>

        {rows.map((row) => {
          const items = parseItems(row.extracted_items);
          const isExpanded = expanded.has(row.id);
          const matchedCompany = activeCompanies.find((c) => c.id === row.matched_company_id);
          const isRejectOpen = rejectTarget === row.id;
          const conf = row.ai_confidence;

          return (
            <div
              key={row.id}
              className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
            >
              {/* Card header */}
              <div className="flex items-start gap-3 p-4">
                <div className="flex-1 min-w-0 space-y-1.5">
                  {/* Top row: confidence + time */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${confidenceColor(conf)}`}>
                      {conf != null ? `${Math.round(conf * 100)}% confidence` : "No score"}
                    </span>
                    <span className="text-[10px] text-muted-foreground">{relTime(row.created_at)}</span>
                    {row.ai_model && (
                      <span className="text-[9px] text-muted-foreground/60 font-mono">{row.ai_model}</span>
                    )}
                  </div>

                  {/* Sender + company */}
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground truncate">
                      {row.extracted_business_name || row.sender_name || "Unknown Sender"}
                    </span>
                    <span className="text-xs text-muted-foreground font-mono">{row.sender_phone}</span>
                  </div>

                  {/* Matched company badge */}
                  {matchedCompany ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
                      <Building2 size={9} />
                      {matchedCompany.business_name}
                    </span>
                  ) : row.matched_company_id ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700">
                      <Building2 size={9} /> Matched (not active)
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      <AlertTriangle size={9} /> Unresolved client
                    </span>
                  )}

                  {/* Delivery date */}
                  {row.extracted_delivery_date && (
                    <p className="text-[10px] text-muted-foreground">
                      Delivery: <span className="font-medium text-foreground">{row.extracted_delivery_date}</span>
                    </p>
                  )}
                </div>

                {/* Image thumbnail */}
                {row.source_image_url && (
                  <a
                    href={row.source_image_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-shrink-0"
                  >
                    <div className="relative w-14 h-14 rounded-lg border border-border overflow-hidden bg-muted hover:ring-2 hover:ring-primary/40 transition-all">
                      <img
                        src={row.source_image_url}
                        alt="Attachment"
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                      <span className="absolute bottom-0 right-0 bg-black/60 text-white p-0.5 rounded-tl">
                        <ImageIcon size={9} />
                      </span>
                    </div>
                  </a>
                )}

                {/* Expand toggle */}
                <button
                  onClick={() => toggleExpand(row.id)}
                  className="text-muted-foreground hover:text-foreground transition-colors mt-0.5 flex-shrink-0"
                  aria-label={isExpanded ? "Collapse" : "Expand"}
                >
                  {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              </div>

              {/* Expanded body */}
              {isExpanded && (
                <div className="border-t border-border bg-muted/20 px-4 pb-4 pt-3 space-y-3">
                  {/* Extracted items */}
                  {items.length > 0 ? (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                        Extracted Items
                      </p>
                      <div className="space-y-1">
                        {items.map((item, i) => (
                          <div
                            key={i}
                            className={`flex items-start justify-between gap-2 text-xs rounded-md px-2 py-1.5 ${
                              item.quantity == null
                                ? "bg-red-500/5 border border-red-400/30"
                                : "bg-background border border-border"
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-foreground">{item.product_name}</span>
                              {item.raw_source && (
                                <span className="ml-1.5 text-[10px] text-muted-foreground italic">
                                  ("{item.raw_source}")
                                </span>
                              )}
                              {item.notes && (
                                <span className="ml-1.5 text-[10px] text-amber-600 font-medium">
                                  [{item.notes}]
                                </span>
                              )}
                            </div>
                            <span className="flex-shrink-0 font-semibold text-foreground tabular-nums">
                              {item.quantity != null ? `× ${item.quantity}` : <span className="text-red-600">qty?</span>}
                              {item.unit && <span className="text-muted-foreground ml-0.5">{item.unit}</span>}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">No items extracted.</p>
                  )}

                  {/* Source text */}
                  {row.source_text && (
                    <div>
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                        Source Text
                      </p>
                      <p className="text-[11px] text-muted-foreground bg-muted/50 rounded-md px-3 py-2 whitespace-pre-wrap max-h-24 overflow-y-auto">
                        {row.source_text.slice(0, 600)}{row.source_text.length > 600 ? "…" : ""}
                      </p>
                    </div>
                  )}

                  {/* Notes */}
                  {row.extracted_notes && (
                    <p className="text-[11px] text-muted-foreground italic">
                      Note: {row.extracted_notes}
                    </p>
                  )}
                </div>
              )}

              {/* Action bar */}
              <div className="border-t border-border px-4 py-3 bg-card flex flex-col gap-2">
                {/* Reject inline form */}
                {isRejectOpen && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={rejectReason[row.id] ?? ""}
                      onChange={(e) =>
                        setRejectReason((p) => ({ ...p, [row.id]: e.target.value }))
                      }
                      placeholder="Rejection reason (optional)"
                      className="flex-1 text-xs rounded-md border border-border bg-background px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-ring"
                    />
                    <button
                      onClick={() => handleReject(row)}
                      disabled={rejecting === row.id}
                      className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-md bg-destructive text-destructive-foreground hover:bg-destructive/90 disabled:opacity-50 transition-colors"
                    >
                      {rejecting === row.id ? <Loader2 size={11} className="animate-spin" /> : <XCircle size={11} />}
                      Confirm Reject
                    </button>
                    <button
                      onClick={() => setRejectTarget(null)}
                      className="text-xs text-muted-foreground hover:text-foreground transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                )}

                {/* Primary buttons */}
                {!isRejectOpen && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {/* The retired War Room cannot open this handoff. The live
                        Operator Inbox has a read-only sender/packet lookup that
                        requires explicit packet selection before draft review. */}

                    {/* Request Clarification */}
                    <button
                      onClick={() => openClarify(row)}
                      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border border-border text-foreground hover:bg-muted transition-colors"
                    >
                      <MessageSquare size={11} /> {sessionAcceptedClarifications.has(row.id) ? "Retry status update only" : "Request Clarification"}
                    </button>

                    {/* Reject */}
                    <button
                      onClick={() => setRejectTarget(row.id)}
                      className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-md border border-border text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors ml-auto"
                    >
                      <XCircle size={11} /> Reject
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ─── Request Clarification Dialog ─── */}
      <Dialog open={!!clarifyTarget} onOpenChange={(open) => { if (!open && !clarifying) setClarifyTarget(null); }}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MessageSquare size={16} className="text-primary" />
              Request Clarification via WhatsApp
            </DialogTitle>
          </DialogHeader>

          {clarifyTarget && (
            <div className="space-y-4 mt-2">
              {/* Recipient info */}
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 space-y-0.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Sending to</p>
                <p className="text-sm font-semibold text-foreground font-mono">{clarifyTarget.sender_phone}</p>
                {clarifyTarget.sender_name && (
                  <p className="text-xs text-muted-foreground">{clarifyTarget.sender_name}</p>
                )}
              </div>

              {/* Editable message */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {clarifyTarget && sessionAcceptedClarifications.has(clarifyTarget.id)
                    ? "Previously accepted message — sending disabled"
                    : "Message — review and edit before sending"}
                </p>
                <textarea
                  rows={10}
                  value={clarifyMessage}
                  onChange={(e) => setClarifyMessage(e.target.value)}
                  disabled={clarifying || nonRetryableClarifications.has(clarifyTarget.id) || sessionAcceptedClarifications.has(clarifyTarget.id)}
                  aria-label="Clarification message" className="w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground leading-relaxed resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                />
              </div>

              <p className="text-[10px] text-muted-foreground">
                {clarifyTarget && sessionAcceptedClarifications.has(clarifyTarget.id)
                  ? "Provider acceptance is already confirmed. This action retries only the suggestion status update; it never sends another WhatsApp message."
                  : sessionBlockedClarificationReasons.has(clarifyTarget.id)
                    ? sessionBlockedClarificationReasons.get(clarifyTarget.id)
                    : <>This message will be sent via WhatsApp and logged to the client interaction timeline.
                      The suggestion will be marked <span className="font-semibold">Needs Clarification</span> and removed from this queue.</>}
              </p>
            </div>
          )}

          <DialogFooter className="gap-2 mt-2">
            <Button
              variant="ghost"
              onClick={() => setClarifyTarget(null)}
              disabled={clarifying}
            >
              Cancel
            </Button>
            <Button
              onClick={handleSendClarification}
              disabled={clarifying ||
                (!sessionAcceptedClarifications.has(clarifyTarget?.id ?? "") && !clarifyMessage.trim()) ||
                (nonRetryableClarifications.has(clarifyTarget?.id ?? "") &&
                  !sessionAcceptedClarifications.has(clarifyTarget?.id ?? ""))}
              className="gap-1.5"
            >
              {clarifying ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <MessageSquare size={14} />
              )}
              {sessionAcceptedClarifications.has(clarifyTarget?.id ?? "") ? "Retry status update only" : "Confirm & Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

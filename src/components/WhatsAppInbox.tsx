// src/components/WhatsAppInbox.tsx
// TOOL 1: Raw WhatsApp Inbox — Display stitched packets as conversations

import { withOperatorLines, type OperatorOrderLine } from "@/lib/wa-governance/operatorOrderLines";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { withRequestFormMessage } from "@/components/whatsapp/requestFormMessage";
import { OperatorInboxAttachment } from "@/components/whatsapp/OperatorInboxAttachment";
import { useAuth } from "@/hooks/useAuth";
import { ArrowLeft, Download, MessageCircle, Paperclip } from "lucide-react";
import { useScopedRealtimeSubscription } from "@/hooks/useScopedRealtimeSubscription";
import { WHATSAPP_PACKETS_ALL_CHANGES } from "@/lib/realtime";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";
import type { OperatorInboxPacket } from "@/components/whatsapp/operatorInboxTypes";
import {
  deriveMessageMediaStatus,
  findEvidenceForMessage,
  groupMessagesByDayWithGapMarkers,
  inferLocalIntentFromText,
  inferPacketHealth,
  latestUnansweredInbound,
  medianResponseLagSeconds,
  messageHasAttachmentHint,
  operatorInboxPacketPreviewSummary,
  packetStitchedPlainText,
  packetSlaUiMeta,
  type LocalIntentTone,
  type PacketAgeBucket,
  type PacketHealth,
  conversationTitle,
  potentialOrderNextStep,
  shortDateTime,
} from "@/components/whatsapp/operatorInboxUtils";
import {
  EMPTY_INBOX_BULK_FILTERS,
  packetMatchesBulkFilters,
  type OperatorInboxBulkFilters,
} from "@/components/whatsapp/operatorInboxBulkFilter";
import {
  OPERATOR_INBOX_INITIAL_PACKET_LIMIT,
  OPERATOR_INBOX_LOAD_TIMEOUT_MS,
  OPERATOR_INBOX_PACKET_PAGE_SIZE,
  fetchOpenPacketsPage,
  withInboxReadTimeout,
  fetchPacketById,
  mergeAppendUniqueByKey,
  mergeAppendUniqueById,
  withTimeout,
  type GovernedEvidenceLink,
  type GovernedPotentialOrder,
} from "@/components/whatsapp/operatorInboxPacketsLoader";
import { useCustomerHistory } from "@/components/whatsapp/useCustomerHistory";
import { fetchMessagesForPacketIdsBatch } from "@/components/whatsapp/operatorInboxMessagesBatch";
import { fetchRepliesForPacketIdsBatch, packetThread, replyStateLabel, withCustomerHistory } from "@/components/whatsapp/operatorInboxReplies";
import { OperatorInboxReplyPolicyNotice, OperatorInboxTemplateReply, useWhatsAppReplyPolicy } from "@/components/whatsapp/OperatorInboxReplyPolicy";
import { definiteReplyRefusal, replyBlockText, type WhatsAppReplyTemplate } from "@/lib/wa-governance/replyPolicy";
import {
  loadOperatorInboxUiState,
  normalizePersistedBulkFilters,
  saveOperatorInboxUiState,
} from "@/components/whatsapp/operatorInboxUiPersistence";
import { buildVisiblePacketsCsv, downloadOperatorInboxCsv } from "@/components/whatsapp/operatorInboxCsvExport";
import {
  addSavedView,
  loadSavedViews,
  removeSavedView,
  type OperatorInboxSavedView,
  type OperatorInboxSavedViewSnapshot,
} from "@/components/whatsapp/operatorInboxSavedViews";
import {
  loadPacketNotesMap,
  persistPacketNotesMap,
  type OperatorInboxPacketNotesMap,
} from "@/components/whatsapp/operatorInboxLocalNotes";
import { OperatorInboxLoadingShell } from "@/components/whatsapp/OperatorInboxSkeletons";
import {
  OperatorInboxVirtualizedPacketList,
  type OperatorInboxVirtualizedPacketListHandle,
} from "@/components/whatsapp/OperatorInboxVirtualizedPacketList";
import {
  OperatorInboxCustomerActivitySummary,
  OperatorInboxFailedMessagesReadOnlyPanel,
  OperatorInboxIntentDot,
  OperatorInboxLocalAiPreviewPanel,
  OperatorInboxLocalDraftPreview,
  OperatorInboxLocalExplanationCards,
  OperatorInboxObservabilityPanel,
  OperatorInboxPacketBadges,
  OperatorInboxPacketHealthBadge,
  OperatorInboxRefreshingBanner,
} from "@/components/whatsapp/OperatorInboxReadOnlyPanels";
import {
  packetRequiresOperatorAttention,
  type PacketAutonomyView,
} from "@/lib/wa-governance/orderAutonomy";
import { loadPacketAutonomyViewsIncremental } from "@/lib/wa-governance/orderAutonomyCache";
import { useOperatorInboxObservability } from "@/components/whatsapp/useOperatorInboxObservability";
import { OperatorInboxOperationalContextPanel } from "@/components/whatsapp/OperatorInboxOperationalContextPanel";
import { OperatorInboxSenderIdentityPanel } from "@/components/whatsapp/OperatorInboxSenderIdentityPanel";
import { useOperatorInboxSenderIdentity } from "@/components/whatsapp/useOperatorInboxSenderIdentity";
import { OperatorInboxClientResolutionPanel } from "@/components/whatsapp/OperatorInboxClientResolutionPanel";
import { useOperatorInboxClientResolution } from "@/components/whatsapp/useOperatorInboxClientResolution";
import { OperatorInboxMessageWork, OperatorInboxProductResolutionPanel } from "@/components/whatsapp/OperatorInboxProductResolutionPanel";
import { useOperatorInboxProductResolution } from "@/components/whatsapp/useOperatorInboxProductResolution";
import { OperatorInboxQuantityResolutionPanel } from "@/components/whatsapp/OperatorInboxQuantityResolutionPanel";
import { useOperatorInboxQuantityResolution } from "@/components/whatsapp/useOperatorInboxQuantityResolution";
import {
  conversationBanner,
  exceptionQueueKeepsPacket,
  orderToolsVisible,
  packetNeedsReview,
  packetPlainStatus,
} from "@/components/whatsapp/operatorInboxTriage";
import { fetchPacketOwnership } from "@/components/whatsapp/workQueue/workQueueData";
import { buildOwnerLabels } from "@/components/whatsapp/workQueue/workQueueModel";
import { fetchWhatsAppStaffDirectory } from "@/lib/wa-governance/caseDecisionDesk";
import { OperatorInboxDraftOrderPanel } from "@/components/whatsapp/OperatorInboxDraftOrderPanel";
import { OperatorInboxSalesOrderDraftSection } from "@/components/whatsapp/OperatorInboxSalesOrderDraftSection";
import {
  getDraftOrderLocalEdits,
  setDraftOrderLineQuantity,
} from "@/components/whatsapp/operatorInboxDraftOrderLocalState";
import { useOperatorInboxDraftOrderExtraction } from "@/components/whatsapp/useOperatorInboxDraftOrderExtraction";
import { useOperatorInboxSalesOrderDraft } from "@/components/whatsapp/useOperatorInboxSalesOrderDraft";
import { buildWhatsAppOperationalFeed, normalizeWhatsAppEvents } from "@/lib/operational-events";
import { Wa1PotentialOrderQueueStrip } from "@/components/whatsapp/Wa1PotentialOrderQueueStrip";
import { Wa3ClarificationQueueStrip } from "@/components/whatsapp/Wa3ClarificationQueueStrip";
import { Wa4EvidenceQueueStrip } from "@/components/whatsapp/Wa4EvidenceQueueStrip";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";

const REALTIME_RELOAD_DEBOUNCE_MS = 480;
/** Bounds how long the composer spinner can be held on a slow/hung reply invoke before falling back to a packet-scoped pending state. */
const REPLY_SEND_WATCHDOG_MS = 12000;

function isTypingSurfaceForEsc(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

/** Global `/` and `j`/`k` should not steal keys from toolbar controls or form fields. */
function shouldIgnoreGlobalInboxShortcuts(el: HTMLElement | null): boolean {
  if (!el) return false;
  if (el.closest("[data-operator-inbox-interactive]")) return true;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return true;
  if (el.isContentEditable) return true;
  const role = el.getAttribute("role");
  if (
    role === "button" ||
    role === "checkbox" ||
    role === "tab" ||
    role === "switch" ||
    role === "menuitem"
  ) {
    return true;
  }
  return false;
}

/** Suggestion-only payloads from Edge Functions (read-only UI). */
interface IntentSuggestion {
  intent_type: string;
  confidence: number;
  keywords: string[];
  metadata: Record<string, unknown>;
}

interface RouteSuggestion {
  assigned_to_team: string;
  priority: string;
  action: string;
  reason: string;
  metadata: Record<string, unknown>;
}

export function WhatsAppInbox() {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const deepLinkPacketId = searchParams.get("packet")?.trim().toLowerCase() || null;
  const whatsappAuthority = useWhatsAppPermissions();
  const [packets, setPackets] = useState<OperatorInboxPacket[]>([]);
  const [selectedPacket, setSelectedPacket] = useState<OperatorInboxPacket | null>(null);
  const selectedPacketIdRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const replyTextRef = useRef("");
  const [potentialOrders, setPotentialOrders] = useState<GovernedPotentialOrder[]>([]);
  const [evidenceLinks, setEvidenceLinks] = useState<GovernedEvidenceLink[]>([]);
  const [governedContextError, setGovernedContextError] = useState<string | null>(null);
  const replyIdempotencyRef = useRef<{ signature: string; key: string } | null>(null);
  const [replySending, setReplySending] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<{ packetId: string; tone: "success" | "pending" | "error"; message: string } | null>(null);
  const [classifyLoading, setClassifyLoading] = useState(false);
  const [routeLoading, setRouteLoading] = useState(false);
  const [intentResult, setIntentResult] = useState<IntentSuggestion | null>(null);
  const [routeResult, setRouteResult] = useState<RouteSuggestion | null>(null);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [filterQuery, setFilterQuery] = useState("");
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  /** Off by default: the exception queue must never hide normal incoming messages from the first view. */
  const [exceptionQueueOnly, setExceptionQueueOnly] = useState(false);
  const [autonomyByPacketId, setAutonomyByPacketId] = useState<Map<string, PacketAutonomyView>>(new Map());
  const autonomyCacheRef = useRef<Map<string, PacketAutonomyView>>(new Map());
  const [autonomyRevalidateKey, setAutonomyRevalidateKey] = useState(0);
  const lastAutonomyRevalidateKeyRef = useRef(0);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [bulkFilters, setBulkFilters] = useState<OperatorInboxBulkFilters>({ ...EMPTY_INBOX_BULK_FILTERS });
  const [uiHydrated, setUiHydrated] = useState(false);
  const [isNarrow, setIsNarrow] = useState(false);
  const [compactMode, setCompactMode] = useState(false);
  /** Progressive disclosure: observability/AI-preview default OFF so the primary
   * conversation workflow is not dominated by secondary/diagnostic content. */
  const [showObservabilityStrip, setShowObservabilityStrip] = useState(false);
  const [showAiPreviewPanel, setShowAiPreviewPanel] = useState(false);
  /** Order tools stay closed until an order is extracted or the operator opens them. Reset per conversation. */
  const [orderToolsOpened, setOrderToolsOpened] = useState(false);
  /** Collapsible read-only insights column (Esc when open; respects user collapse). */
  const [insightsAsideExpanded, setInsightsAsideExpanded] = useState(true);
  /** When true, do not auto-expand insights on packet change until user clicks Show. */
  const [insightsAsideUserCollapsed, setInsightsAsideUserCollapsed] = useState(false);
  const [savedViews, setSavedViews] = useState<OperatorInboxSavedView[]>([]);
  const [savedViewNameDraft, setSavedViewNameDraft] = useState("");
  const [packetNotes, setPacketNotes] = useState<OperatorInboxPacketNotesMap>(() => {
    if (typeof window === "undefined") return {};
    return loadPacketNotesMap();
  });
  const [selectionAnnouncement, setSelectionAnnouncement] = useState("");
  const [obsRefreshKey, setObsRefreshKey] = useState(0);
  const observability = useOperatorInboxObservability(obsRefreshKey);
  const senderIdentityState = useOperatorInboxSenderIdentity(selectedPacket);
  const { state: clientResolutionState, requestKey: clientResolutionRequestKey } =
    useOperatorInboxClientResolution(selectedPacket, senderIdentityState);
  const { state: productResolutionState, requestKey: productResolutionRequestKey } =
    useOperatorInboxProductResolution(
      selectedPacket,
      senderIdentityState,
      clientResolutionState,
    );
  const { state: quantityResolutionState, requestKey: quantityResolutionRequestKey } =
    useOperatorInboxQuantityResolution(
      selectedPacket,
      senderIdentityState,
      clientResolutionState,
      productResolutionState,
    );
  const { state: draftOrderExtractionState, requestKey: draftOrderExtractionRequestKey } =
    useOperatorInboxDraftOrderExtraction(
      selectedPacket,
      senderIdentityState,
      clientResolutionState,
      productResolutionState,
      quantityResolutionState,
    );
  const [draftOrderLineQuantities, setDraftOrderLineQuantities] = useState<Record<number, number>>(
    {},
  );

  const extractedLineCount =
    draftOrderExtractionState.status === "idle" ? 0 : draftOrderExtractionState.draft.lineItems.length;
  // Opened from the work queue: one conversation, with its own way back. The list would only take its room.
  const openedFromQueue = Boolean(deepLinkPacketId && selectedPacket?.id.toLowerCase() === deepLinkPacketId);
  const aiReadLineCount =
    productResolutionState.status === "ready"
      ? productResolutionState.result.aiInterpretation?.conclusion?.order_lines.length ?? 0
      : 0;
  const showOrderTools = !isNarrow || orderToolsVisible(extractedLineCount, orderToolsOpened);
  useEffect(() => {
    setOrderToolsOpened(false);
  }, [selectedPacket?.id]);

  useEffect(() => {
    if (!selectedPacket) {
      setDraftOrderLineQuantities({});
      return;
    }
    setDraftOrderLineQuantities(getDraftOrderLocalEdits(selectedPacket.id).lineQuantities);
  }, [selectedPacket?.id]);

  const handleDraftOrderLineQuantityChange = useCallback(
    (lineIndex: number, quantity: number) => {
      if (!selectedPacket) return;
      setDraftOrderLineQuantity(selectedPacket.id, lineIndex, quantity);
      setDraftOrderLineQuantities((current) => ({ ...current, [lineIndex]: quantity }));
    },
    [selectedPacket?.id],
  );

  const handleDraftOrderLineQuantitiesReset = useCallback(() => {
    setAddedLines(null);
    setDraftOrderLineQuantities({});
  }, []);

  // Lines typed by staff belong to one conversation. They are saved with the order draft, not before it.
  const [addedLines, setAddedLines] = useState<{ packetId: string; lines: OperatorOrderLine[] } | null>(null);
  const orderDraftWithAddedLines = useMemo(() => {
    if (draftOrderExtractionState.status !== "ready") return null;
    const lines = addedLines && addedLines.packetId === selectedPacket?.id ? addedLines.lines : [];
    return withOperatorLines(draftOrderExtractionState.draft, lines);
  }, [addedLines, draftOrderExtractionState, selectedPacket?.id]);

  const salesOrderDraftHook = useOperatorInboxSalesOrderDraft({
    packetId: selectedPacket?.id ?? null,
    extracted: orderDraftWithAddedLines,
    operatorLineQuantities: draftOrderLineQuantities,
    user,
    enabled: Boolean(selectedPacket?.id),
  });
  const packetListVirtualRef = useRef<OperatorInboxVirtualizedPacketListHandle>(null);
  const [messagesBatchWarnings, setMessagesBatchWarnings] = useState<string[]>([]);
  /** True once the bounded initial/paginated window may not hold all open packets. */
  const [hasMorePackets, setHasMorePackets] = useState(false);
  const [loadingMorePackets, setLoadingMorePackets] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const inboxLoadGenerationRef = useRef(0);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const filterInputRef = useRef<HTMLInputElement | null>(null);
  const filterQueryRef = useRef(filterQuery);
  filterQueryRef.current = filterQuery;
  const realtimeDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    setSavedViews(loadSavedViews());
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      persistPacketNotesMap(packetNotes);
    }, 480);
    return () => window.clearTimeout(t);
  }, [packetNotes]);

  useEffect(() => {
    if (!selectedPacket) {
      setSelectionAnnouncement("No conversation selected.");
      return;
    }
    const name = selectedPacket.customer_name ?? "Unknown contact";
    const phone = selectedPacket.phone_number ?? "";
    setSelectionAnnouncement(
      `Selected conversation ${name}${phone ? `, ${phone}` : ""}. Packet id ${selectedPacket.id}.`,
    );
  }, [selectedPacket]);

  useEffect(() => {
    const saved = loadOperatorInboxUiState();
    if (saved) {
      if (typeof saved.filterQuery === "string") setFilterQuery(saved.filterQuery);
      if (typeof saved.unansweredOnly === "boolean") setUnansweredOnly(saved.unansweredOnly);
      if (typeof saved.exceptionQueueOnly === "boolean") setExceptionQueueOnly(saved.exceptionQueueOnly);
      if (Array.isArray(saved.pinnedIds)) setPinnedIds(saved.pinnedIds);
      setBulkFilters(normalizePersistedBulkFilters(saved.bulkFilters));
      if (typeof saved.compactMode === "boolean") setCompactMode(saved.compactMode);
      if (typeof saved.showObservabilityStrip === "boolean") setShowObservabilityStrip(saved.showObservabilityStrip);
      if (typeof saved.showAiPreviewPanel === "boolean") setShowAiPreviewPanel(saved.showAiPreviewPanel);
    }
    setUiHydrated(true);
  }, []);

  useEffect(() => {
    if (!uiHydrated) return;
    const t = window.setTimeout(() => {
      saveOperatorInboxUiState({
        filterQuery,
        unansweredOnly,
        exceptionQueueOnly,
        pinnedIds,
        bulkFilters,
        compactMode,
        showObservabilityStrip,
        showAiPreviewPanel,
      });
    }, 360);
    return () => window.clearTimeout(t);
  }, [
    filterQuery,
    unansweredOnly,
    exceptionQueueOnly,
    pinnedIds,
    bulkFilters,
    compactMode,
    showObservabilityStrip,
    showAiPreviewPanel,
    uiHydrated,
  ]);

  useEffect(() => {
    let cancelled = false;
    const ids = packets.map((packet) => packet.id);
    const revalidate = autonomyRevalidateKey !== lastAutonomyRevalidateKeyRef.current;
    if (revalidate) lastAutonomyRevalidateKeyRef.current = autonomyRevalidateKey;

    if (ids.length === 0) {
      autonomyCacheRef.current = new Map();
      setAutonomyByPacketId(new Map());
      return;
    }

    void loadPacketAutonomyViewsIncremental(
      supabase,
      ids,
      autonomyCacheRef.current,
      revalidate,
    ).then((next) => {
      if (cancelled) return;
      autonomyCacheRef.current = next;
      setAutonomyByPacketId(next);
    });

    return () => {
      cancelled = true;
    };
  }, [packets, autonomyRevalidateKey]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const fn = () => setIsNarrow(mq.matches);
    fn();
    mq.addEventListener("change", fn);
    return () => mq.removeEventListener("change", fn);
  }, []);

  useEffect(() => {
    selectedPacketIdRef.current = selectedPacket?.id ?? null;
  }, [selectedPacket?.id]);

  useEffect(() => {
    replyTextRef.current = replyText;
  }, [replyText]);

  useEffect(() => {
    setIntentResult(null);
    setRouteResult(null);
    setSuggestionsError(null);
    setReplyFeedback(null);
  }, [selectedPacket?.id]);

  /**
   * Bounded, recent-first initial/refresh load. Fetches only the newest
   * OPERATOR_INBOX_INITIAL_PACKET_LIMIT open packets so the UI becomes usable
   * promptly; older conversations remain reachable via `loadMorePackets`.
   * A stalled Supabase dependency cannot hang the skeleton forever — every
   * step is wrapped in `withTimeout`, so a failure always reaches the
   * catch/finally below and exits loading.
   */
  const loadPackets = useCallback(async (opts?: { silent?: boolean; signal?: AbortSignal }) => {
    const silent = Boolean(opts?.silent);
    const signal = opts?.signal;
    if (signal?.aborted) return;
    const gen = ++inboxLoadGenerationRef.current;
    const onInterrupted = (reason: string) => {
      if (gen !== inboxLoadGenerationRef.current) return;
      setIsRefreshing(false);
      setLoading(false);
      if (silent) setRefreshError(reason);
      else setError(reason);
    };
    try {
      // Warnings are replaced only when the replacement packets are ready (below). Clearing them up front would
      // let a failed silent refresh leave partial packets on screen with no warning, so the exception filter would
      // wrongly treat their history as complete.
      setLoadMoreError(null);
      if (silent) {
        setIsRefreshing(true);
        setRefreshError(null);
      } else {
        setLoading(true);
      }

      const rows = await withInboxReadTimeout(
        (readSignal) => fetchOpenPacketsPage(0, OPERATOR_INBOX_INITIAL_PACKET_LIMIT, readSignal),
        OPERATOR_INBOX_LOAD_TIMEOUT_MS,
        "Timed out loading the inbox packet list. The server may be slow or unavailable.",
        signal,
        onInterrupted,
      );
      let mergedRows = rows;
      if (deepLinkPacketId && !rows.some((row) => row.id.toLowerCase() === deepLinkPacketId)) {
        const deepRow = await withInboxReadTimeout(
          (readSignal) => fetchPacketById(deepLinkPacketId, readSignal),
          OPERATOR_INBOX_LOAD_TIMEOUT_MS,
          "Timed out loading the deep-linked packet.",
          signal,
          onInterrupted,
        );
        if (deepRow) {
          mergedRows = [deepRow, ...rows.filter((row) => row.id.toLowerCase() !== deepLinkPacketId)];
        }
      }
      const ids = mergedRows.map((r) => r.id);
      const [{ byPacket: messagesByPacket, errors: batchMessageErrors }, replyBatch] = await withInboxReadTimeout(
        (readSignal) => Promise.all([
          fetchMessagesForPacketIdsBatch(ids, readSignal),
          fetchRepliesForPacketIdsBatch(ids, readSignal),
        ]),
        OPERATOR_INBOX_LOAD_TIMEOUT_MS,
        "Timed out loading governed conversation context.",
        signal,
        onInterrupted,
      );
      const providerMessageIds = Array.from(
        new Set(
          Array.from(messagesByPacket.values())
            .flat()
            .map((message) => message.provider_message_id)
            .filter((value): value is string => Boolean(value)),
        ),
      );

      let potentialData: GovernedPotentialOrder[] = [];
      let potentialError: { message: string } | null = null;
      let evidenceData: GovernedEvidenceLink[] = [];
      let evidenceError: { message: string } | null = null;
      if (providerMessageIds.length > 0) {
        const [potentialResult, evidenceResult] = await withInboxReadTimeout(
          async (readSignal) => {
            const potentialQuery = supabase
              .from("whatsapp_potential_orders")
              .select("id,provider_message_id,state,queue,next_action,next_action_due_at,owner_id")
              .eq("disposition", "ACTIVE_PENDING")
              .in("provider_message_id", providerMessageIds);
            const evidenceQuery = supabase
              .from("whatsapp_commercial_evidence")
              .select("potential_order_id,provider_message_id,evidence_kind,media_count,processing_state")
              .in("provider_message_id", providerMessageIds);
            return Promise.all([
              readSignal ? potentialQuery.abortSignal(readSignal) : potentialQuery,
              readSignal ? evidenceQuery.abortSignal(readSignal) : evidenceQuery,
            ]);
          },
          OPERATOR_INBOX_LOAD_TIMEOUT_MS,
          "Timed out loading governed potential-order and evidence context.",
          signal,
          onInterrupted,
        );
        potentialData = potentialResult.data ?? [];
        potentialError = potentialResult.error;
        evidenceData = evidenceResult.data ?? [];
        evidenceError = evidenceResult.error;
      }

      const enrichedPackets = mergedRows.map((packet) => {
        const contact = packet.whatsapp_contacts;
        const messages = messagesByPacket.get(packet.id) ?? [];
        return {
          ...packet,
          messages,
          replies: replyBatch.byPacket.get(packet.id) ?? [],
          customer_name: contact?.customer_name ?? "Unknown",
          phone_number: contact?.phone_number ?? "---",
          wa_contact_id: contact?.wa_contact_id ?? null,
        };
      });

      if (signal?.aborted || gen !== inboxLoadGenerationRef.current) return;

      const governanceWarnings = [
        ...batchMessageErrors.map(
          (messageError) => `Governed context unavailable because message history is incomplete: ${messageError}`,
        ),
        potentialError ? `Governed potential-order context unavailable: ${potentialError.message}` : null,
        evidenceError ? `Governed evidence links unavailable: ${evidenceError.message}` : null,
      ].filter((warning): warning is string => Boolean(warning));

      setGovernedContextError(governanceWarnings.length > 0 ? governanceWarnings.join(" ") : null);
      setPotentialOrders(potentialData);
      setEvidenceLinks(evidenceData);

      setMessagesBatchWarnings([...batchMessageErrors, ...governanceWarnings, ...replyBatch.errors]);

      setPackets(enrichedPackets);
      setHasMorePackets(rows.length === OPERATOR_INBOX_INITIAL_PACKET_LIMIT);

      const prevId = selectedPacketIdRef.current;
      let nextSelected: OperatorInboxPacket | null = null;
      if (deepLinkPacketId) {
        nextSelected = enrichedPackets.find((p) => p.id.toLowerCase() === deepLinkPacketId) ?? null;
      }
      if (!nextSelected && prevId) {
        nextSelected = enrichedPackets.find((p) => p.id === prevId) ?? null;
        if (!nextSelected && enrichedPackets.length > 0) {
          nextSelected = enrichedPackets[0] ?? null;
        }
      }
      setSelectedPacket(nextSelected);

      setError(null);
      setRefreshError(null);
      setObsRefreshKey((k) => k + 1);
      setAutonomyRevalidateKey((k) => k + 1);
    } catch (err) {
      if (signal?.aborted || gen !== inboxLoadGenerationRef.current) return;
      const msg = err instanceof Error ? err.message : "Failed to load inbox";
      if (silent) {
        setRefreshError(msg);
      } else {
        setError(msg);
        console.error("Inbox error:", err);
      }
    } finally {
      if (gen === inboxLoadGenerationRef.current) {
        setIsRefreshing(false);
        setLoading(false);
      }
    }
  }, [deepLinkPacketId]);

  /**
   * Explicit, controlled pagination for older open conversations beyond the
   * bounded initial window. Never silently claims all history is loaded:
   * `hasMorePackets` only clears once a page comes back short of a full page.
   */
  const loadMorePackets = useCallback(async () => {
    if (loadingMorePackets || !hasMorePackets) return;
    const gen = inboxLoadGenerationRef.current;
    setLoadingMorePackets(true);
    setLoadMoreError(null);
    try {
      const offset = packets.length;
      const moreRows = await withTimeout(
        fetchOpenPacketsPage(offset, OPERATOR_INBOX_PACKET_PAGE_SIZE),
        OPERATOR_INBOX_LOAD_TIMEOUT_MS,
        "Timed out loading more conversations.",
      );
      const moreIds = moreRows.map((r) => r.id);
      const [{ byPacket: moreMessagesByPacket, errors: moreBatchMessageErrors }, moreReplyBatch] = await withTimeout(
        Promise.all([fetchMessagesForPacketIdsBatch(moreIds), fetchRepliesForPacketIdsBatch(moreIds)]),
        OPERATOR_INBOX_LOAD_TIMEOUT_MS,
        "Timed out loading governed context for more conversations.",
      );
      const moreProviderMessageIds = Array.from(
        new Set(
          Array.from(moreMessagesByPacket.values())
            .flat()
            .map((message) => message.provider_message_id)
            .filter((value): value is string => Boolean(value)),
        ),
      );

      let morePotentialData: GovernedPotentialOrder[] = [];
      let morePotentialError: { message: string } | null = null;
      let moreEvidenceData: GovernedEvidenceLink[] = [];
      let moreEvidenceError: { message: string } | null = null;
      if (moreProviderMessageIds.length > 0) {
        const [morePotentialResult, moreEvidenceResult] = await withTimeout(
          Promise.all([
            supabase
              .from("whatsapp_potential_orders")
              .select("id,provider_message_id,state,queue,next_action,next_action_due_at,owner_id")
              .eq("disposition", "ACTIVE_PENDING")
              .in("provider_message_id", moreProviderMessageIds),
            supabase
              .from("whatsapp_commercial_evidence")
              .select("potential_order_id,provider_message_id,evidence_kind,media_count,processing_state")
              .in("provider_message_id", moreProviderMessageIds),
          ]),
          OPERATOR_INBOX_LOAD_TIMEOUT_MS,
          "Timed out loading governed potential-order and evidence context for more conversations.",
        );
        morePotentialData = morePotentialResult.data ?? [];
        morePotentialError = morePotentialResult.error;
        moreEvidenceData = moreEvidenceResult.data ?? [];
        moreEvidenceError = moreEvidenceResult.error;
      }

      const moreEnrichedPackets = moreRows.map((packet) => {
        const contact = packet.whatsapp_contacts;
        const messages = moreMessagesByPacket.get(packet.id) ?? [];
        return {
          ...packet,
          messages,
          replies: moreReplyBatch.byPacket.get(packet.id) ?? [],
          customer_name: contact?.customer_name ?? "Unknown",
          phone_number: contact?.phone_number ?? "---",
          wa_contact_id: contact?.wa_contact_id ?? null,
        };
      });

      if (gen !== inboxLoadGenerationRef.current) return;

      const moreGovernanceWarnings = [
        ...moreBatchMessageErrors.map(
          (messageError) => `Governed context unavailable because message history is incomplete: ${messageError}`,
        ),
        morePotentialError ? `Governed potential-order context unavailable: ${morePotentialError.message}` : null,
        moreEvidenceError ? `Governed evidence links unavailable: ${moreEvidenceError.message}` : null,
      ].filter((warning): warning is string => Boolean(warning));

      setPackets((prev) => mergeAppendUniqueById(prev, moreEnrichedPackets));
      setPotentialOrders((prev) => mergeAppendUniqueById(prev, morePotentialData));
      setEvidenceLinks((prev) =>
        mergeAppendUniqueByKey(
          prev,
          moreEvidenceData,
          (link: GovernedEvidenceLink) => `${link.potential_order_id}:${link.provider_message_id}`,
        ),
      );

      // Missing replies only make the thread incomplete; they never disable replying.
      if (moreReplyBatch.errors.length > 0) setMessagesBatchWarnings((prev) => [...prev, ...moreReplyBatch.errors]);
      if (moreGovernanceWarnings.length > 0) {
        setMessagesBatchWarnings((prev) => [...prev, ...moreGovernanceWarnings]);
        setGovernedContextError((prev) => (prev ? `${prev} ${moreGovernanceWarnings.join(" ")}` : moreGovernanceWarnings.join(" ")));
      }

      setHasMorePackets(moreRows.length === OPERATOR_INBOX_PACKET_PAGE_SIZE);
    } catch (err) {
      if (gen !== inboxLoadGenerationRef.current) return;
      setLoadMoreError(err instanceof Error ? err.message : "Failed to load more conversations");
    } finally {
      // Always clear the busy flag, even if a concurrent refresh superseded this
      // generation — otherwise "Load more" stays stuck disabled forever.
      setLoadingMorePackets(false);
    }
  }, [packets.length, hasMorePackets, loadingMorePackets]);

  const selectedPotentialOrder = useMemo(() => {
    const providerIds = new Set(
      (selectedPacket?.messages ?? [])
        .map((message) => message.provider_message_id)
        .filter((value): value is string => Boolean(value)),
    );
    const linkedPotentialIds = new Set(
      evidenceLinks
        .filter((evidence) => providerIds.has(evidence.provider_message_id))
        .map((evidence) => evidence.potential_order_id),
    );
    return potentialOrders.find(
      (potential) => providerIds.has(potential.provider_message_id) || linkedPotentialIds.has(potential.id),
    ) ?? null;
  }, [evidenceLinks, potentialOrders, selectedPacket]);

  const replyPolicy = useWhatsAppReplyPolicy(selectedPacket?.contact_id ?? null, obsRefreshKey);
  const replyBlock = replyPolicy.block;

  const handleSendReply = useCallback(async (template?: WhatsAppReplyTemplate) => {
    const trimmed = template ? template.body : replyText.trim();
    if (!trimmed || !selectedPacket) return;
    if (!whatsappAuthority.has("wa.reply.send")) {
      alert("You do not have permission to send WhatsApp replies.");
      return;
    }
    if (governedContextError) {
      alert(`Governed reply disabled: ${governedContextError}`);
      return;
    }

    // An approved template may be sent after the window closes, but never after an opt-out.
    if (replyBlock && !(template && replyBlock === "WA_SERVICE_WINDOW_CLOSED")) {
      setReplyFeedback({ packetId: selectedPacket.id, tone: "error", message: replyBlockText(replyBlock) });
      return;
    }

    const digits = String(selectedPacket.phone_number ?? "").replace(/\D/g, "");
    if (digits.length < 10) {
      alert("Missing or invalid phone number for this contact.");
      return;
    }

    const packetId = selectedPacket.id;
    // Guard against a late (post-watchdog) resolution clearing a *newer* unsent
    // draft: only clear if the packet is still selected AND the draft still
    // matches the exact text that was actually sent.
    const clearDraftIfStillSelected = () => {
      if (selectedPacketIdRef.current === packetId && replyTextRef.current.trim() === trimmed) {
        setReplyText("");
      }
    };

    const signature = `${selectedPacket.id}:${selectedPacket.contact_id}:${template ? `template:${template.name}:${template.language}` : trimmed}`;
    if (replyIdempotencyRef.current?.signature !== signature) {
      replyIdempotencyRef.current = { signature, key: crypto.randomUUID() };
    }
    const idempotencyKey = replyIdempotencyRef.current.key;
    // Only clear the shared ref if it still points at *this* send's key — a later,
    // still-in-flight watchdog resolution must never clobber a newer resend's key.
    const clearIdempotencyIfUnchanged = () => {
      if (replyIdempotencyRef.current?.key === idempotencyKey) replyIdempotencyRef.current = null;
    };

    const finalizeReplyResult = async (data: unknown, invokeError: { message: string } | null) => {
      if (invokeError) {
        const refusal = await definiteReplyRefusal(invokeError);
        if (refusal) {
          // Nothing was sent or queued, so a corrected retry is a new send.
          clearIdempotencyIfUnchanged();
          setReplyFeedback({ packetId, tone: "error", message: refusal });
          void loadPackets({ silent: true });
          return;
        }
        setReplyFeedback({
          packetId,
          tone: "pending",
          message: `Send status could not be confirmed (${invokeError.message}). Do not resend; delivery is being reconciled.`,
        });
        return;
      }
      const result = data as { success?: boolean; status?: string; error?: string } | null;
      if (result?.success) {
        clearDraftIfStillSelected();
        clearIdempotencyIfUnchanged();
        setReplyFeedback({ packetId, tone: "success", message: "Reply accepted by WhatsApp." });
        void loadPackets({ silent: true });
      } else if (result?.status === "ACCEPTANCE_UNKNOWN" || result?.status === "RECONCILIATION_PENDING") {
        clearDraftIfStillSelected();
        setReplyFeedback({
          packetId,
          tone: "pending",
          message: "Reply submitted; provider acceptance is being reconciled. Do not resend.",
        });
        void loadPackets({ silent: true });
      } else {
        setReplyFeedback({ packetId, tone: "error", message: `Reply was not accepted: ${result?.error ?? "Unknown error"}` });
      }
    };

    setReplySending(true);
    const invokePromise = supabase.functions.invoke("whatsapp-operator-reply", {
      body: {
        packet_id: selectedPacket.id,
        contact_id: selectedPacket.contact_id,
        phone_number: selectedPacket.phone_number,
        message: trimmed,
        idempotency_key: replyIdempotencyRef.current.key,
        potential_order_id: selectedPotentialOrder?.id ?? null,
        ...(template ? { template_name: template.name, template_language: template.language } : {}),
      },
    });

    const watchdogTimeout = Symbol("reply-send-watchdog-timeout");
    let watchdogTimer!: ReturnType<typeof setTimeout>;
    const watchdogPromise = new Promise<typeof watchdogTimeout>((resolve) => {
      watchdogTimer = setTimeout(() => resolve(watchdogTimeout), REPLY_SEND_WATCHDOG_MS);
    });

    try {
      const raced = await Promise.race([invokePromise, watchdogPromise]);
      if (raced === watchdogTimeout) {
        // Stop the spinner and hand the composer back — the draft and idempotency
        // key are preserved so a resend (if the operator chooses) is deduped
        // server-side rather than creating a genuine duplicate message.
        setReplyFeedback({
          packetId,
          tone: "pending",
          message: "PENDING: Do not resend; delivery is being reconciled.",
        });
        void invokePromise.then(
          ({ data, error: invokeError }) => finalizeReplyResult(data, invokeError),
          (err) => {
            setReplyFeedback({
              packetId,
              tone: "pending",
              message: `Send status could not be confirmed (${err instanceof Error ? err.message : "unknown error"}). Do not resend; delivery is being reconciled.`,
            });
          },
        );
        return;
      }
      const { data, error: invokeError } = raced;
      await finalizeReplyResult(data, invokeError);
    } catch (err) {
      console.error("Reply error:", err);
      setReplyFeedback({
        packetId,
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to send reply",
      });
    } finally {
      clearTimeout(watchdogTimer);
      setReplySending(false);
    }
  }, [replyText, selectedPacket, selectedPotentialOrder, loadPackets, replyBlock, whatsappAuthority, governedContextError]);

  const handleClassifyIntent = useCallback(async () => {
    if (!selectedPacket) return;
    const packetId = selectedPacket.id;
    const contactId = selectedPacket.contact_id;
    setClassifyLoading(true);
    setSuggestionsError(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("whatsapp-classify-intent", {
        body: { packet_id: packetId, contact_id: contactId },
      });
      if (selectedPacketIdRef.current !== packetId) return;
      if (invokeError) {
        if (selectedPacketIdRef.current !== packetId) return;
        setSuggestionsError(invokeError.message);
        return;
      }
      const body = data as { success?: boolean; intent?: IntentSuggestion; error?: string } | null;
      if (!body?.success || !body.intent) {
        if (selectedPacketIdRef.current !== packetId) return;
        setSuggestionsError(body?.error ?? "Classification failed");
        return;
      }
      if (selectedPacketIdRef.current !== packetId) return;
      setIntentResult(body.intent);
    } catch (err) {
      if (selectedPacketIdRef.current !== packetId) return;
      setSuggestionsError(err instanceof Error ? err.message : "Classification failed");
    } finally {
      setClassifyLoading(false);
    }
  }, [selectedPacket]);

  const handleSuggestRoute = useCallback(async () => {
    if (!selectedPacket) return;
    const packetId = selectedPacket.id;
    const contactId = selectedPacket.contact_id;
    setRouteLoading(true);
    setSuggestionsError(null);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("whatsapp-route-packet", {
        body: {
          packet_id: packetId,
          contact_id: contactId,
          intent: intentResult ?? undefined,
        },
      });
      if (selectedPacketIdRef.current !== packetId) return;
      if (invokeError) {
        if (selectedPacketIdRef.current !== packetId) return;
        setSuggestionsError(invokeError.message);
        return;
      }
      const body = data as { success?: boolean; decision?: RouteSuggestion; error?: string } | null;
      if (!body?.success || !body.decision) {
        if (selectedPacketIdRef.current !== packetId) return;
        setSuggestionsError(body?.error ?? "Routing suggestion failed");
        return;
      }
      if (selectedPacketIdRef.current !== packetId) return;
      setRouteResult(body.decision);
    } catch (err) {
      if (selectedPacketIdRef.current !== packetId) return;
      setSuggestionsError(err instanceof Error ? err.message : "Routing suggestion failed");
    } finally {
      setRouteLoading(false);
    }
  }, [selectedPacket, intentResult]);

  useEffect(() => {
    void loadPackets();
  }, [loadPackets]);

  const scheduleRealtimeReload = useCallback(() => {
    if (realtimeDebounceRef.current) window.clearTimeout(realtimeDebounceRef.current);
    realtimeDebounceRef.current = window.setTimeout(() => {
      realtimeDebounceRef.current = null;
      void loadPackets({ silent: true });
    }, REALTIME_RELOAD_DEBOUNCE_MS);
  }, [loadPackets]);

  useScopedRealtimeSubscription({
    domain: "whatsapp_packets",
    scope: { type: "global_staff" },
    changes: WHATSAPP_PACKETS_ALL_CHANGES,
    mode: "invalidate",
    snapshot: async (signal) => {
      await loadPackets({ silent: true, signal });
    },
    onAcceptedDelta: () => {
      scheduleRealtimeReload();
    },
    pollingFallbackMs: 30_000,
  });

  const togglePin = useCallback((id: string, e: MouseEvent) => {
    e.stopPropagation();
    setPinnedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const medianLagSecondsFromThreads = useMemo(() => {
    const lags: number[] = [];
    for (const p of packets) {
      const sec = medianResponseLagSeconds(packetThread(p));
      if (sec != null) lags.push(sec);
    }
    if (lags.length === 0) return null;
    lags.sort((a, b) => a - b);
    const mid = Math.floor(lags.length / 2);
    return lags.length % 2 ? lags[mid]! : (lags[mid - 1]! + lags[mid]!) / 2;
  }, [packets]);

  /**
   * Full packet-wide searchable text, independent of sender identity. Covers
   * the complete stitched/message text (not just the truncated list preview)
   * plus a locally decoded intent/product hint, so unknown-sender packets
   * (no name, no known phone) remain discoverable by what was actually said —
   * e.g. searching "invoice" or "baklawa" finds the packet even when the
   * contact name is "Unknown". No new data authority: this only reshapes
   * data already loaded into the bounded packet/message window.
   */
  const packetSearchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of packets) {
      const stitched = packetStitchedPlainText(p.stitched_content);
      const messagesText = packetThread(p).map((m) => m.content ?? "").join(" ");
      const combinedText = `${stitched}\n${messagesText}`;
      const decodedHint = inferLocalIntentFromText(combinedText).label;
      map.set(p.id, `${combinedText}\n${decodedHint}`.toLowerCase());
    }
    return map;
  }, [packets]);

  const filteredPackets = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    return packets.filter((p) => {
      if (deepLinkPacketId && p.id.toLowerCase() === deepLinkPacketId) return true;
      if (!packetMatchesBulkFilters(p, bulkFilters)) return false;
      if (
        !exceptionQueueKeepsPacket({
          exceptionQueueOnly,
          requiresAttention: packetRequiresOperatorAttention(autonomyByPacketId.get(p.id) ?? null),
          messages: packetThread(p),
          historyComplete: messagesBatchWarnings.length === 0,
        })
      ) {
        return false;
      }
      if (unansweredOnly && !packetNeedsReview(packetThread(p))) return false;
      if (!q) return true;
      const preview = operatorInboxPacketPreviewSummary(p).toLowerCase();
      const fullText = packetSearchIndex.get(p.id) ?? "";
      return (
        (p.customer_name ?? "").toLowerCase().includes(q) ||
        (p.phone_number ?? "").toLowerCase().includes(q) ||
        preview.includes(q) ||
        fullText.includes(q)
      );
    });
  }, [packets, filterQuery, unansweredOnly, exceptionQueueOnly, bulkFilters, packetSearchIndex, autonomyByPacketId, deepLinkPacketId, messagesBatchWarnings]);

  const selectedThread = useMemo(() => packetThread(selectedPacket), [selectedPacket]);
  const taskBanner = useMemo(() => conversationBanner(selectedThread), [selectedThread]);
  const customerHistory = useCustomerHistory(selectedPacket?.contact_id, obsRefreshKey);
  // What is shown on screen. Status, health and replies keep using the open entry's own thread.
  const shownThread = useMemo(() => withCustomerHistory(selectedThread, customerHistory), [selectedThread, customerHistory]);
  // A conversation is read from its newest message, so open it there and follow new ones.
  const threadScrollRef = useRef<HTMLDivElement>(null);
  const newestMessageId = shownThread[shownThread.length - 1]?.id;
  useLayoutEffect(() => {
    const el = threadScrollRef.current;
    if (!el) return;
    let lastTop = 0;
    const showNewest = () => {
      el.scrollTop = el.scrollHeight;
      lastTop = el.scrollTop;
    };
    showNewest();
    // Customer photos finish loading after the messages. Follow them until the reader scrolls up. A photo
    // growing the thread is not the reader moving, even when its scroll event arrives late.
    let atNewest = true;
    const trackPosition = () => {
      if (el.scrollTop < lastTop) atNewest = false;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < 40) atNewest = true;
      lastTop = el.scrollTop;
    };
    const followLoadedMedia = () => {
      if (atNewest) showNewest();
    };
    el.addEventListener("scroll", trackPosition);
    el.addEventListener("load", followLoadedMedia, true);
    // The reply area loads after the messages and shortens the thread: stay on the newest one.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(showNewest);
    observer?.observe(el);
    return () => {
      el.removeEventListener("scroll", trackPosition);
      el.removeEventListener("load", followLoadedMedia, true);
      observer?.disconnect();
    };
  }, [selectedPacket?.id, newestMessageId, loading]);
  const needsReviewCount = useMemo(() => packets.filter((p) => packetNeedsReview(packetThread(p))).length, [packets]);
  const activeFilterCount =
    (unansweredOnly ? 1 : 0) +
    (exceptionQueueOnly ? 1 : 0) +
    bulkFilters.healthAnyOf.length +
    bulkFilters.ageAnyOf.length +
    bulkFilters.intentToneAnyOf.length;

  const orderedPackets = useMemo(() => {
    const pinSet = new Set(pinnedIds);
    return [...filteredPackets].sort((a, b) => {
      const ap = pinSet.has(a.id) ? 1 : 0;
      const bp = pinSet.has(b.id) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime();
    });
  }, [filteredPackets, pinnedIds]);

  const [teamOwnerLabels, setTeamOwnerLabels] = useState<ReadonlyMap<string, string>>(() => new Map());
  const staffDirectoryRef = useRef<Map<string, string> | null>(null);
  const ownershipPacketKey = useMemo(
    () => orderedPackets.slice(0, 600).map((p) => p.id).join(","),
    [orderedPackets],
  );
  useEffect(() => {
    if (!ownershipPacketKey) return;
    const run = { cancelled: false };
    void (async () => {
      try {
        const ids = ownershipPacketKey.split(",");
        const [{ ownership, complete }, staff] = await Promise.all([
          fetchPacketOwnership(supabase, ids),
          staffDirectoryRef.current
            ? Promise.resolve(null)
            : fetchWhatsAppStaffDirectory(supabase).catch(() => []),
        ]);
        if (staff) staffDirectoryRef.current = new Map(staff.map((m) => [m.userId, m.displayName]));
        const names = staffDirectoryRef.current ?? new Map<string, string>();
        const labels = buildOwnerLabels({
          packetIds: ids,
          ownership,
          complete,
          meUserId: user?.id ?? null,
          staffNames: names,
        });
        if (!run.cancelled) setTeamOwnerLabels(labels);
      } catch {
        // Ownership could not be read. Drop the previous labels so a stale owner (or a stale "Unassigned") is
        // never shown as current; rows simply omit the owner line until the next successful lookup.
        if (!run.cancelled) setTeamOwnerLabels(new Map());
      }
    })();
    return () => {
      run.cancelled = true;
    };
    // obsRefreshKey changes on every inbox (re)load, so owners are re-read even when the packet ids are unchanged.
  }, [ownershipPacketKey, user?.id, obsRefreshKey]);


  const selectPacketAtIndex = useCallback(
    (index: number) => {
      if (orderedPackets.length === 0) return;
      const clamped = Math.max(0, Math.min(orderedPackets.length - 1, index));
      const p = orderedPackets[clamped];
      if (p) {
        setSelectedPacket(p);
        window.requestAnimationFrame(() => {
          packetListVirtualRef.current?.scrollToIndex(clamped);
        });
      }
    },
    [orderedPackets],
  );

  const moveSelectionBy = useCallback(
    (delta: number) => {
      if (orderedPackets.length === 0) return;
      const cur = selectedPacket ? orderedPackets.findIndex((x) => x.id === selectedPacket.id) : -1;
      const base = cur < 0 ? (delta > 0 ? -1 : 0) : cur;
      selectPacketAtIndex(base + delta);
    },
    [orderedPackets, selectedPacket, selectPacketAtIndex],
  );

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;

      if (e.key === "Escape") {
        if (isTypingSurfaceForEsc(t) && t !== filterInputRef.current) {
          return;
        }
        if (filterQueryRef.current.trim()) {
          e.preventDefault();
          setFilterQuery("");
          return;
        }
        if (insightsAsideExpanded) {
          e.preventDefault();
          setInsightsAsideExpanded(false);
          setInsightsAsideUserCollapsed(true);
        }
        return;
      }

      if (shouldIgnoreGlobalInboxShortcuts(t)) return;

      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        filterInputRef.current?.focus();
        return;
      }
      if ((e.key === "j" || e.key === "J") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        moveSelectionBy(1);
        return;
      }
      if ((e.key === "k" || e.key === "K") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        moveSelectionBy(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moveSelectionBy, insightsAsideExpanded]);

  /** Keep detail pane aligned with the filtered list (drop selection if the thread is hidden by filters). */
  useEffect(() => {
    if (!selectedPacket) return;
    if (deepLinkPacketId && selectedPacket.id.toLowerCase() === deepLinkPacketId) return;
    if (orderedPackets.some((p) => p.id === selectedPacket.id)) return;
    setSelectedPacket(orderedPackets[0] ?? null);
  }, [orderedPackets, selectedPacket, deepLinkPacketId]);

  const onPacketListKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (orderedPackets.length === 0) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
        const cur = selectedPacket ? orderedPackets.findIndex((x) => x.id === selectedPacket.id) : -1;
        let next = cur < 0 ? 0 : cur;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          next = cur < 0 ? 0 : Math.min(orderedPackets.length - 1, cur + 1);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          next = cur <= 0 ? 0 : cur - 1;
        } else if (e.key === "Home") {
          e.preventDefault();
          next = 0;
        } else if (e.key === "End") {
          e.preventDefault();
          next = orderedPackets.length - 1;
        }
        selectPacketAtIndex(next);
      }
    },
    [orderedPackets, selectedPacket, selectPacketAtIndex],
  );

  const highlightInboundMessageId = useMemo(() => {
    return latestUnansweredInbound(selectedThread)?.id ?? null;
  }, [selectedThread]);

  const selectedOperationalEvents = useMemo(() => {
    if (!selectedPacket) return [];
    return normalizeWhatsAppEvents(buildWhatsAppOperationalFeed({ packet: selectedPacket }));
  }, [selectedPacket]);

  const selectedHeaderIntent = useMemo(() => {
    if (!selectedPacket) return null;
    return inferLocalIntentFromText(packetStitchedPlainText(selectedPacket.stitched_content));
  }, [selectedPacket]);

  const hasBulkFilters = useMemo(
    () =>
      bulkFilters.healthAnyOf.length > 0 ||
      bulkFilters.ageAnyOf.length > 0 ||
      bulkFilters.intentToneAnyOf.length > 0,
    [bulkFilters],
  );

  const buildCurrentSavedViewSnapshot = useCallback((): OperatorInboxSavedViewSnapshot => {
    return {
      filterQuery,
      unansweredOnly,
      pinnedIds: [...pinnedIds],
      bulkFilters: {
        healthAnyOf: [...bulkFilters.healthAnyOf],
        ageAnyOf: [...bulkFilters.ageAnyOf],
        intentToneAnyOf: [...bulkFilters.intentToneAnyOf],
      },
      compactMode,
      showObservabilityStrip,
      showAiPreviewPanel,
    };
  }, [
    filterQuery,
    unansweredOnly,
    pinnedIds,
    bulkFilters,
    compactMode,
    showObservabilityStrip,
    showAiPreviewPanel,
  ]);

  const handleSaveCurrentView = useCallback(() => {
    const trimmed = savedViewNameDraft.trim();
    if (!trimmed) return;
    const snap = buildCurrentSavedViewSnapshot();
    setSavedViews((prev) => addSavedView(prev, trimmed, snap));
    setSavedViewNameDraft("");
  }, [savedViewNameDraft, buildCurrentSavedViewSnapshot]);

  const handleApplySavedView = useCallback((view: OperatorInboxSavedView) => {
    const s = view.snapshot;
    setFilterQuery(s.filterQuery);
    setUnansweredOnly(s.unansweredOnly);
    setPinnedIds([...s.pinnedIds]);
    setBulkFilters(normalizePersistedBulkFilters(s.bulkFilters));
    setCompactMode(s.compactMode);
    setShowObservabilityStrip(s.showObservabilityStrip);
    setShowAiPreviewPanel(s.showAiPreviewPanel);
  }, []);

  const handleDeleteSavedView = useCallback((id: string) => {
    setSavedViews((prev) => removeSavedView(prev, id));
  }, []);

  const handleExportVisibleCsv = useCallback(() => {
    const csv = buildVisiblePacketsCsv(orderedPackets);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    downloadOperatorInboxCsv(`operator-inbox-visible-packets-${stamp}.csv`, csv);
  }, [orderedPackets]);

  const handlePacketNoteChange = useCallback((packetId: string, text: string) => {
    setPacketNotes((prev) => ({
      ...prev,
      [packetId]: { text, updatedAt: new Date().toISOString() },
    }));
  }, []);

  const handleClearPacketNote = useCallback((packetId: string) => {
    setPacketNotes((prev) => {
      const next = { ...prev };
      delete next[packetId];
      return next;
    });
  }, []);

  /**
   * On desktop, default the read-only insights aside open (plenty of room). On
   * narrow/mobile, default it COLLAPSED so the governed reply composer — the
   * primary operator action — is immediately visible after selecting a
   * conversation, instead of being pushed off-screen below a tall, non-scrollable
   * insights stack. The user's own expand/collapse choice always wins.
   */
  useEffect(() => {
    if (insightsAsideUserCollapsed) return;
    setInsightsAsideExpanded(!isNarrow);
  }, [selectedPacket?.id, insightsAsideUserCollapsed, isNarrow]);

  useEffect(() => {
    packetListVirtualRef.current?.remeasureAll();
  }, [compactMode]);

  if (loading) {
    return <OperatorInboxLoadingShell />;
  }

  return (
    <div className="flex h-[100dvh] flex-col bg-gray-100" role="main" aria-label="WhatsApp operator inbox">
      <a
        href="#operator-inbox-packet-list"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2"
      >
        Skip to packet list
      </a>
      <a
        href="#operator-inbox-detail-region"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-14 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2 focus:text-sm focus:shadow focus:outline-none focus:ring-2 focus:ring-green-600 focus:ring-offset-2"
      >
        Skip to conversation detail
      </a>
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {selectionAnnouncement}
      </div>
      {/*
        Governance accountability strips are secondary to the primary
        conversation workflow — collapsed by default (progressive disclosure)
        so they never dominate the top of the operator screen, while staying
        one click away for supervisors/audit.
      */}
      <details
        className={cn(
          "border-b border-amber-100 bg-amber-50/60 px-4 py-1.5 text-xs text-amber-900",
          (openedFromQueue || (isNarrow && selectedPacket)) && "hidden",
        )}
      >
        <summary className="cursor-pointer font-medium outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-1">
          Orders and files waiting across the inbox
        </summary>
        <div className="mt-1.5 -mx-4 space-y-0">
          <Wa1PotentialOrderQueueStrip />
          <Wa3ClarificationQueueStrip />
          <Wa4EvidenceQueueStrip />
        </div>
      </details>
      {showObservabilityStrip && !openedFromQueue ? (
        <OperatorInboxObservabilityPanel
          snapshot={observability.snapshot}
          loading={observability.loading}
          medianLagSecondsFromThreads={medianLagSecondsFromThreads}
        />
      ) : null}
      <div className={cn("relative z-0 flex min-h-0 flex-1 isolate", isNarrow ? "flex-col" : "flex-row")}>
        {/*
          Narrow/mobile: list -> conversation flow. Once a packet is selected the
          list is not rendered at all (not merely height-capped) so the operator
          never scrolls through a stacked three-zone page — selecting a
          conversation prioritizes the thread, with an explicit Back to inbox
          action below. Desktop/tablet keeps both zones visible side by side.
        */}
        {!openedFromQueue && (!isNarrow || !selectedPacket) ? (
        <div
          className={cn(
            "flex min-h-0 flex-col overflow-hidden border-gray-300 bg-white lg:border-r",
            isNarrow ? "w-full flex-1" : "w-full max-w-none lg:max-w-md",
          )}
        >
          <div
            className="sticky top-0 z-20 border-b border-gray-200 bg-white/95 p-4 shadow-sm supports-[backdrop-filter]:backdrop-blur-sm"
            id="operator-inbox-filter-panel"
            data-operator-inbox-interactive
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-gray-900" id="operator-inbox-heading">
                WhatsApp Inbox
              </h2>
              {needsReviewCount > 0 ? (
                <span
                  className="rounded-full bg-green-600 px-2.5 py-0.5 text-xs font-semibold text-white"
                  data-operator-inbox-needs-review-count
                  title="Customer messages with no reply yet"
                >
                  {needsReviewCount} need review
                </span>
              ) : null}
            </div>
            <p className="text-sm text-gray-500" aria-describedby="operator-inbox-heading">
              {orderedPackets.length} shown · {packets.length} loaded (open)
              {pinnedIds.length > 0 ? ` · ${pinnedIds.length} pinned` : ""}
              {hasMorePackets ? " · more available" : ""}
            </p>
            <div className="mt-2">
              <Input
                ref={filterInputRef}
                type="search"
                placeholder="Search name, phone, message text, product…"
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                className="h-9 text-sm"
                aria-label="Filter packets by name, phone, message text, or decoded product/order hint — finds unknown-sender packets too"
                autoComplete="off"
              />
            </div>
            <details
              data-operator-inbox-filters
              className="group mt-2 rounded-md border border-gray-200 bg-gray-50/80 text-xs text-gray-700"
            >
              <summary className="cursor-pointer select-none px-2 py-1.5 text-xs font-semibold text-gray-800 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                Filters, saved views &amp; export
                {activeFilterCount > 0 ? <span className="ml-1.5 rounded-full bg-green-100 px-1.5 text-[10px] text-green-900">{activeFilterCount} on</span> : null}
              </summary>
              <div className="max-h-[45dvh] space-y-2 overflow-y-auto border-t border-gray-200 p-2">
                <div className="flex justify-end">
              <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="shrink-0 focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2"
                    onClick={handleExportVisibleCsv}
                    disabled={orderedPackets.length === 0}
                    aria-label="Download currently visible packet list as CSV"
                  >
                    <Download className="mr-1.5 h-4 w-4" aria-hidden />
                    Export CSV
                  </Button>
                </div>
            <details className="mt-2 rounded-md border border-gray-200 bg-gray-50/90 p-2 text-[11px] text-gray-700">
              <summary className="cursor-pointer font-medium text-gray-800 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                Keyboard and export help
              </summary>
              <ul className="mt-2 list-inside list-disc space-y-1 pl-1 text-gray-600">
                <li>
                  <kbd className="rounded border bg-white px-1">/</kbd> moves focus to packet search (when not typing in a field).
                </li>
                <li>
                  <kbd className="rounded border bg-white px-1">Esc</kbd> clears a non-empty search first; if search is empty and insights are open, it collapses insights. Skips reply and local-note fields, but still works from the packet search box.
                </li>
                <li>
                  <kbd className="rounded border bg-white px-1">j</kbd> and <kbd className="rounded border bg-white px-1">k</kbd> move the selected packet up and down the visible list.
                </li>
                <li>Arrow keys, Home, and End navigate when the packet list has keyboard focus.</li>
                <li>Export CSV downloads only the rows currently visible after filters, using data already loaded in this browser.</li>
                <li>
                  You can open this screen from <span className="font-mono">/admin/operator-inbox</span> or the alias{" "}
                  <span className="font-mono">/admin/whatsapp</span> — same page, no extra data load.
                </li>
              </ul>
            </details>
            <div className="mt-3 space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="operator-inbox-unanswered-only"
                  checked={unansweredOnly}
                  onCheckedChange={(v) => setUnansweredOnly(v === true)}
                />
                <label htmlFor="operator-inbox-unanswered-only" className="text-xs text-gray-600">
                  Unanswered only (last message inbound)
                </label>
              </div>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="operator-inbox-exception-queue"
                  checked={exceptionQueueOnly}
                  onCheckedChange={(v) => setExceptionQueueOnly(v === true)}
                />
                <label htmlFor="operator-inbox-exception-queue" className="text-xs text-gray-600">
                  Exception queue (hide auto-success orders Core already progressed)
                </label>
              </div>

              <div className="space-y-2 rounded-md border border-gray-100 bg-gray-50/80 p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Display (local only)</p>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="operator-inbox-compact"
                      checked={compactMode}
                      onCheckedChange={(v) => setCompactMode(v === true)}
                    />
                    <label htmlFor="operator-inbox-compact" className="text-xs text-gray-600">
                      Compact packet list
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="operator-inbox-show-obs"
                      checked={showObservabilityStrip}
                      onCheckedChange={(v) => setShowObservabilityStrip(v === true)}
                    />
                    <label htmlFor="operator-inbox-show-obs" className="text-xs text-gray-600">
                      Show analytics / observability strip
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <Checkbox
                      id="operator-inbox-show-ai"
                      checked={showAiPreviewPanel}
                      onCheckedChange={(v) => setShowAiPreviewPanel(v === true)}
                    />
                    <label htmlFor="operator-inbox-show-ai" className="text-xs text-gray-600">
                      Show local AI preview panel
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-md border border-indigo-100 bg-indigo-50/50 p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-indigo-800">
                  Saved views (this browser only)
                </p>
                <p className="text-[10px] text-indigo-900/80">
                  Saves search, unanswered toggle, pins, bulk filters, and display toggles. Nothing is written to the
                  server.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1">
                    <label htmlFor="operator-inbox-save-view-name" className="sr-only">
                      Name for saved view
                    </label>
                    <Input
                      id="operator-inbox-save-view-name"
                      value={savedViewNameDraft}
                      onChange={(e) => setSavedViewNameDraft(e.target.value)}
                      placeholder="e.g. Unanswered + stale"
                      className="h-9 text-sm"
                      autoComplete="off"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="shrink-0 focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
                    onClick={handleSaveCurrentView}
                    disabled={!savedViewNameDraft.trim()}
                    aria-label="Save current inbox filters as a named view"
                  >
                    Save current
                  </Button>
                </div>
                {savedViews.length > 0 ? (
                  <ul className="max-h-40 space-y-1.5 overflow-y-auto border-t border-indigo-100 pt-2">
                    {savedViews.map((v) => (
                      <li
                        key={v.id}
                        className="flex items-center gap-1 rounded bg-white/80 px-2 py-1 text-xs text-indigo-950"
                      >
                        <span className="min-w-0 flex-1 truncate font-medium" title={v.name}>
                          {v.name}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 shrink-0 px-2 text-[10px] focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1"
                          onClick={() => handleApplySavedView(v)}
                          aria-label={`Apply saved view ${v.name}`}
                        >
                          Apply
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 shrink-0 px-2 text-[10px] text-red-700 focus-visible:ring-2 focus-visible:ring-red-600 focus-visible:ring-offset-1"
                          onClick={() => handleDeleteSavedView(v.id)}
                          aria-label={`Delete saved view ${v.name}`}
                        >
                          Delete
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[10px] text-indigo-800/80">No saved views yet.</p>
                )}
              </div>

              <div className="space-y-2 rounded-md border border-gray-100 bg-gray-50/80 p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Bulk filters (local)</p>
                <div className="space-y-1.5">
                  <p className="text-[10px] text-gray-500">Health</p>
                  <ToggleGroup
                    type="multiple"
                    className="flex flex-wrap justify-start gap-1"
                    value={bulkFilters.healthAnyOf}
                    onValueChange={(v) =>
                      setBulkFilters((prev) => ({ ...prev, healthAnyOf: v as PacketHealth[] }))
                    }
                    aria-label="Filter by packet health"
                  >
                    {(
                      [
                        ["healthy", "OK"],
                        ["needs_reply", "Reply"],
                        ["stale_open", "Stale"],
                        ["operator_issue", "Fail"],
                      ] as const
                    ).map(([val, label]) => (
                      <ToggleGroupItem
                        key={val}
                        value={val}
                        className="h-7 px-2 text-[10px]"
                        aria-label={`${label} packet health filter`}
                      >
                        {label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] text-gray-500">Age</p>
                  <ToggleGroup
                    type="multiple"
                    className="flex flex-wrap justify-start gap-1"
                    value={bulkFilters.ageAnyOf}
                    onValueChange={(v) =>
                      setBulkFilters((prev) => ({ ...prev, ageAnyOf: v as PacketAgeBucket[] }))
                    }
                    aria-label="Filter by last activity age"
                  >
                    {(["fresh", "active", "aging", "stale"] as const).map((val) => {
                      const m = packetSlaUiMeta(val);
                      return (
                        <ToggleGroupItem
                          key={val}
                          value={val}
                          className="h-7 px-2 text-[10px]"
                          title={`${m.title}: ${m.range} since last activity`}
                          aria-label={`${m.title} age filter, ${m.range} since last activity`}
                        >
                          {m.title}
                        </ToggleGroupItem>
                      );
                    })}
                  </ToggleGroup>
                </div>
                <div className="space-y-1.5">
                  <p className="text-[10px] text-gray-500">Intent (keywords)</p>
                  <ToggleGroup
                    type="multiple"
                    className="flex flex-wrap justify-start gap-1"
                    value={bulkFilters.intentToneAnyOf}
                    onValueChange={(v) =>
                      setBulkFilters((prev) => ({ ...prev, intentToneAnyOf: v as LocalIntentTone[] }))
                    }
                    aria-label="Filter by local intent tone"
                  >
                    {(
                      [
                        ["slate", "Gen"],
                        ["blue", "Log"],
                        ["violet", "Bill"],
                        ["emerald", "Price"],
                        ["rose", "Sup"],
                        ["amber", "Urg"],
                      ] as const
                    ).map(([val, label]) => (
                      <ToggleGroupItem
                        key={val}
                        value={val}
                        className="h-7 px-2 text-[10px]"
                        aria-label={`${label} local intent tone filter`}
                      >
                        {label}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                </div>
                {(bulkFilters.healthAnyOf.length > 0 ||
                  bulkFilters.ageAnyOf.length > 0 ||
                  bulkFilters.intentToneAnyOf.length > 0) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[10px] text-gray-600"
                    onClick={() => setBulkFilters({ ...EMPTY_INBOX_BULK_FILTERS })}
                  >
                    Clear bulk filters
                  </Button>
                )}
              </div>
            </div>
              </div>
            </details>
            {isRefreshing ? (
              <p className="mt-1 text-xs text-green-700" role="status">
                Syncing list…
              </p>
            ) : null}
          </div>

          {error ? (
            <div className="border-b border-red-200 bg-red-50 p-4" role="alert">
              <p className="text-sm font-medium text-red-800">Could not load inbox</p>
              <p className="mt-1 text-sm text-red-700">{error}</p>
              <button
                type="button"
                className="mt-3 min-h-11 rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white outline-none hover:bg-red-700 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2"
                onClick={() => void loadPackets()}
              >
                Retry
              </button>
            </div>
          ) : null}

          {!error && messagesBatchWarnings.length > 0 ? (
            <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-950" role="status">
              <p className="font-medium text-amber-900">Some message history loaded partially</p>
              <ul className="mt-1 list-inside list-disc text-amber-900/90">
                {messagesBatchWarnings.map((w, idx) => (
                  <li key={`${idx}-${w.slice(0, 80)}`}>{w}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {!error && packets.length === 0 ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center text-gray-500"
              role="status"
            >
              <MessageCircle className="h-14 w-14 opacity-40" aria-hidden />
              <div>
                <p className="text-base font-semibold text-gray-800">Inbox is clear</p>
                <p className="mt-2 max-w-sm text-sm leading-relaxed">
                  There are no open stitched packets right now. When customers message and the stitcher groups their
                  fragments, threads will appear here automatically.
                </p>
              </div>
              <p className="max-w-sm text-xs text-gray-500">
                If you expected traffic, confirm realtime is connected (no errors above) and that packets are still
                marked <span className="font-medium">open</span> in the database.
              </p>
            </div>
          ) : null}

          {!error && packets.length > 0 && orderedPackets.length === 0 ? (
            <div
              className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-gray-600"
              role="status"
            >
              {unansweredOnly && !filterQuery.trim() && !hasBulkFilters ? (
                <>
                  <p className="text-sm font-semibold text-gray-800">No unanswered packets right now</p>
                  <p className="max-w-xs text-xs text-gray-500">
                    Every loaded thread already has an outbound after the latest inbound, or has no inbound yet.
                    Turn off “Unanswered only” to see all open packets.
                  </p>
                </>
              ) : filterQuery.trim() && !hasBulkFilters && !unansweredOnly ? (
                <>
                  <p className="text-sm font-semibold text-gray-800">No search results</p>
                  <p className="max-w-xs text-xs text-gray-500">
                    Nothing in the loaded list matches <span className="font-medium text-gray-700">“{filterQuery}”</span>{" "}
                    for name, phone, or preview text. Try a shorter query or clear the filter.
                  </p>
                </>
              ) : filterQuery.trim() || unansweredOnly || hasBulkFilters ? (
                <>
                  <p className="text-sm font-semibold text-gray-800">No packets match these filters</p>
                  <p className="max-w-xs text-xs text-gray-500">
                    Combine search, unanswered-only, and bulk filters narrows the list. Pinned packets still obey search
                    and bulk rules. Adjust or reset below.
                  </p>
                </>
              ) : (
                <>
                  <p className="text-sm font-semibold text-gray-800">No packets to show</p>
                  <p className="max-w-xs text-xs text-gray-500">Try changing filters or wait for new open packets.</p>
                </>
              )}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFilterQuery("");
                  setUnansweredOnly(false);
                  setBulkFilters({ ...EMPTY_INBOX_BULK_FILTERS });
                }}
              >
                Reset all filters
              </Button>
            </div>
          ) : null}

          {!error && packets.length > 0 && orderedPackets.length > 0 ? (
            <div
              id="operator-inbox-packet-list"
              ref={listScrollRef}
              tabIndex={0}
              role="listbox"
              aria-label="Open WhatsApp packets"
              aria-multiselectable={false}
              aria-activedescendant={selectedPacket ? `packet-row-${selectedPacket.id}` : undefined}
              onKeyDown={onPacketListKeyDown}
              className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2"
              aria-controls="operator-inbox-detail-region"
            >
              <OperatorInboxVirtualizedPacketList
                ref={packetListVirtualRef}
                scrollRef={listScrollRef}
                orderedPackets={orderedPackets}
                selectedPacketId={selectedPacket?.id ?? null}
                pinnedIds={pinnedIds}
                onSelect={setSelectedPacket}
                onPin={togglePin}
                compact={compactMode}
                teamOwnerLabels={teamOwnerLabels}
              />
            </div>
          ) : null}

          {!error && hasMorePackets ? (
            <div className="shrink-0 border-t border-gray-200 bg-white p-3 text-center">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadMorePackets()}
                disabled={loadingMorePackets}
                aria-busy={loadingMorePackets}
                aria-label="Load older open conversations"
              >
                {loadingMorePackets ? "Loading more…" : "Load more conversations"}
              </Button>
              {loadMoreError ? (
                <p className="mt-2 text-xs text-red-600" role="alert">
                  {loadMoreError}{" "}
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2"
                    onClick={() => void loadMorePackets()}
                  >
                    Retry
                  </button>
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-gray-500">
                  Showing the {packets.length} most recent open conversations. Older conversations are not loaded yet.
                </p>
              )}
            </div>
          ) : null}
        </div>
        ) : null}

        {selectedPacket ? (
          <div
            id="operator-inbox-detail-region"
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-white lg:min-h-0"
            role="region"
            aria-label="Selected WhatsApp conversation"
            tabIndex={-1}
          >
            <div className="sticky top-0 z-20 shrink-0 max-h-[min(42dvh,22rem)] overflow-y-auto overscroll-y-contain border-b border-gray-200 bg-white/95 shadow-sm backdrop-blur-sm supports-[backdrop-filter]:backdrop-blur-sm lg:max-h-none">
              <OperatorInboxRefreshingBanner isRefreshing={isRefreshing} refreshError={refreshError} />
              <div className="border-t border-green-100 bg-green-50 px-4 py-2">
                {isNarrow && !openedFromQueue ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-operator-inbox-back-to-list
                    className="mb-1 -ml-2 h-10 px-2 text-gray-800 lg:hidden"
                    onClick={() => {
                      // Real list -> conversation back navigation: unmount the
                      // conversation and remount the (now full-height) list, do
                      // not merely scroll within a stacked page.
                      setSelectedPacket(null);
                      window.setTimeout(() => listScrollRef.current?.focus(), 50);
                    }}
                  >
                    <ArrowLeft className="mr-1 h-4 w-4 shrink-0" aria-hidden />
                    Back to inbox
                  </Button>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h3 className="text-base font-bold text-gray-900">{conversationTitle(selectedPacket)}</h3>
                  <p
                    className="text-sm text-gray-700"
                    title="Company or profile name comes from whatsapp_contacts only (no order join in this view)."
                  >
                    WhatsApp: {selectedPacket.phone_number}
                  </p>
                  {taskBanner ? (
                    <div
                      className={cn(
                        "flex flex-wrap items-center gap-x-1.5 rounded-md px-2 py-0.5 text-xs font-semibold",
                        replyBlock ? "bg-amber-100 text-amber-950" : "bg-green-600 text-white",
                      )}
                      role="status"
                      data-operator-inbox-task-banner
                    >
                      <span>{replyBlock ? "Customer is waiting" : taskBanner.title}</span>
                      <span aria-hidden>·</span>
                      <span>
                        {replyBlock === "WA_SERVICE_WINDOW_CLOSED"
                          ? "Call them or send a template"
                          : replyBlock
                            ? "Replies are off"
                            : taskBanner.nextAction}
                      </span>
                    </div>
                  ) : null}
                  {taskBanner ? null : (
                    <p className="text-sm font-medium text-gray-800" data-operator-inbox-plain-state>
                      {packetPlainStatus(selectedThread).label}
                    </p>
                  )}
                  <div className="ml-auto flex flex-wrap items-center gap-2">
                    {selectedHeaderIntent ? (
                      <OperatorInboxIntentDot tone={selectedHeaderIntent.tone} label={selectedHeaderIntent.label} />
                    ) : null}
                    <OperatorInboxPacketHealthBadge
                      health={inferPacketHealth(selectedPacket.last_message_at, selectedThread)}
                    />
                  </div>
                </div>
                {/* Hidden on phones: opened, it left too little room to type. */}
                <details className="mt-1 text-xs text-gray-600 max-lg:hidden" data-operator-inbox-diagnostics>
                  <summary className="cursor-pointer font-medium text-gray-700 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                    Technical details
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    {selectedPacket.wa_contact_id ? (
                      <p className="text-gray-500">WA id: {selectedPacket.wa_contact_id}</p>
                    ) : null}
                    <OperatorInboxPacketBadges
                      packetStatus={selectedPacket.status}
                      fragmentCount={selectedPacket.fragment_count}
                      messages={selectedThread}
                    />
                  </div>
                </details>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
              {/* On a phone the open tools take the conversation's place, instead of sharing a strip below it. */}
              <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col border-gray-200 lg:border-r", showOrderTools && insightsAsideExpanded && "max-lg:hidden")}>
                <details
                  data-operator-inbox-edge-suggestions
                  className="shrink-0 border-b border-gray-200 bg-white px-4 py-2"
                  open={Boolean(intentResult || routeResult || suggestionsError)}
                >
                  <summary className="cursor-pointer text-xs font-semibold text-gray-700 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                    Ask AI what this is about
                  </summary>
                  <p className="mb-2 mt-2 text-xs font-medium text-gray-500">
                    These are suggestions only. Nothing is saved or sent.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleClassifyIntent()}
                      disabled={classifyLoading || routeLoading}
                      aria-busy={classifyLoading}
                      aria-label={classifyLoading ? "Checking the message, please wait" : "Suggest what the message is about"}
                      className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 outline-none hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2"
                    >
                      {classifyLoading ? "Checking…" : "Suggest topic"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSuggestRoute()}
                      disabled={classifyLoading || routeLoading}
                      aria-busy={routeLoading}
                      aria-label={routeLoading ? "Choosing a team, please wait" : "Suggest which team should handle this"}
                      className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 outline-none hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2"
                    >
                      {routeLoading ? "Checking…" : "Suggest team"}
                    </button>
                  </div>
                  {suggestionsError ? (
                    <p className="mt-2 text-sm text-red-600" role="alert">
                      {suggestionsError}
                    </p>
                  ) : null}
                  {intentResult ? (
                    <div className="mt-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
                      <p className="font-semibold text-gray-900">Suggested topic</p>
                      <p className="mt-1">
                        <span className="text-gray-500">Type:</span> {intentResult.intent_type}
                      </p>
                      <p>
                        <span className="text-gray-500">Confidence:</span> {intentResult.confidence}
                      </p>
                      {intentResult.keywords?.length > 0 ? (
                        <p>
                          <span className="text-gray-500">Keywords:</span> {intentResult.keywords.join(", ")}
                        </p>
                      ) : null}
                      <details className="mt-1 text-xs text-gray-600">
                        <summary className="cursor-pointer text-gray-500">Technical details</summary>
                        <span className="text-gray-500">Metadata:</span>{" "}
                        {JSON.stringify(intentResult.metadata ?? {})}
                      </details>
                    </div>
                  ) : null}
                  {routeResult ? (
                    <div className="mt-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
                      <p className="font-semibold text-gray-900">Suggested team</p>
                      <p className="mt-1">
                        <span className="text-gray-500">Team:</span> {routeResult.assigned_to_team}
                      </p>
                      <p>
                        <span className="text-gray-500">Priority:</span> {routeResult.priority}
                      </p>
                      <p>
                        <span className="text-gray-500">Action:</span> {routeResult.action}
                      </p>
                      <p>
                        <span className="text-gray-500">Reason:</span> {routeResult.reason}
                      </p>
                      <details className="mt-1 text-xs text-gray-600">
                        <summary className="cursor-pointer text-gray-500">Technical details</summary>
                        <span className="text-gray-500">Metadata:</span>{" "}
                        {JSON.stringify(routeResult.metadata ?? {})}
                      </details>
                    </div>
                  ) : null}
                </details>

                <div
                  ref={threadScrollRef}
                  data-operator-inbox-thread
                  className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-y-contain scroll-pt-2 scroll-pb-3 p-4"
                >
                  {shownThread.length > 0 ? (
                    groupMessagesByDayWithGapMarkers(shownThread).map((group) => (
                      <div key={group.dayKey}>
                        <p className="mb-3 text-center text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                          {group.dayLabel}
                        </p>
                        <div className="space-y-3">
                          {group.items.map(({ message: msg, showGap }) => (
                            <div key={msg.id}>
                              {showGap ? (
                                <div className="flex justify-center py-2" role="separator">
                                  <span className="rounded-full bg-gray-100 px-3 py-0.5 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                                    Long gap
                                  </span>
                                </div>
                              ) : null}
                              <div
                                className={`flex ${msg.direction === "inbound" ? "justify-start" : "justify-end"}`}
                              >
                                <div
                                  className={cn(
                                    "max-w-[min(100%,20rem)] rounded-lg px-4 py-2",
                                    msg.direction === "inbound"
                                      ? "bg-gray-200 text-gray-900"
                                      : msg.reply?.state === "failed" || msg.reply?.state === "not_sent"
                                        ? "bg-red-700 text-white"
                                        : "bg-green-500 text-white",
                                    msg.id === highlightInboundMessageId &&
                                      msg.direction === "inbound" &&
                                      "ring-2 ring-amber-400 ring-offset-2 ring-offset-gray-100",
                                  )}
                                >
                                  <div className="mb-1 flex flex-wrap gap-1">
                                    {/* Direction is conveyed by bubble side/colour; keep it for assistive tech. */}
                                    <span className="sr-only">{msg.direction}</span>
                                    {msg.reply ? (
                                      <span
                                        className="inline-flex h-5 items-center rounded border border-white/40 px-1.5 text-[10px] font-medium"
                                        data-reply-state={msg.reply.state}
                                        title={msg.reply.stateAt ? new Date(msg.reply.stateAt).toLocaleString() : undefined}
                                      >
                                        {msg.reply.automatic ? "Automatic · " : ""}
                                        {replyStateLabel(msg.reply.state)}
                                      </span>
                                    ) : msg.status ? (
                                      <Badge
                                        variant="outline"
                                        className={`h-5 px-1.5 text-[10px] font-normal ${
                                          msg.direction === "outbound" ? "border-white/40 text-white" : ""
                                        }`}
                                      >
                                        {msg.status}
                                      </Badge>
                                    ) : null}
                                    {(() => {
                                      const evidence = findEvidenceForMessage(
                                        evidenceLinks,
                                        msg.provider_message_id,
                                      );
                                      const mediaStatus = deriveMessageMediaStatus(evidence);
                                      if (mediaStatus !== "none") {
                                        const mediaBadgeMeta: Record<
                                          Exclude<typeof mediaStatus, "none">,
                                          { label: string; className: string }
                                        > = {
                                          available: { label: "Media available", className: "border-emerald-400/60 bg-emerald-500/10 text-emerald-800" },
                                          processing: { label: "Media processing", className: "border-amber-400/60 bg-amber-500/10 text-amber-800" },
                                          failed: { label: "Media failed", className: "border-red-400/60 bg-red-500/10 text-red-800" },
                                          unreadable: { label: "AI could not read it", className: "border-red-400/60 bg-red-500/10 text-red-800" },
                                        };
                                        // A file still "processing" half an hour later did not download; say so instead of waiting forever.
                                        const stuck =
                                          mediaStatus === "processing" &&
                                          Date.now() - new Date(msg.created_at ?? "").getTime() > 30 * 60 * 1000;
                                        const meta = mediaBadgeMeta[mediaStatus];
                                        const label = stuck ? "File did not open" : meta.label;
                                        const className = stuck ? mediaBadgeMeta.failed.className : meta.className;
                                        return (
                                          <span
                                            className={`inline-flex h-5 items-center gap-1 rounded border px-1 text-[10px] font-medium ${className} ${msg.direction === "outbound" ? "bg-white/20 text-white" : ""}`}
                                            title={`Packet-scoped media status: ${label} (${evidence?.media_count ?? 0} item${(evidence?.media_count ?? 0) === 1 ? "" : "s"})`}
                                            data-media-status={mediaStatus}
                                          >
                                            <Paperclip className="h-3 w-3" aria-hidden />
                                            {label}
                                          </span>
                                        );
                                      }
                                      if (messageHasAttachmentHint(msg)) {
                                        return (
                                          <span
                                            className="inline-flex h-5 items-center rounded border border-dashed border-current/40 px-1 text-[10px] opacity-90"
                                            title="Possible attachment or media (heuristic — governed evidence not yet available)"
                                          >
                                            <Paperclip className="h-3 w-3" aria-hidden />
                                            <span className="sr-only">Attachment hint</span>
                                          </span>
                                        );
                                      }
                                      return null;
                                    })()}
                                  </div>
                                  {msg.direction === "inbound" && msg.provider_message_id && /image|document|audio|video/i.test(msg.message_type ?? "") ? (
                                    <OperatorInboxAttachment
                                      providerMessageId={msg.provider_message_id}
                                      processingState={findEvidenceForMessage(evidenceLinks, msg.provider_message_id)?.processing_state}
                                    />
                                  ) : null}
                                  <p className="whitespace-pre-wrap text-sm">{msg.content ?? ""}</p>
                                  {msg.reply?.reason ? <p className="mt-1 text-xs">{msg.reply.reason}</p> : null}
                                  <p className="mt-1 text-xs opacity-70">
                                    {msg.created_at ? new Date(msg.created_at).toLocaleString() : ""}
                                    {!msg.reply && (msg.provider ? ` · ${msg.provider}` : "")}
                                    {msg.packet_sequence != null ? ` · #${msg.packet_sequence}` : ""}
                                  </p>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  ) : (
                    <p className="text-center text-gray-500" role="status">
                      No messages in this conversation
                    </p>
                  )}
                </div>

                <div
                  data-operator-inbox-reply-composer
                  className="sticky bottom-0 z-10 shrink-0 border-t border-gray-200 bg-gray-50 p-3 lg:p-4"
                >
                  {governedContextError ? (
                    <div className="mb-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-950" role="alert">
                      Replies are off because this conversation did not load fully. Refresh and try again. ({governedContextError})
                    </div>
                  ) : null}
                  <OperatorInboxReplyPolicyNotice
                    key={selectedPacket.contact_id}
                    policy={replyPolicy.policy}
                    block={replyBlock}
                    canOptOut={whatsappAuthority.has("wa.reply.send")}
                    canOptIn={whatsappAuthority.has("wa.disclosure.authorize")}
                    onChanged={replyPolicy.setPolicy}
                  />
                  {replyBlock === "WA_SERVICE_WINDOW_CLOSED" && !governedContextError && whatsappAuthority.has("wa.reply.send") ? (
                    <OperatorInboxTemplateReply
                      sending={replySending}
                      onSend={(template) => { void handleSendReply(template); }}
                    />
                  ) : null}
                  {selectedPotentialOrder ? (
                    <div className="mb-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                      <p className="font-semibold">Next step: {potentialOrderNextStep(selectedPotentialOrder.next_action)}</p>
                      <p>
                        {selectedPotentialOrder.owner_id ? "Assigned" : "Nobody is assigned"}
                        {selectedPotentialOrder.next_action_due_at
                          ? ` · due ${shortDateTime(selectedPotentialOrder.next_action_due_at)}`
                          : " · no due time"}
                      </p>
                    </div>
                  ) : null}
                  {!replyBlock && !governedContextError && whatsappAuthority.has("wa.reply.send") ? (
                    <button
                      type="button"
                      className="mb-2 min-h-9 text-xs font-semibold text-green-800 underline underline-offset-2"
                      onClick={() => { setReplyText((draft) => withRequestFormMessage(draft, window.location.origin)); }}
                    >
                      New customer? Add the request form link
                    </button>
                  ) : null}
                  <div className={cn("flex gap-2", replyBlock === "WA_SERVICE_WINDOW_CLOSED" && !governedContextError && "hidden")}>
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !replySending) {
                          e.preventDefault();
                          void handleSendReply();
                        }
                      }}
                      placeholder={governedContextError
                        ? "Replies are off until the conversation loads"
                        : replyBlock
                          ? "Replies are off for this customer right now"
                        : whatsappAuthority.has("wa.reply.send")
                          ? "Type a reply…"
                          : "You do not have permission to reply"}
                      disabled={replySending || Boolean(replyBlock) || Boolean(governedContextError) || !whatsappAuthority.has("wa.reply.send")}
                      aria-label="Operator reply message draft"
                      className="min-w-0 flex-1 rounded-full border border-gray-300 bg-white px-4 py-2 focus:border-green-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2 disabled:bg-gray-100"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSendReply()}
                      disabled={replySending || Boolean(replyBlock) || Boolean(governedContextError) || !replyText.trim() || !whatsappAuthority.has("wa.reply.send")}
                      aria-label="Send WhatsApp reply"
                      className="rounded-full bg-green-500 px-6 py-2 font-medium text-white transition hover:bg-green-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-700 focus-visible:ring-offset-2 disabled:bg-gray-300"
                    >
                      {replySending ? "Sending..." : "Send"}
                    </button>
                  </div>
                  {replyFeedback && replyFeedback.packetId === selectedPacket?.id ? (
                    <p
                      role="status"
                      className={cn(
                        "mt-2 rounded-md border px-3 py-2 text-xs font-medium",
                        replyFeedback.tone === "success" && "border-emerald-200 bg-emerald-50 text-emerald-900",
                        replyFeedback.tone === "pending" && "border-amber-200 bg-amber-50 text-amber-950",
                        replyFeedback.tone === "error" && "border-red-200 bg-red-50 text-red-900",
                      )}
                    >
                      {replyFeedback.message}
                    </p>
                  ) : null}
                </div>
              </div>

              {!showOrderTools ? (
                <div className="w-full shrink-0 border-t border-slate-200 bg-slate-100/90 px-3 py-2 lg:w-80 lg:self-start lg:border-l lg:border-t-0" data-operator-inbox-order-tools-closed>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 w-full text-xs font-medium text-slate-800"
                    onClick={() => {
                      setOrderToolsOpened(true);
                    }}
                  >
                    Customer, tasks and order
                  </Button>
                </div>
              ) : !insightsAsideExpanded ? (
                <div className="w-full shrink-0 border-t border-slate-200 bg-slate-100/90 px-3 py-2 lg:w-80 lg:self-start lg:border-l lg:border-t-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 w-full text-xs font-medium text-slate-800"
                    onClick={() => {
                      setInsightsAsideUserCollapsed(false);
                      setInsightsAsideExpanded(true);
                    }}
                  >
                    Customer, tasks and order
                  </Button>
                </div>
              ) : (
                <aside
                  data-operator-inbox-local-insights
                  tabIndex={-1}
                  className="min-h-0 w-full flex-1 overflow-y-auto overscroll-y-contain border-t border-gray-200 bg-slate-50/60 p-4 outline-none lg:sticky lg:top-0 lg:z-10 lg:max-h-[min(100dvh,100%)] lg:w-[26rem] lg:flex-none lg:self-start lg:overflow-y-auto lg:overscroll-y-contain lg:border-l lg:border-t-0"
                >
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">Customer, tasks and order</h3>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-9 shrink-0 px-2 text-xs text-slate-700"
                      onClick={() => {
                        setInsightsAsideExpanded(false);
                        setInsightsAsideUserCollapsed(true);
                      }}
                    >
                      {isNarrow ? "Back to chat" : "Hide"}
                    </Button>
                  </div>
                  <div className="space-y-4">
                    {/*
                      Actionable extracted state first (client/product/quantity/
                      draft), per the Order Intelligence contract. Confidence,
                      provenance, and other diagnostic panels are progressively
                      disclosed below via <details> so they never block reading
                      or replying.
                    */}
                    <OperatorInboxMessageWork state={productResolutionState} requestKey={productResolutionRequestKey} />
                    <div data-case-step="order" className="space-y-4">
                    <OperatorInboxDraftOrderPanel
                      aiLineCount={aiReadLineCount}
                      state={
                        salesOrderDraftHook.extracted
                          ? { status: "ready", requestKey: salesOrderDraftHook.extracted.extractionRequestKey, draft: salesOrderDraftHook.extracted }
                          : draftOrderExtractionState
                      }
                      onAddLine={
                        salesOrderDraftHook.canAddLines && whatsappAuthority.has("wa.draft.manage")
                          ? (line) => {
                              setAddedLines((current) => ({
                                packetId: selectedPacket.id,
                                lines: [...(current?.packetId === selectedPacket.id ? current.lines : []), line],
                              }));
                            }
                          : undefined
                      }
                      requestKey={draftOrderExtractionRequestKey}
                      packetId={selectedPacket.id}
                      lineQuantities={draftOrderLineQuantities}
                      onLineQuantityChange={handleDraftOrderLineQuantityChange}
                      onLineQuantitiesReset={handleDraftOrderLineQuantitiesReset}
                      quantityEditsLocked={
                        salesOrderDraftHook.draftStatus === "UNDER_REVIEW" ||
                        salesOrderDraftHook.draftStatus === "APPROVED_FOR_SO"
                      }
                    />
                    <OperatorInboxSalesOrderDraftSection
                      extracted={
                        salesOrderDraftHook.extracted
                      }
                      draftHook={salesOrderDraftHook}
                      extractionReady={draftOrderExtractionState.status === "ready"}
                      canManageDraft={whatsappAuthority.has("wa.draft.manage")}
                      canPromoteDraft={whatsappAuthority.has("wa.draft.promote")}
                    />

                    </div>
                    <details
                      data-operator-inbox-confidence-provenance-details
                      className="rounded-lg border border-gray-200 bg-white/70 p-3"
                    >
                      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-gray-600 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                        How the customer and products were matched
                      </summary>
                      <div className="mt-3 space-y-3">
                        <OperatorInboxSenderIdentityPanel state={senderIdentityState} />
                        <OperatorInboxClientResolutionPanel
                          state={clientResolutionState}
                          requestKey={clientResolutionRequestKey}
                        />
                        <OperatorInboxProductResolutionPanel
                          state={productResolutionState}
                          requestKey={productResolutionRequestKey}
                        />
                        <OperatorInboxQuantityResolutionPanel
                          state={quantityResolutionState}
                          requestKey={quantityResolutionRequestKey}
                        />
                      </div>
                    </details>

                    <details className="rounded-lg border border-gray-200 bg-white/70 p-3">
                      <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-gray-600 outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2">
                        Technical history
                      </summary>
                      <div className="mt-3 space-y-4">
                        <OperatorInboxOperationalContextPanel packet={selectedPacket} events={selectedOperationalEvents} />
                        <OperatorInboxFailedMessagesReadOnlyPanel messages={selectedThread} />
                        <OperatorInboxCustomerActivitySummary messages={selectedThread} />
                        <OperatorInboxLocalExplanationCards
                          messages={selectedThread}
                          lastMessageAtIso={selectedPacket.last_message_at}
                        />
                        <OperatorInboxLocalDraftPreview messages={selectedPacket.messages ?? []} />
                        {showAiPreviewPanel ? (
                          <OperatorInboxLocalAiPreviewPanel messages={selectedPacket.messages ?? []} />
                        ) : (
                          <p className="rounded-md border border-dashed border-slate-200 bg-white/60 p-2 text-[11px] text-slate-600">
                            Local AI preview is off. Enable “Show local AI preview panel” in the list header to see
                            keyword heuristics here.
                          </p>
                        )}
                      </div>
                    </details>

                    <section
                      className="rounded-lg border border-amber-200 bg-amber-50/50 p-3"
                      aria-labelledby="operator-inbox-local-note-heading"
                    >
                      <h4
                        id="operator-inbox-local-note-heading"
                        className="text-xs font-semibold uppercase tracking-wide text-amber-950"
                      >
                        Private note
                      </h4>
                      <p className="mt-1 text-[11px] font-medium leading-snug text-amber-950">
                        Kept on this device only. Nobody else sees it.
                      </p>
                      <Textarea
                        value={packetNotes[selectedPacket.id]?.text ?? ""}
                        onChange={(e) => handlePacketNoteChange(selectedPacket.id, e.target.value)}
                        placeholder="Reminder for yourself…"
                        className="mt-2 min-h-[72px] text-xs"
                        aria-label={`Local private note for packet ${selectedPacket.id}`}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="mt-2 h-8 text-xs focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
                        onClick={() => handleClearPacketNote(selectedPacket.id)}
                        disabled={!(packetNotes[selectedPacket.id]?.text ?? "").trim()}
                        aria-label="Clear local note for this packet"
                      >
                        Clear note
                      </Button>
                    </section>
                  </div>
                </aside>
              )}
            </div>
          </div>
        ) : !isNarrow ? (
          /* On narrow layouts the list already fills this space when nothing
             is selected (list -> conversation flow) — no redundant empty pane. */
          <div
            id="operator-inbox-detail-region"
            className="flex min-h-0 flex-1 flex-col items-center justify-center bg-gray-50 p-6 text-center"
            role="status"
            aria-label="No conversation selected"
            tabIndex={-1}
          >
            <MessageCircle className="mb-3 h-10 w-10 text-gray-300" aria-hidden />
            <p className="text-gray-600">
              Select a conversation from the list to open the operator dashboard, or use{" "}
              <kbd className="rounded border bg-white px-1">j</kbd> / <kbd className="rounded border bg-white px-1">k</kbd>{" "}
              when the list has focus.
            </p>
            {packets.length === 0 && !error ? (
              <p className="mt-2 max-w-sm text-sm text-gray-500">There are no open packets right now.</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default WhatsAppInbox;

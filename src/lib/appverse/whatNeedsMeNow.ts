import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchNeedsActionFeedItems } from "@/components/whatsapp/workQueue/workQueueData";
import type { WorkQueueItem } from "@/components/whatsapp/workQueue/workQueueModel";
import {
  GiftingQueueError,
  defaultGiftingQueueClient,
  listGiftingEnquiries,
  type GiftingEnquiry,
  type GiftingQueueRpcClient,
} from "@/lib/giftingEnquiries/queue";
import { isSupportTicketActive, SUPPORT_TICKET_TERMINAL_STATUSES } from "@/lib/support/supportTicketPolicy";
import type { Database } from "@/integrations/supabase/database.types";

export type WhatNeedsMeNowCategory = "whatsapp" | "support_complaint" | "gifting_enquiry";

export type WhatNeedsMeNowItem = {
  id: string;
  category: WhatNeedsMeNowCategory;
  title: string;
  detail: string;
  /** ISO instant used for age display. */
  openedAt: string;
  ownerLabel: string;
  route: string;
};

export type WhatNeedsMeNowDomainStatus =
  | { state: "ok"; itemCount: number; truncated?: boolean }
  | { state: "skipped"; reason: string }
  | { state: "unavailable"; reason: string };

export type WhatNeedsMeNowResult = {
  items: WhatNeedsMeNowItem[];
  domains: {
    whatsapp: WhatNeedsMeNowDomainStatus;
    support: WhatNeedsMeNowDomainStatus;
    gifting: WhatNeedsMeNowDomainStatus;
  };
};

const HOME_SUPPORT_LIMIT = 40;

/** Core RPC page size for gifting_enquiry_queue_list_v1 (newest first per page). */
export const GIFTING_HOME_PAGE_SIZE = 100;
/** Fail-closed cap so the home screen never implies a complete queue when more exists. */
export const GIFTING_HOME_MAX_ENQUIRIES = 500;

export function operatorInboxPacketRoute(packetId: string): string {
  return `/admin/operator-inbox?packet=${encodeURIComponent(packetId)}`;
}

export function whatNeedsMeNowTruncationNotices(domains: WhatNeedsMeNowResult["domains"]): string[] {
  const lines: string[] = [];
  if (domains.support.state === "ok" && domains.support.truncated) {
    lines.push("More active complaints are not shown here. Open Support for the full queue.");
  }
  if (domains.gifting.state === "ok" && domains.gifting.truncated) {
    lines.push("More received gifting enquiries are not shown here. Open Gifting enquiries for the full queue.");
  }
  return lines;
}

export type GiftingEnquiriesHomeLoadResult =
  | { ok: true; enquiries: GiftingEnquiry[] }
  | { ok: false; reason: string };

/**
 * Pages through every `received` enquiry (100 per RPC). Marks unavailable when
 * the safety cap is hit with a full page still remaining.
 */
export async function loadAllReceivedGiftingEnquiriesForHome(
  client: GiftingQueueRpcClient,
): Promise<GiftingEnquiriesHomeLoadResult> {
  const all: GiftingEnquiry[] = [];
  let offset = 0;
  for (;;) {
    const page = await listGiftingEnquiries(client, {
      status: "received",
      limit: GIFTING_HOME_PAGE_SIZE,
      offset,
    });
    all.push(...page);
    if (page.length < GIFTING_HOME_PAGE_SIZE) {
      return { ok: true, enquiries: all };
    }
    offset += page.length;
    if (offset >= GIFTING_HOME_MAX_ENQUIRIES) {
      return {
        ok: false,
        reason:
          "Gifting enquiry queue is too large to summarize on the home screen. Open gifting enquiries for the full list.",
      };
    }
  }
}

const ACTIVE_STATUS_FILTER =
  `status.is.null,status.not.in.(${SUPPORT_TICKET_TERMINAL_STATUSES.join(",")})`;

type StaffRow = { id: string; full_name: string | null; email: string | null };

function staffLabel(staff: ReadonlyMap<string, StaffRow>, userId: string | null, department: string | null): string {
  if (userId) {
    const row = staff.get(userId);
    if (row?.full_name?.trim()) return row.full_name.trim();
    if (row?.email?.trim()) return row.email.trim();
    return "Assigned colleague";
  }
  if (department?.trim()) return department.trim();
  return "Unassigned";
}

/** Plain-language age for the signed-in user's timezone (en-IN). */
export function formatWhatNeedsMeNowAge(openedAtIso: string, nowMs: number = Date.now()): string {
  const opened = Date.parse(openedAtIso);
  if (!Number.isFinite(opened)) return "Age unknown";
  const diffMs = Math.max(0, nowMs - opened);
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

function sortMerged(items: WhatNeedsMeNowItem[]): WhatNeedsMeNowItem[] {
  const rank: Record<WhatNeedsMeNowCategory, number> = {
    whatsapp: 0,
    support_complaint: 1,
    gifting_enquiry: 2,
  };
  return [...items].sort((a, b) => {
    const byCat = rank[a.category] - rank[b.category];
    if (byCat !== 0) return byCat;
    return Date.parse(a.openedAt) - Date.parse(b.openedAt);
  });
}

/** One row per phone number: the latest work item, with a count of the others still open. */
export function whatsappItemsBySender(rows: readonly WorkQueueItem[]): WhatNeedsMeNowItem[] {
  const bySender = new Map<string, { row: WorkQueueItem; openedAt: string; packets: Set<string> }>();
  for (const row of rows) {
    const openedAt = row.lastInboundAt ?? row.createdAt ?? new Date().toISOString();
    // Names repeat between people, so only the number groups. Without one, a row stands alone.
    const key = row.phoneNumber?.replace(/\D/g, "").slice(-10) || `packet:${row.packetId}`;
    const group = bySender.get(key);
    if (!group) {
      bySender.set(key, { row, openedAt, packets: new Set([row.packetId]) });
      continue;
    }
    group.packets.add(row.packetId);
    if (Date.parse(openedAt) > Date.parse(group.openedAt)) {
      group.row = row;
      group.openedAt = openedAt;
    }
  }
  return [...bySender.values()].map(({ row, openedAt, packets }) => ({
    id: `wa-${row.taskId}`,
    category: "whatsapp",
    title: row.customerLabel,
    detail: packets.size > 1 ? `${row.statusLabel} · ${packets.size} open` : row.statusLabel,
    openedAt,
    ownerLabel: row.ownerLabel,
    route: operatorInboxPacketRoute(row.packetId),
  }));
}

export function usesWhatNeedsMeNowHome(role: string | null | undefined): boolean {
  const r = role?.trim().toUpperCase();
  return r === "SUPPORT_EXECUTIVE" || r === "ADMIN" || r === "SUPER_ADMIN";
}

export function shouldLoadGiftingEnquiries(role: string | null | undefined): boolean {
  const r = role?.trim().toUpperCase();
  return r === "ADMIN" || r === "SUPER_ADMIN";
}

export type FetchWhatNeedsMeNowInput = {
  client: SupabaseClient<Database>;
  meUserId: string | null;
  role: string | null;
  whatsappEnabled: boolean;
  giftingClient?: GiftingQueueRpcClient;
};

export async function fetchWhatNeedsMeNow(input: FetchWhatNeedsMeNowInput): Promise<WhatNeedsMeNowResult> {
  const { client, meUserId, role, whatsappEnabled } = input;
  const giftingClient = input.giftingClient ?? defaultGiftingQueueClient();
  const items: WhatNeedsMeNowItem[] = [];

  let whatsapp: WhatNeedsMeNowDomainStatus = { state: "skipped", reason: "WhatsApp inbox is not enabled for this account." };
  if (whatsappEnabled) {
    const wa = await fetchNeedsActionFeedItems(client, meUserId);
    if (wa.ok === false) {
      whatsapp = { state: "unavailable", reason: wa.reason };
    } else {
      items.push(...whatsappItemsBySender(wa.items));
      whatsapp = { state: "ok", itemCount: wa.items.length, truncated: wa.truncated };
    }
  }

  let support: WhatNeedsMeNowDomainStatus = { state: "ok", itemCount: 0 };
  const staffRes = await client.from("users").select("id, full_name, email").not("role", "is", null);
  if (staffRes.error) {
    support = { state: "unavailable", reason: "Support tickets could not be read because staff directory failed." };
  } else {
    const staffMap = new Map((staffRes.data as StaffRow[] | null ?? []).map((row) => [row.id, row]));
    const ticketRes = await client
      .from("support_tickets")
      .select("id, issue_type, description, created_at, assigned_employee_id, routed_to_department, status")
      .or(ACTIVE_STATUS_FILTER)
      .order("created_at", { ascending: false })
      .limit(HOME_SUPPORT_LIMIT + 1);

    if (ticketRes.error) {
      support = { state: "unavailable", reason: "Support tickets could not be read." };
    } else {
      const page = (ticketRes.data ?? []) as Array<{
        id: string;
        issue_type: string;
        description: string;
        created_at: string | null;
        assigned_employee_id: string | null;
        routed_to_department: string | null;
        status: string | null;
      }>;
      const truncated = page.length > HOME_SUPPORT_LIMIT;
      const active = page.filter((row) => isSupportTicketActive(row as Parameters<typeof isSupportTicketActive>[0])).slice(0, HOME_SUPPORT_LIMIT);
      for (const ticket of active) {
        if (!ticket.created_at) continue;
        const summary = ticket.description?.trim() ? ticket.description.trim().slice(0, 120) : ticket.issue_type;
        items.push({
          id: `support-${ticket.id}`,
          category: "support_complaint",
          title: `Complaint · ${ticket.issue_type}`,
          detail: summary,
          openedAt: ticket.created_at,
          ownerLabel: staffLabel(staffMap, ticket.assigned_employee_id, ticket.routed_to_department),
          route: "/admin/support",
        });
      }
      support = { state: "ok", itemCount: active.length, truncated };
    }
  }

  let gifting: WhatNeedsMeNowDomainStatus = { state: "skipped", reason: "Gifting enquiries apply to admin roles only." };
  if (shouldLoadGiftingEnquiries(role)) {
    try {
      const loaded = await loadAllReceivedGiftingEnquiriesForHome(giftingClient);
      if (loaded.ok === false) {
        gifting = { state: "unavailable", reason: loaded.reason };
      } else {
        for (const enquiry of loaded.enquiries) {
          const label = enquiry.name?.trim() || enquiry.company?.trim() || enquiry.email?.trim() || "Website enquiry";
          items.push({
            id: `gifting-${enquiry.id}`,
            category: "gifting_enquiry",
            title: `Enquiry · ${label}`,
            detail: enquiry.kind,
            openedAt: enquiry.firstReceivedAt,
            ownerLabel: "Gifting queue",
            route: "/admin/gifting-enquiries",
          });
        }
        gifting = { state: "ok", itemCount: loaded.enquiries.length };
      }
    } catch (error) {
      if (error instanceof GiftingQueueError && error.kind === "forbidden") {
        gifting = { state: "unavailable", reason: "Gifting enquiries are not readable for this account." };
      } else {
        gifting = { state: "unavailable", reason: "Gifting enquiries could not be read." };
      }
    }
  }

  return {
    items: sortMerged(items),
    domains: { whatsapp, support, gifting },
  };
}
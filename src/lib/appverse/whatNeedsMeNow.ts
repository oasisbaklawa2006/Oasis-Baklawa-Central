import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchNeedsActionFeedItems } from "@/components/whatsapp/workQueue/workQueueData";
import {
  GiftingQueueError,
  defaultGiftingQueueClient,
  listGiftingEnquiries,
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
  /** ISO instant used for age display (oldest = most urgent within category). */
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
const HOME_GIFTING_LIMIT = 25;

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
      for (const row of wa.items) {
        const openedAt = row.lastInboundAt ?? row.createdAt ?? new Date().toISOString();
        items.push({
          id: `wa-${row.taskId}`,
          category: "whatsapp",
          title: row.customerLabel,
          detail: row.statusLabel,
          openedAt,
          ownerLabel: row.ownerLabel,
          route: "/admin/operator-inbox",
        });
      }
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
      .order("created_at", { ascending: true })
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
      const rows = await listGiftingEnquiries(giftingClient, { status: "received", limit: HOME_GIFTING_LIMIT, offset: 0 });
      for (const enquiry of rows) {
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
      gifting = { state: "ok", itemCount: rows.length };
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
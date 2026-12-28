import { describe, expect, it, vi } from "vitest";
import {
  fetchWhatNeedsMeNow,
  formatWhatNeedsMeNowAge,
  GIFTING_HOME_MAX_ENQUIRIES,
  GIFTING_HOME_PAGE_SIZE,
  loadAllReceivedGiftingEnquiriesForHome,
  operatorInboxPacketRoute,
  shouldLoadGiftingEnquiries,
  usesWhatNeedsMeNowHome,
  whatNeedsMeNowTruncationNotices,
} from "../whatNeedsMeNow";

vi.mock("@/components/whatsapp/workQueue/workQueueData", () => ({
  fetchNeedsActionFeedItems: vi.fn(),
}));

import { fetchNeedsActionFeedItems } from "@/components/whatsapp/workQueue/workQueueData";

const staffOk = {
  data: [{ id: "u1", full_name: "Asha", email: "asha@oasis.test" }],
  error: null,
};

function supabaseMock(ticketResult: { data: unknown; error: { message: string } | null }) {
  return {
    from: (table: string) => {
      if (table === "users") {
        return {
          select: () => ({
            not: async () => staffOk,
          }),
        };
      }
      if (table === "support_tickets") {
        return {
          select: () => ({
            or: () => ({
              order: () => ({
                limit: async () => ticketResult,
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  };
}

describe("whatNeedsMeNow helpers", () => {
  it("enables the panel for support and admin roles", () => {
    expect(usesWhatNeedsMeNowHome("SUPPORT_EXECUTIVE")).toBe(true);
    expect(usesWhatNeedsMeNowHome("ADMIN")).toBe(true);
    expect(usesWhatNeedsMeNowHome("DISPATCH_MANAGER")).toBe(false);
  });

  it("loads gifting only for admin roles", () => {
    expect(shouldLoadGiftingEnquiries("ADMIN")).toBe(true);
    expect(shouldLoadGiftingEnquiries("SUPPORT_EXECUTIVE")).toBe(false);
  });

  it("formats age in plain units", () => {
    const now = Date.parse("2026-01-01T12:00:00.000Z");
    expect(formatWhatNeedsMeNowAge("2026-01-01T11:30:00.000Z", now)).toBe("30m");
  });
});

describe("fetchWhatNeedsMeNow", () => {
  it("orders whatsapp before support and surfaces unreadable whatsapp without inventing rows", async () => {
    vi.mocked(fetchNeedsActionFeedItems).mockResolvedValue({
      ok: false,
      reason: "WhatsApp work queue could not be read.",
    });

    const result = await fetchWhatNeedsMeNow({
      client: supabaseMock({
        data: [
          {
            id: "t1",
            issue_type: "Damaged goods",
            description: "Carton torn",
            created_at: "2026-01-01T10:00:00.000Z",
            assigned_employee_id: "u1",
            routed_to_department: null,
            status: "open",
          },
        ],
        error: null,
      }) as never,
      meUserId: "me",
      role: "SUPPORT_EXECUTIVE",
      whatsappEnabled: true,
    });

    expect(result.domains.whatsapp.state).toBe("unavailable");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.category).toBe("support_complaint");
    expect(result.items[0]?.ownerLabel).toBe("Asha");
  });

  it("marks support unavailable when ticket read fails instead of showing an empty list as all-clear", async () => {
    vi.mocked(fetchNeedsActionFeedItems).mockResolvedValue({ ok: true, items: [], truncated: false });

    const result = await fetchWhatNeedsMeNow({
      client: supabaseMock({ data: null, error: { message: "denied" } }) as never,
      meUserId: "me",
      role: "ADMIN",
      whatsappEnabled: false,
      giftingClient: {
        rpc: async () => ({ data: [], error: null }),
      },
    });

    expect(result.domains.support.state).toBe("unavailable");
    expect(result.domains.whatsapp.state).toBe("skipped");
    expect(result.items).toHaveLength(0);
  });

  it("links whatsapp rows to operator inbox deep links", async () => {
    vi.mocked(fetchNeedsActionFeedItems).mockResolvedValue({
      ok: true,
      truncated: false,
      items: [
        {
          taskId: "task-1",
          caseId: "case-1",
          packetId: "packet-xyz",
          customerLabel: "Riyadh Trading",
          senderName: null,
          phoneNumber: null,
          identity: "unverified",
          summary: "Hi",
          caseType: "general",
          department: "sales",
          ownerUserId: null,
          ownerLabel: "You",
          nextAction: "Reply",
          newMessage: true,
          statusLabel: "New message · Needs review",
          lastInboundAt: "2026-01-01T10:00:00.000Z",
          dueAt: null,
          urgency: "normal",
          taskStatus: "OPEN",
          view: "needs_action",
          completedAt: null,
          createdAt: "2026-01-01T09:00:00.000Z",
        },
      ],
    });

    const result = await fetchWhatNeedsMeNow({
      client: supabaseMock({ data: [], error: null }) as never,
      meUserId: "me",
      role: "SUPPORT_EXECUTIVE",
      whatsappEnabled: true,
    });

    expect(result.items[0]?.route).toBe(operatorInboxPacketRoute("packet-xyz"));
    expect(operatorInboxPacketRoute("a/b c")).toBe("/admin/operator-inbox?packet=a%2Fb%20c");
  });

  it("pages gifting enquiries until a short page and includes older received rows", async () => {
    const giftingRow = (id: string, firstReceivedAt: string) => ({
      id,
      kind: "corporate",
      name: `Enquirer ${id}`,
      company: null,
      email: null,
      phone: null,
      message: null,
      source: "web",
      marketing_consent: false,
      status: "received",
      receipt_count: 1,
      environment: "prod",
      first_received_at: firstReceivedAt,
      last_received_at: firstReceivedAt,
      status_changed_at: null,
    });

    let offset = 0;
    const giftingClient = {
      rpc: async (_fn: string, args?: { p_offset?: number; p_limit?: number }) => {
        offset = args?.p_offset ?? 0;
        const limit = args?.p_limit ?? GIFTING_HOME_PAGE_SIZE;
        if (offset === 0) {
          return { data: Array.from({ length: limit }, (_, i) => giftingRow(`new-${i}`, `2026-01-02T00:${String(i).padStart(2, "0")}:00.000Z`)), error: null };
        }
        return {
          data: [giftingRow("old-1", "2025-12-01T10:00:00.000Z"), giftingRow("old-2", "2025-12-02T10:00:00.000Z")],
          error: null,
        };
      },
    };

    const loaded = await loadAllReceivedGiftingEnquiriesForHome(giftingClient);
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(loaded.enquiries).toHaveLength(GIFTING_HOME_PAGE_SIZE + 2);
    expect(loaded.enquiries.some((row) => row.id === "old-1")).toBe(true);

    vi.mocked(fetchNeedsActionFeedItems).mockResolvedValue({ ok: true, items: [], truncated: false });

    const result = await fetchWhatNeedsMeNow({
      client: supabaseMock({ data: [], error: null }) as never,
      meUserId: "me",
      role: "ADMIN",
      whatsappEnabled: false,
      giftingClient,
    });

    expect(result.domains.gifting.state).toBe("ok");
    expect(result.items.filter((item) => item.category === "gifting_enquiry")).toHaveLength(GIFTING_HOME_PAGE_SIZE + 2);
  });

  it("marks gifting unavailable when the safety cap is hit with a full page remaining", async () => {
    const giftingRow = (id: string) => ({
      id,
      kind: "corporate",
      name: id,
      company: null,
      email: null,
      phone: null,
      message: null,
      source: "web",
      marketing_consent: false,
      status: "received",
      receipt_count: 1,
      environment: "prod",
      first_received_at: "2026-01-01T10:00:00.000Z",
      last_received_at: "2026-01-01T10:00:00.000Z",
      status_changed_at: null,
    });

    const pages = Math.ceil(GIFTING_HOME_MAX_ENQUIRIES / GIFTING_HOME_PAGE_SIZE);
    const giftingClient = {
      rpc: async (_fn: string, args?: { p_offset?: number }) => {
        const offset = args?.p_offset ?? 0;
        const pageIndex = offset / GIFTING_HOME_PAGE_SIZE;
        if (pageIndex < pages) {
          return {
            data: Array.from({ length: GIFTING_HOME_PAGE_SIZE }, (_, i) => giftingRow(`e-${offset + i}`)),
            error: null,
          };
        }
        throw new Error("should not fetch beyond cap");
      },
    };

    const loaded = await loadAllReceivedGiftingEnquiriesForHome(giftingClient);
    expect(loaded.ok).toBe(false);
    if (loaded.ok === false) {
      expect(loaded.reason).toMatch(/too large/i);
    }
  });

  it("surfaces truncation notices for capped support and gifting domains", () => {
    const lines = whatNeedsMeNowTruncationNotices({
      whatsapp: { state: "ok", itemCount: 0 },
      support: { state: "ok", itemCount: 40, truncated: true },
      gifting: { state: "ok", itemCount: 10, truncated: true },
    });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/complaints/i);
    expect(lines[1]).toMatch(/gifting/i);
  });
});
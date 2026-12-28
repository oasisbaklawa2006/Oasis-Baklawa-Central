import { describe, expect, it, vi } from "vitest";
import {
  fetchWhatNeedsMeNow,
  formatWhatNeedsMeNowAge,
  shouldLoadGiftingEnquiries,
  usesWhatNeedsMeNowHome,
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
});
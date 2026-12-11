import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AttentionStrip from "../AttentionStrip";
import type { AttentionItem } from "@/lib/appverse/attentionStrip";
import type { TriageSnoozeController } from "@/hooks/useTriageSnoozes";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

const TRIAGE_ID = "66666666-6666-4666-8666-666666666666";

function item(overrides: Partial<AttentionItem> & { id: string }): AttentionItem {
  return {
    kind: "routine_followup",
    recordLabel: overrides.id,
    reason: "Needs a decision",
    accountableOwnerId: "me",
    accountableOwnerLabel: "Me",
    hardStop: false,
    slaBreached: false,
    dueAt: null,
    openedAt: "2026-12-01T00:00:00.000Z",
    newlyAssigned: false,
    primaryAction: { label: "Open", to: "/admin/order-management" },
    ...overrides,
  };
}

function controller(overrides: Partial<TriageSnoozeController> = {}): TriageSnoozeController {
  return {
    status: "ready",
    snoozedUntilByItemId: new Map(),
    snooze: vi.fn().mockResolvedValue({ ok: true }),
    recall: vi.fn().mockResolvedValue({ ok: true }),
    ...overrides,
  };
}

function renderStrip(items: AttentionItem[], triage: TriageSnoozeController) {
  const router = createMemoryRouter([{ path: "*", element: <AttentionStrip items={items} triage={triage} /> }]);
  return render(<RouterProvider router={router} />);
}

describe("AttentionStrip with server-owned snoozes (Core #680)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("skips a registered item through Core (saved to the account), not the session", async () => {
    const triage = controller();
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], triage);
    fireEvent.click(within(screen.getByTestId("attention-card-o1")).getByText("Snooze (saved to your account)"));
    await waitFor(() => expect(triage.snooze).toHaveBeenCalledWith(TRIAGE_ID));
    // The item stays on screen until Core's list says it is snoozed: no optimistic, session-only hide.
    expect(screen.getByTestId("attention-card-o1")).toBeInTheDocument();
  });

  it("keeps an unregistered item session-only and never calls Core for it", () => {
    const triage = controller();
    renderStrip([item({ id: "o2" })], triage);
    fireEvent.click(within(screen.getByTestId("attention-card-o2")).getByText("Skip for this session"));
    expect(triage.snooze).not.toHaveBeenCalled();
    expect(screen.queryByTestId("attention-card-o2")).not.toBeInTheDocument();
  });

  it("shows a server snooze in Recall on a fresh mount, which is what survives re-login or a second device", () => {
    const snoozed = controller({ snoozedUntilByItemId: new Map([[TRIAGE_ID, "2099-01-01T00:00:00.000Z"]]) });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], snoozed);
    expect(screen.queryByTestId("attention-card-o1")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Recall"));
    expect(within(screen.getByTestId("recall-drawer")).getByTestId("attention-card-o1")).toBeInTheDocument();
  });

  it("recalls through Core when bringing a server-snoozed item back", async () => {
    const triage = controller({ snoozedUntilByItemId: new Map([[TRIAGE_ID, "2099-01-01T00:00:00.000Z"]]) });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], triage);
    fireEvent.click(screen.getByText("Recall"));
    fireEvent.click(within(screen.getByTestId("recall-drawer")).getByText("Bring back"));
    await waitFor(() => expect(triage.recall).toHaveBeenCalledWith(TRIAGE_ID));
  });

  it("never hides a hard stop or breached SLA, even if a stale snooze exists for it", () => {
    const stale = controller({ snoozedUntilByItemId: new Map([[TRIAGE_ID, "2099-01-01T00:00:00.000Z"]]) });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID, hardStop: true })], stale);
    expect(screen.getByTestId("attention-card-o1")).toBeInTheDocument();
    expect(within(screen.getByTestId("attention-card-o1")).queryByText(/Snooze|Skip/)).not.toBeInTheDocument();
  });

  it("keeps the item visible and does not session-skip when Core refuses the snooze", async () => {
    const triage = controller({ snooze: vi.fn().mockResolvedValue({ ok: false, failure: "forbidden" }) });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], triage);
    fireEvent.click(within(screen.getByTestId("attention-card-o1")).getByText("Snooze (saved to your account)"));
    await waitFor(() => expect(triage.snooze).toHaveBeenCalled());
    expect(screen.getByTestId("attention-card-o1")).toBeInTheDocument();
  });

  it("shows saved-list failures instead of a confirmed empty list", () => {
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], controller({ status: "read_error" }));
    expect(screen.getByTestId("triage-snooze-read-error")).toBeInTheDocument();
    expect(screen.getByTestId("attention-card-o1")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Recall"));
    expect(screen.getByTestId("recall-empty")).toHaveTextContent("Saved snoozes could not be confirmed");
  });

  it("retains last-known unexpired snoozes with a stale warning without hiding hard stops", () => {
    const triage = controller({ status: "read_error", snoozedUntilByItemId: new Map([[TRIAGE_ID, "2099-01-01T00:00:00.000Z"]]) });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID }), item({ id: "urgent", triageItemId: TRIAGE_ID, hardStop: true })], triage);
    expect(screen.getByTestId("triage-snooze-read-error")).toBeInTheDocument();
    expect(screen.getByTestId("attention-card-urgent")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Recall"));
    expect(screen.getByTestId("recall-stale-notice")).toBeInTheDocument();
    expect(within(screen.getByTestId("recall-drawer")).getByTestId("attention-card-o1")).toBeInTheDocument();
  });

  it("falls back to a labelled session skip only when the Core RPCs are not deployed", async () => {
    const triage = controller({ status: "unavailable" });
    renderStrip([item({ id: "o1", triageItemId: TRIAGE_ID })], triage);
    fireEvent.click(within(screen.getByTestId("attention-card-o1")).getByText("Skip for this session"));
    expect(triage.snooze).not.toHaveBeenCalled();
    expect(screen.queryByTestId("attention-card-o1")).not.toBeInTheDocument();
  });
});

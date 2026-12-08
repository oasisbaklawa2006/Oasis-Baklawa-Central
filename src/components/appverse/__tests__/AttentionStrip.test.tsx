import { fireEvent, render, screen, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { describe, expect, it } from "vitest";
import AttentionStrip from "../AttentionStrip";
import type { AttentionItem } from "@/lib/appverse/attentionStrip";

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

function renderStrip(items: AttentionItem[], previousSnapshot?: ReadonlyMap<string, AttentionItem>) {
  const router = createMemoryRouter([
    { path: "*", element: <AttentionStrip items={items} previousSnapshot={previousSnapshot} /> },
  ]);
  render(<RouterProvider router={router} />);
  return router;
}

describe("AttentionStrip", () => {
  it("renders Needs You Now cards for ordinary items, each with exactly one primary action", () => {
    renderStrip([item({ id: "a" }), item({ id: "b" })]);
    expect(screen.getByTestId("attention-card-a")).toBeInTheDocument();
    expect(screen.getByTestId("attention-card-b")).toBeInTheDocument();
    expect(within(screen.getByTestId("attention-card-a")).getAllByRole("link")).toHaveLength(1);
  });

  it("shows the empty state when nothing needs attention", () => {
    renderStrip([]);
    expect(screen.getByText("Nothing needs you right now.")).toBeInTheDocument();
  });

  it("never offers Skip on a hard stop", () => {
    renderStrip([item({ id: "a", hardStop: true })]);
    expect(within(screen.getByTestId("attention-card-a")).queryByText("Skip for this session")).not.toBeInTheDocument();
  });

  it("offers Skip on a routine item, and moving it to Recall does not alter the source item", () => {
    const routine = item({ id: "a" });
    renderStrip([routine]);
    fireEvent.click(screen.getByText("Skip for this session"));
    // Card is gone from Needs You Now...
    expect(screen.queryByTestId("attention-card-a")).not.toBeInTheDocument();
    // ...but reappears in the Recall drawer, unaltered.
    fireEvent.click(screen.getByText("Recall"));
    expect(screen.getByTestId("recall-drawer")).toBeInTheDocument();
    expect(within(screen.getByTestId("recall-drawer")).getByTestId("attention-card-a")).toBeInTheDocument();
  });

  it("shows the Recall-empty state (K06) when nothing has been deferred", () => {
    renderStrip([item({ id: "a" })]);
    fireEvent.click(screen.getByText("Recall"));
    expect(screen.getByTestId("recall-empty")).toBeInTheDocument();
  });

  it("restoring from Recall brings the item back into Needs You Now", () => {
    renderStrip([item({ id: "a" })]);
    fireEvent.click(screen.getByText("Skip for this session"));
    fireEvent.click(screen.getByText("Recall"));
    fireEvent.click(screen.getByText("Bring back"));
    expect(screen.getByTestId("attention-card-a")).toBeInTheDocument();
  });

  it("routes an item with a waitingOn holder into its own Waiting on Others section, not Needs You Now", () => {
    const waiting = item({
      id: "a",
      waitingOn: { ownerId: "finance-1", ownerLabel: "Finance Reviewer", sinceIso: "2026-12-07T00:00:00.000Z" },
    });
    renderStrip([waiting]);
    expect(screen.getByText("Waiting on Others")).toBeInTheDocument();
    expect(screen.getByText("Finance Reviewer")).toBeInTheDocument();
  });

  it("shows an Escalation unavailable marker when an item has no primary action", () => {
    renderStrip([item({ id: "a", primaryAction: null })]);
    expect(screen.getByText("Escalation unavailable")).toBeInTheDocument();
  });

  it("renders the Delta Briefing line only when something actually changed since last check", () => {
    const previous = new Map([["a", item({ id: "a", slaBreached: false })]]);
    const current = item({ id: "a", slaBreached: true });
    renderStrip([current], previous);
    expect(screen.getByText(/Since you last checked/)).toBeInTheDocument();
    expect(screen.getByText(/newly stalled past SLA/)).toBeInTheDocument();
  });

  it("renders no Delta Briefing line when nothing changed", () => {
    const previous = new Map([["a", item({ id: "a" })]]);
    renderStrip([item({ id: "a" })], previous);
    expect(screen.queryByText(/Since you last checked/)).not.toBeInTheDocument();
  });

  it("caps the Needs You Now strip at 5 cards even with more ranked items", () => {
    const items = Array.from({ length: 8 }, (_, i) => item({ id: `item-${i}`, hardStop: i < 8 }));
    renderStrip(items);
    const cards = items.filter((i) => screen.queryByTestId(`attention-card-${i.id}`));
    expect(screen.getAllByText("Hard stop")).toHaveLength(5);
  });
});

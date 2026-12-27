import { act, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import CoreTriageQueue from "../CoreTriageQueue";
import type { MyTriageItemsController } from "@/hooks/useMyTriageItems";

const OWNER = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const item = (n: number, hardStop = false, sourceKey = `src.${n}`) => ({ itemId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, sourceKey, ownerId: OWNER, hardStop });
const ctl = (over: Partial<MyTriageItemsController>): MyTriageItemsController => ({ status: "ready", items: [], truncated: false, stale: false, reload: async () => {}, ...over });

describe("CoreTriageQueue (WA-01)", () => {
  it("never calls an empty queue proof that other domains are clear", () => {
    render(<CoreTriageQueue triage={ctl({})} />);
    expect(screen.getByTestId("core-triage-empty")).toHaveTextContent("Work without an owner is not shown here");
  });

  it("shows opaque source keys and a hard-stop flag, with hard stops never snoozed", () => {
    const hard = item(1, true);
    const soft = item(2, false);
    const futureExpiry = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    render(<CoreTriageQueue triage={ctl({ items: [hard, soft] })} snoozedUntilByItemId={new Map([[hard.itemId, futureExpiry], [soft.itemId, futureExpiry]])} />);
    const rows = screen.getAllByTestId("core-triage-item");
    expect(rows[0]).toHaveAttribute("data-hard-stop", "true");
    expect(within(rows[0]).getByTestId("core-triage-hard-stop")).toHaveTextContent("Urgent");
    expect(within(rows[0]).queryByTestId("core-triage-snoozed")).not.toBeInTheDocument();
    expect(within(rows[1]).getByTestId("core-triage-snoozed")).toBeInTheDocument();
    expect(screen.getByTestId("core-triage-summary")).toHaveTextContent("2 to do · 1 urgent");
  });

  it("uses the order number or customer when it is known, and the short id when it is not", () => {
    const id = "00000000-0000-4000-8000-00000000000a";
    const known = item(1, false, `order:${id}`);
    const { rerender } = render(<MemoryRouter><CoreTriageQueue triage={ctl({ items: [known] })} names={new Map([[known.sourceKey, "SO2026/12-0004 · Nair Traders"]])} /></MemoryRouter>);
    expect(screen.getByTestId("core-triage-item")).toHaveTextContent("Order SO2026/12-0004 · Nair Traders");
    rerender(<MemoryRouter><CoreTriageQueue triage={ctl({ items: [known] })} /></MemoryRouter>);
    expect(screen.getByTestId("core-triage-item")).toHaveTextContent("Order 00000000");
  });

  it("does not render invented domain, severity or title", () => {
    render(<CoreTriageQueue triage={ctl({ items: [item(1, false, "finance.cash")] })} />);
    expect(screen.getByTestId("core-triage-item")).toHaveTextContent("Source finance.cash");
    expect(screen.queryByText(/critical|severity|overdue/i)).not.toBeInTheDocument();
  });

  it("states unavailable/forbidden/error honestly and marks stale lists", () => {
    const { rerender } = render(<CoreTriageQueue triage={ctl({ status: "unavailable" })} />);
    expect(screen.getByTestId("core-triage-unavailable")).toHaveTextContent("not evidence that nothing needs attention");
    expect(screen.queryByTestId("core-triage-empty")).not.toBeInTheDocument();
    rerender(<CoreTriageQueue triage={ctl({ status: "forbidden" })} />);
    expect(screen.getByTestId("core-triage-unavailable")).toBeInTheDocument();
    rerender(<CoreTriageQueue triage={ctl({ status: "read_error", stale: true, items: [item(1)] })} />);
    expect(screen.getByTestId("core-triage-error")).toHaveTextContent("last confirmed list");
    expect(screen.getAllByTestId("core-triage-item")).toHaveLength(1);
    rerender(<CoreTriageQueue triage={ctl({ status: "read_error" })} />);
    expect(screen.queryByTestId("core-triage-empty")).not.toBeInTheDocument();
  });

  it("reports loading and truncation", () => {
    const { rerender } = render(<CoreTriageQueue triage={ctl({ status: "loading" })} />);
    expect(screen.getByTestId("core-triage-loading")).toBeInTheDocument();
    rerender(<CoreTriageQueue triage={ctl({ items: [item(1)], truncated: true })} />);
    expect(screen.getByTestId("core-triage-truncated")).toBeInTheDocument();
    expect(screen.getByTestId("core-triage-summary")).toHaveTextContent("1+ to do");
  });

  it("words truncation as possible, not certain", () => {
    render(<CoreTriageQueue triage={ctl({ items: [item(1)], truncated: true })} />);
    expect(screen.getByTestId("core-triage-truncated")).toHaveTextContent("more may exist");
  });

  describe("snooze expiry is evaluated at render time", () => {
    afterEach(() => vi.useRealTimers());

    it("does not label an already-expired snooze", () => {
      const soft = item(2);
      render(<CoreTriageQueue triage={ctl({ items: [soft] })} snoozedUntilByItemId={new Map([[soft.itemId, new Date(Date.now() - 1000).toISOString()]])} />);
      expect(screen.queryByTestId("core-triage-snoozed")).not.toBeInTheDocument();
    });

    it("clears the label at the expiry time without waiting for a refresh", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-12T10:00:00.000Z"));
      const soft = item(2);
      render(<CoreTriageQueue triage={ctl({ items: [soft] })} snoozedUntilByItemId={new Map([[soft.itemId, "2026-12-12T10:00:30.000Z"]])} />);
      expect(screen.getByTestId("core-triage-snoozed")).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(29_000); });
      expect(screen.getByTestId("core-triage-snoozed")).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(2_000); });
      expect(screen.queryByTestId("core-triage-snoozed")).not.toBeInTheDocument();
    });
  });
});

describe("CoreTriageQueue source links", () => {
  it("names a documented source and links to where it is handled", () => {
    render(<MemoryRouter><CoreTriageQueue triage={ctl({ items: [item(1, false, `order:${OWNER}`)] })} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Order AAAAAAAA" })).toHaveAttribute("href", "/admin/central-pool");
  });
});

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PanicAlertBanner from "@/components/PanicAlertBanner";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    limit: () => chain,
    abortSignal: (signal: AbortSignal) => query(signal),
  };
  return { supabase: { from: () => chain } };
});

const alert = { id: "alert-1", event_type: "dispatch", message_body: "Critical dispatch delay" };
const tick = async () => {
  await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
};

describe("PanicAlertBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    query.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("retains critical alerts on failed reads and clears only on a successful empty read", async () => {
    query.mockResolvedValueOnce({ data: [alert], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "network error" } })
      .mockResolvedValueOnce({ data: [], error: null });
    await act(async () => { render(<PanicAlertBanner />); });
    expect(screen.getByText(/Critical dispatch delay/)).toBeInTheDocument();
    await tick();
    expect(screen.getByRole("alert")).toHaveTextContent("Showing last known alerts.");
    expect(screen.getByText(/Critical dispatch delay/)).toBeInTheDocument();
    expect(screen.getByText("LAST KNOWN")).toBeInTheDocument();
    await tick();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // AnimatePresence may keep an exiting element briefly; assert after its exit.
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    expect(screen.queryByText(/Critical dispatch delay/)).not.toBeInTheDocument();
  });

  it("shows unknown rather than empty when the first request throws", async () => {
    query.mockRejectedValueOnce(new Error("offline"));
    await act(async () => { render(<PanicAlertBanner />); });
    expect(screen.getByRole("alert")).toHaveTextContent("Current alert status is unknown.");
  });

  it("recovers after a deadline even when the SDK ignores abort and resolves late", async () => {
    let resolveStalled!: (value: { data: typeof alert[]; error: null }) => void;
    const stalled = new Promise<{ data: typeof alert[]; error: null }>(resolve => { resolveStalled = resolve; });
    query.mockResolvedValueOnce({ data: [alert], error: null })
      .mockReturnValueOnce(stalled)
      .mockResolvedValueOnce({ data: [{ ...alert, message_body: "New authoritative alert" }], error: null });
    await act(async () => { render(<PanicAlertBanner />); });
    await tick();
    await act(async () => { await vi.advanceTimersByTimeAsync(12_000); });
    expect(screen.getByRole("alert")).toHaveTextContent("Showing last known alerts.");
    expect(screen.getByText(/Critical dispatch delay/)).toBeInTheDocument();
    expect((query.mock.calls[1][0] as AbortSignal).aborted).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    expect(screen.getByText(/New authoritative alert/)).toBeInTheDocument();
    await act(async () => { resolveStalled({ data: [], error: null }); });
    expect(screen.getByText(/New authoritative alert/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("skips hidden polls and prevents overlap while a request is active", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    query.mockImplementation(() => new Promise(() => {}));
    const view = render(<PanicAlertBanner />);
    await tick();
    expect(query).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(query).toHaveBeenCalledTimes(1);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(query).toHaveBeenCalledTimes(1);
    const signal = query.mock.calls[0][0] as AbortSignal;
    view.unmount();
    expect(signal.aborted).toBe(true);
  });
});

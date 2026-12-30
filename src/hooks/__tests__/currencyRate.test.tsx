import { render, renderHook, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCurrency } from "@/hooks/useCurrency";
import { CurrencyProvider, useCurrency as useContextCurrency } from "@/contexts/CurrencyContext";

const h = vi.hoisted(() => ({ rate: null as number | null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const chain = () => c;
      const c = {
        select: chain,
        eq: chain,
        order: chain,
        limit: chain,
        maybeSingle: async () => ({ data: h.rate === null ? null : { exchange_rate: h.rate }, error: null }),
      };
      return c;
    },
  },
}));

const Price = () => <p>{useContextCurrency().formatPrice(10000)}</p>;

describe("USD without an exchange rate", () => {
  beforeEach(() => {
    h.rate = null;
    localStorage.setItem("app_currency", "USD");
  });
  it("keeps the rupee amount in staff reports", async () => {
    const { result } = renderHook(() => useCurrency());
    await waitFor(() => expect(result.current.rateLoading).toBe(false));
    expect(result.current.format(10000)).toBe("₹10,000");
    expect(result.current.convert(10000)).toBe(10000);
    expect(result.current.symbol).toBe("₹");
  });
  it("keeps the rupee amount in shared prices", () => {
    render(<CurrencyProvider><Price /></CurrencyProvider>);
    expect(screen.getByText("₹10,000")).toBeInTheDocument();
  });
  it("converts once a rate is read", async () => {
    h.rate = 0.012;
    const { result } = renderHook(() => useCurrency());
    await waitFor(() => expect(result.current.format(10000)).toBe("$120.00"));
  });
});

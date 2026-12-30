import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";

type Currency = "INR" | "USD";

interface CurrencyContextType {
  currency: Currency;
  setCurrency: (c: Currency) => void;
  formatPrice: (amountInInr: number) => string;
  rate: number | null;
}

const CurrencyContext = createContext<CurrencyContextType>({
  currency: "INR",
  setCurrency: () => {},
  formatPrice: (n) => "₹" + n.toLocaleString("en-IN"),
  rate: null,
});

const CURRENCY_KEY = "app_currency";

export const CurrencyProvider = ({ children }: { children: ReactNode }) => {
  const [currency, setCurrencyState] = useState<Currency>(() => {
    if (typeof window !== "undefined") {
      return (localStorage.getItem(CURRENCY_KEY) as Currency) || "INR";
    }
    return "INR";
  });
  const [rate, setRate] = useState<number | null>(null); // unknown until read: amounts stay in rupees

  // Fetch exchange rate from Supabase
  useEffect(() => {
    const fetchRate = async () => {
      const { data } = await supabase
        .from("exchange_rates")
        .select("exchange_rate")
        .eq("base_currency", "INR")
        .eq("target_currency", "USD")
        .limit(1)
        .maybeSingle();
      if (Number(data?.exchange_rate) > 0) {
        setRate(Number(data?.exchange_rate));
      }
    };
    fetchRate();
  }, []);

  useEffect(() => {
    localStorage.setItem(CURRENCY_KEY, currency);
  }, [currency]);

  const setCurrency = useCallback((c: Currency) => setCurrencyState(c), []);

  const formatPrice = useCallback(
    (amountInInr: number | null | undefined): string => {
      const safeAmount = (amountInInr == null || isNaN(Number(amountInInr))) ? 0 : Number(amountInInr);
      if (currency === "USD" && rate !== null) {
        const usd = safeAmount * rate;
        return "$" + usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }
      return "₹" + safeAmount.toLocaleString("en-IN");
    },
    [currency, rate]
  );

  return (
    <CurrencyContext.Provider value={{ currency, setCurrency, formatPrice, rate }}>
      {children}
    </CurrencyContext.Provider>
  );
};

export const useCurrency = () => useContext(CurrencyContext);

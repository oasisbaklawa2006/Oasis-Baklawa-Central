import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AdminSettings from "../AdminSettings";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [], error: null }) }) }) },
}));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("WhatsApp webhook address", () => {
  it("is offered on the live database", async () => {
    vi.stubGlobal("__LIVE_DEPLOYMENT__", true);
    vi.stubEnv("VITE_SUPABASE_URL", "https://tcxvcatsqqertcnycuop.supabase.co");
    render(<AdminSettings />);
    expect(await screen.findByDisplayValue("https://tcxvcatsqqertcnycuop.supabase.co/functions/v1/whatsapp-webhook")).toBeInTheDocument();
  });

  it("is not offered on a test database, which has no webhook", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://skhpmltfjgqitntkmclb.supabase.co");
    render(<AdminSettings />);
    expect(await screen.findByText(/test copy/i)).toBeInTheDocument();
    expect(screen.queryByDisplayValue(/whatsapp-webhook/)).not.toBeInTheDocument();
    expect(screen.queryByText(/staging Edge Function/i)).not.toBeInTheDocument();
  });
});

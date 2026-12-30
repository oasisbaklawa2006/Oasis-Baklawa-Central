import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { createFakeDb } from "@/test/fakeSupabaseWrites";
import AdminPricing from "../AdminPricing";

const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof createFakeDb> }));
vi.mock("@/integrations/supabase/client", async () => {
  h.db = (await import("@/test/fakeSupabaseWrites")).createFakeDb();
  return { supabase: h.db.client };
});
vi.mock("@/hooks/useScopedRealtimeSubscription", () => ({ useScopedRealtimeSubscription: () => undefined }));

const products = Array.from({ length: 120 }, (_, i) => ({ id: `p${i + 1}`, name: `Item ${String(i + 1).padStart(3, "0")}` }));

beforeEach(() => {
  h.db.reset();
  h.db.respondWith((call) => ({ data: call.table === "products" ? products : [] }));
});

it("shows 50 products at a time and pages through the rest", async () => {
  render(<AdminPricing />);
  expect(await screen.findByText("Item 001")).toBeInTheDocument();
  expect(screen.queryByText("Item 051")).not.toBeInTheDocument();
  expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByText("Item 051")).toBeInTheDocument();
  expect(screen.queryByText("Item 001")).not.toBeInTheDocument();
});

it("searches all products and returns to the first page", async () => {
  render(<AdminPricing />);
  await screen.findByText("Item 001");
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  fireEvent.change(screen.getByPlaceholderText("Search product or category..."), { target: { value: "Item 120" } });
  expect(screen.getByText("Item 120")).toBeInTheDocument();
  expect(screen.queryByText(/^Page \d/)).not.toBeInTheDocument();
});

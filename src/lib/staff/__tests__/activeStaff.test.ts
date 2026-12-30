import { describe, expect, it, vi } from "vitest";
import { loadActiveStaff } from "../activeStaff";

const rows = [
  { id: "aaaaaaaa-1111-4111-8111-111111111111", full_name: "Asha", name: null, email: "asha@example.test", role: "sales_executive" },
  { id: "bbbbbbbb-2222-4222-8222-222222222222", full_name: null, name: null, email: "finance@example.test", role: "finance_head" },
  { id: "cccccccc-3333-4333-8333-333333333333", full_name: null, name: null, email: null, role: "dispatch_manager" },
  { id: "dddddddd-4444-4444-8444-444444444444", full_name: "A Buyer", name: null, email: "b@example.test", role: "buyer" },
];
const query = { eq: () => query, is: () => query, order: () => Promise.resolve({ data: rows, error: null }) };

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => query }) } }));

describe("loadActiveStaff", () => {
  it("names a person by name, else login email, else short id, and leaves out non-staff", async () => {
    expect((await loadActiveStaff()).map((person) => person.name)).toEqual([
      "Asha (sales_executive)",
      "finance@example.test (finance_head)",
      "cccccccc (dispatch_manager)",
    ]);
  });
});

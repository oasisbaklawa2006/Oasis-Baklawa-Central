import { describe, expect, it, vi } from "vitest";
import { shelfLifeEnd } from "../tagPrint";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

describe("shelfLifeEnd", () => {
  it("adds the shelf life to the made-on date", () => {
    expect(shelfLifeEnd("2026-12-30", 7)).toBe("2027-01-06");
  });
  it("gives no date when the shelf life is not set", () => {
    expect(shelfLifeEnd("2026-12-30", null)).toBeNull();
    expect(shelfLifeEnd("2026-12-30", 0)).toBeNull();
  });
});

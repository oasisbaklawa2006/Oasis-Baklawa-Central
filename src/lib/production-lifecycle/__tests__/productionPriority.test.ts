import { describe, expect, it } from "vitest";
import { productionPriority } from "../productionPriority";

const now = Date.parse("2026-12-26T10:00:00+05:30");

describe("productionPriority", () => {
  it.each([["2026-12-20", "urgent"], ["2026-12-26", "urgent"], ["2026-12-27", "urgent"], ["2026-12-28", "normal"], ["2027-01-10", "normal"], [null, "normal"], ["soon", "normal"]])(
    "an order for %s is %s", (date, priority) => { expect(productionPriority(date, now)).toBe(priority); });
});

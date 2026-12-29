import { describe, expect, it } from "vitest";
import { dueOf } from "../dueDate";

// 29 Dec 2026, 23:30 in India (18:00 UTC).
const now = Date.parse("2026-12-29T18:00:00Z");

describe("dueOf", () => {
  it("counts factory calendar days", () => {
    expect(dueOf("2026-12-29", now)).toMatchObject({ days: 0, today: true, label: "Due today" });
    expect(dueOf("2026-12-27", now)).toMatchObject({ days: -2, late: true, label: "Overdue 2d" });
    expect(dueOf("2026-12-31", now)).toMatchObject({ days: 2, today: false, late: false, label: "Due 31 Dec" });
  });

  it("reads a timestamp in India time", () => {
    // 29 Dec 20:00 UTC is already 30 Dec in the factory.
    expect(dueOf("2026-12-29T20:00:00Z", now)).toMatchObject({ days: 1 });
  });

  it("says nothing when there is no usable date", () => {
    expect(dueOf(null, now)).toBeNull();
    expect(dueOf("not a date at all", now)).toBeNull();
  });
});

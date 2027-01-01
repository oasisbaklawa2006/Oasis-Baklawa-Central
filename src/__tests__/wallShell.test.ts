import { describe, expect, it } from "vitest";
import { WALL, WALL_STATUS } from "@/lib/tv/wallTheme";
import { source } from "./sources";

// Audit P1-04: one charcoal shell, one header and one status palette across the wall screens.
describe("wall shell", () => {
  it("is charcoal #0F1115", () => {
    expect(WALL.shell).toBe("#0F1115");
  });

  it.each(["components/tv/DepartmentWall.tsx", "components/stores/StoreWall.tsx", "pages/admin/ThreePgsTV.tsx", "pages/admin/PackingTV.tsx"])(
    "%s takes its background from the shared theme",
    (path) => { expect(source(path)).toMatch(/WALL\.shell/); },
  );

  it.each(["components/tv/DepartmentWall.tsx", "components/stores/StoreWall.tsx"])("%s uses the shared header and palette", (path) => {
    expect(source(path)).toContain("<WallHeader");
    expect(source(path)).toContain("WALL_STATUS");
  });

  it("names every status colour in words", () => {
    for (const status of Object.values(WALL_STATUS)) expect(status.label).toMatch(/[a-z]/i);
  });
});

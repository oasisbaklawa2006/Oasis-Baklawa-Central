import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Everything that draws on a factory wall. Text below 20px on the 1920 stage cannot be read from the floor. */
const WALL_FILES = [
  "src/components/tv/DepartmentWall.tsx",
  "src/components/tv/RoleStrip.tsx",
  "src/components/stores/StoreWall.tsx",
  "src/components/FactoryTVModule.tsx",
  "src/components/TvDeviceRoute.tsx",
  "src/pages/admin/PackingTV.tsx",
  "src/pages/admin/ThreePgsTV.tsx",
  "src/pages/admin/ReadyGoodsTV.tsx",
  "src/pages/admin/DispatchWallTV.tsx",
];

const TOO_SMALL = /\btext-(?:xs|sm|base|lg)\b|\btext-\[(?:1?\d(?:\.\d+)?)px\]|fontSize:\s*["']?1?\d(?:px)?\b/g;

describe("wall screen text", () => {
  it.each(WALL_FILES)("%s has nothing under 20px", (file) => {
    const found = readFileSync(file, "utf8").split("\n")
      .flatMap((line, index) => (line.match(TOO_SMALL) ?? []).map((hit) => `${index + 1}: ${hit}`));
    expect(found).toEqual([]);
  });
});

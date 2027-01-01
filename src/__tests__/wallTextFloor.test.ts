import { describe, expect, it } from "vitest";
import { source } from "./sources";

/** Everything that draws on a factory wall. Text below 20px on the 1920 stage cannot be read from the floor. */
const WALL_FILES = [
  "components/tv/DepartmentWall.tsx",
  "components/tv/RoleStrip.tsx",
  "components/tv/WallHeader.tsx",
  "components/stores/StoreWall.tsx",
  "components/FactoryTVModule.tsx",
  "components/TvDeviceRoute.tsx",
  "pages/admin/PackingTV.tsx",
  "pages/admin/ThreePgsTV.tsx",
  "pages/admin/ReadyGoodsTV.tsx",
  "pages/admin/DispatchWallTV.tsx",
];

const NAMED_SIZES = /\btext-(?:xs|sm|base|lg)\b/g;
const PIXEL_SIZES = /\btext-\[([\d.]+)px\]|fontSize:\s*["']?(\d+)/g;

function tooSmall(line: string): string[] {
  const pixels = [...line.matchAll(PIXEL_SIZES)].filter((hit) => Number(hit.slice(1).join("")) < 20).map((hit) => hit[0]);
  return [...(line.match(NAMED_SIZES) ?? []), ...pixels];
}

describe("wall screen text", () => {
  it.each(WALL_FILES)("%s has nothing under 20px", (file) => {
    const found = source(file).split("\n")
      .flatMap((line, index) => tooSmall(line).map((hit) => `${index + 1}: ${hit}`));
    expect(found).toEqual([]);
  });
});

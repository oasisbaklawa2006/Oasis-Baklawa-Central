import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const app = readFileSync("src/App.tsx", "utf8");

/** One wall screen per job: the old copies inside the menu send a TV to the real wall. */
describe("old TV addresses", () => {
  it.each([
    ["assembly-tv", "/tv/packing"],
    ["dispatch-tv", "/tv/dispatch"],
    ["rgs-tv", "/tv/rgs"],
    ["3pgs-tv", "/tv/3pgs"],
  ])("/admin/%s opens %s", (path, wall) => {
    expect(app).toContain(`<Route path="${path}" element={<Navigate to="${wall}" replace />} />`);
  });
});

import { FACTORY_OPERATIONS_ROUTES } from "@/lib/factoryOperationsRouteRegistry";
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

// The browser certification expects each current route to stay at its own address,
// so a redirected one must be recorded as a redirect.
describe("certification registry", () => {
  it("records no redirected wall address as a current screen", () => {
    const stale = FACTORY_OPERATIONS_ROUTES.filter(
      (entry) => entry.status === "FACTORY_CURRENT" && /^\/admin\/[a-z0-9-]+-tv$/.test(entry.route),
    );
    expect(stale.map((entry) => entry.route)).toEqual([]);
  });
});

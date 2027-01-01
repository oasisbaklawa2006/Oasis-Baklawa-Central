import { describe, expect, it } from "vitest";
import { isThreePgsLinkRefused } from "@/lib/threePgsMenu";

const LINKS = [
  "/admin/3pgs-procurement-queue",
  "/admin/3pgs-visibility",
  "/admin/3pgs-mobile-urgent",
  "/admin/3pcs-store",
];
const refused = (role: string) => LINKS.filter((link) => isThreePgsLinkRefused(link, role));

describe("3PGS menu links follow the screen guards", () => {
  it("does not offer Ready Goods staff the operator screens that send them back", () => {
    expect(refused("store_ready_goods")).toEqual([
      "/admin/3pgs-procurement-queue",
      "/admin/3pgs-mobile-urgent",
      "/admin/3pcs-store",
    ]);
  });

  it("does not offer the 3PGS operator the satellite view that redirects to their queue", () => {
    expect(refused("store_3rd_party")).toEqual(["/admin/3pgs-visibility"]);
  });

  it("offers an admin every screen except the view that sends operators to their queue", () => {
    expect(refused("super_admin")).toEqual(["/admin/3pgs-visibility"]);
    expect(isThreePgsLinkRefused("/admin/inventory", "store_ready_goods")).toBe(false);
  });
});

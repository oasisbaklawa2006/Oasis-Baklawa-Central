import { describe, expect, it } from "vitest";
import { getRoleHomeDefinition, getVisibleRoleHomeCards } from "./roleHome";

describe("App-Verse role-aware Home model", () => {
  it("gives finance roles finance-first work", () => {
    const home = getRoleHomeDefinition("FINANCE_HEAD");
    expect(home.title).toBe("Finance today");
    expect(home.cards[0]?.moduleKey).toBe("finance");
  });

  it("keeps production roles narrowly focused", () => {
    const cards = getVisibleRoleHomeCards("HOD_BAKERY", ["dashboard", "production", "orders"]);
    expect(cards.map((card) => card.key)).toEqual(["production", "orders"]);
  });

  it("keeps shop-floor production roles out of executive home", () => {
    const home = getRoleHomeDefinition("PROD_CHOCOLATE");
    expect(home.title).toBe("Production today");
  });

  it("gives catalogue contributors catalogue-only work", () => {
    const cards = getVisibleRoleHomeCards("CATALOGUE_CONTRIBUTOR", ["dashboard", "products"]);
    expect(cards.map((card) => card.moduleKey)).toEqual(["products", "products", "products"]);
  });

  it("does not surface cards outside the caller module set", () => {
    const cards = getVisibleRoleHomeCards("OPERATIONS_MANAGER", ["dashboard", "production"]);
    expect(cards.every((card) => ["dashboard", "production"].includes(card.moduleKey))).toBe(true);
  });

  it("allows super access to the complete executive Home set", () => {
    const cards = getVisibleRoleHomeCards("SUPER_ADMIN", ["*"]);
    expect(cards.length).toBeGreaterThanOrEqual(6);
  });

  it("does not link executive or operations home cards to quarantined command surfaces", () => {
    for (const role of ["SUPER_ADMIN", "OPERATIONS_MANAGER"]) {
      const routes = getVisibleRoleHomeCards(role, ["*"]).map((card) => card.route);
      expect(routes).not.toContain("/admin/execution-command-center");
      expect(routes).not.toContain("/admin/inventory-risk-board");
      expect(routes).not.toContain("/admin/inventory-command-center");
    }
    expect(getVisibleRoleHomeCards("STORE_READY_GOODS", ["dashboard", "inventory", "production"]).map((c) => c.route)).toEqual([
      "/admin/ready-goods",
      "/admin/production-demand-planner",
    ]);
  });

  it("keeps security and gate roles limited to the gate surface", () => {
    for (const role of ["SECURITY_CONTROL", "GATE_SECURITY"]) {
      const cards = getVisibleRoleHomeCards(role, ["dashboard", "packing"]);
      expect(cards).toHaveLength(1);
      expect(cards[0]?.route).toBe("/security-gate");
    }
  });

  it("keeps dedicated TV roles action-free", () => {
    expect(getRoleHomeDefinition("TV_DISPLAY").cards).toEqual([]);
  });

  it.each(["DISPATCH_MANAGER", "DISPATCH_INCHARGE", "DISPATCH_HEAD"])(
    "keeps %s on governed dispatch workflow routes only",
    (role) => {
      const cards = getVisibleRoleHomeCards(role, ["dashboard", "packing", "dispatch"]);
      expect(cards.map((card) => card.route)).toEqual([
        "/admin/golden-chain-operator",
        "/admin/dispatch-mgmt",
        "/admin/dispatch-readiness",
        "/admin/dispatch-completion",
        "/admin/dispatch-finalization",
      ]);
      expect(cards.some((card) => card.route.includes("order-management"))).toBe(false);
      expect(cards.some((card) => card.route.includes("scan-timeline"))).toBe(false);
      expect(cards.some((card) => card.route === "/security-gate")).toBe(false);
    },
  );
});

import { describe, expect, it } from "vitest";
import { ROLE_MODULE_ACCESS, getAllowedModulesForRole } from "./roleAccess";
import { isAuthorizedForAdminPath } from "./routeAccess";
import { getVisibleWorkspaces } from "./workspaceLanding";
import { getRoleDestination } from "@/lib/auth-routing";

describe("workspace tabs", () => {
  it.each(Object.keys(ROLE_MODULE_ACCESS))("%s is only offered screens it may open", (role) => {
    for (const workspace of getVisibleWorkspaces(getAllowedModulesForRole(role), role)) {
      expect(isAuthorizedForAdminPath(workspace.landingPath, role)).toBe(true);
    }
  });

  it("does not offer Finance the Customers tab it cannot open", () => {
    const keys = getVisibleWorkspaces(getAllowedModulesForRole("FINANCE_HEAD"), "FINANCE_HEAD").map((w) => w.key);
    expect(keys).not.toContain("customers-sales");
    expect(keys).toContain("orders-finance");
  });

  it("sends wall screen accounts to a wall, not an admin page", () => {
    expect(getRoleDestination("TV_DISPLAY")).toBe("/tv/dispatch");
    expect(getRoleDestination("TV_ASSEMBLY")).toBe("/tv/packing");
  });
});

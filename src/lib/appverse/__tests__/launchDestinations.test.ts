import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  getLaunchDestination,
  getVisibleLaunchDestinations,
  LAUNCH_DESTINATIONS,
  type LaunchDestinationContext,
} from "../launchDestinations";

function ctx(overrides: Partial<LaunchDestinationContext> = {}): LaunchDestinationContext {
  return { allowedModules: [], role: null, whatsAppPermissions: new Set(), ...overrides };
}

/**
 * This module keeps its own copy of App.tsx's OPERATIONS_CONTROLLER_ROLES
 * (see the comment on that set) rather than importing it. Reconcile the two
 * here, the same way macroOrderDispatchClosure.test.ts reconciles other
 * duplicated route/role facts against App.tsx's own source.
 */
function readAppTsxOperationsControllerRoles(): Set<string> {
  const source = readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8");
  const staffMatch = source.match(/const ADMIN_STAFF_ROLES = \[([\s\S]*?)\];/);
  if (!staffMatch) throw new Error("ADMIN_STAFF_ROLES not found in App.tsx");
  const excludedMatch = source.match(
    /OPERATIONS_CONTROLLER_ROLES = ADMIN_STAFF_ROLES\.filter\(\s*\(role\) => !\[([\s\S]*?)\]\.includes\(role\)/,
  );
  if (!excludedMatch) throw new Error("OPERATIONS_CONTROLLER_ROLES filter not found in App.tsx");

  const extractQuoted = (block: string) => [...block.matchAll(/"([A-Z0-9_]+)"/g)].map((m) => m[1]);
  const staffRoles = extractQuoted(staffMatch[1]).concat(staffMatch[1].includes("ADMIN_ONLY_ROLES") ? ["SUPER_ADMIN", "ADMIN"] : []);
  const excluded = new Set(extractQuoted(excludedMatch[1]));
  return new Set(staffRoles.filter((role) => !excluded.has(role)));
}

describe("launchDestinations (L01)", () => {
  it("keeps OPERATIONS_CONTROLLER_ROLES in sync with App.tsx's own source", () => {
    const fromAppTsx = readAppTsxOperationsControllerRoles();
    const handheld = getLaunchDestination("handheld");
    expect(handheld).toBeDefined();
    for (const role of fromAppTsx) {
      expect(handheld!.isVisible(ctx({ role }))).toBe(true);
    }
    for (const excluded of ["DISPATCH_MANAGER", "DISPATCH_INCHARGE", "DISPATCH_HEAD", "PACKING_SUPERVISOR"]) {
      expect(fromAppTsx.has(excluded)).toBe(false);
      expect(handheld!.isVisible(ctx({ role: excluded }))).toBe(false);
    }
  });

  it("shows nothing for a role/module context granted no destinations (L04 precondition)", () => {
    expect(getVisibleLaunchDestinations(ctx())).toEqual([]);
  });

  it("gates Order Management on the orders module only", () => {
    const destination = getLaunchDestination("order-management")!;
    expect(destination.isVisible(ctx({ allowedModules: ["orders"] }))).toBe(true);
    expect(destination.isVisible(ctx({ allowedModules: ["accounts"] }))).toBe(false);
  });

  it("gates WhatsApp Inbox on both the support module and the wa.intake.read permission", () => {
    const destination = getLaunchDestination("whatsapp-inbox")!;
    expect(destination.isVisible(ctx({ allowedModules: ["support"], whatsAppPermissions: new Set(["wa.intake.read"]) }))).toBe(true);
    expect(destination.isVisible(ctx({ allowedModules: ["support"] }))).toBe(false);
    expect(destination.isVisible(ctx({ whatsAppPermissions: new Set(["wa.intake.read"]) }))).toBe(false);
  });

  it("marks Trace as a separate-session destination and every in-session one as in_session", () => {
    expect(getLaunchDestination("trace")!.kind).toBe("separate_session");
    for (const destination of LAUNCH_DESTINATIONS.filter((d) => d.key !== "trace")) {
      expect(destination.kind).toBe("in_session");
    }
  });

  it("grants every allowed-module destination when the role has the '*' wildcard", () => {
    const visible = getVisibleLaunchDestinations(
      ctx({ allowedModules: ["*"] as never, whatsAppPermissions: new Set(["wa.intake.read"]), role: "SUPER_ADMIN" }),
    );
    expect(visible.map((d) => d.key).sort()).toEqual(LAUNCH_DESTINATIONS.map((d) => d.key).sort());
  });
});

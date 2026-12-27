import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import {
  AUTHORITATIVE_PACKING_RELATIONS,
  GOVERNED_PACKING_CARTON_DPL_RPCS,
  LEGACY_PACKING_RELATIONS_BLOCKED,
  PACKING_MUTATION_SURFACE,
  PACKING_READ_ONLY_SURFACES,
} from "../packingAuthorityBoundary";

const ROOT = join(import.meta.dirname, "../../..");

const SRC_FILES: Record<string, string> = {
  "pages/admin/CartonExplorer.tsx": join(ROOT, "pages/admin/CartonExplorer.tsx"),
  "pages/admin/ScanTimeline.tsx": join(ROOT, "pages/admin/ScanTimeline.tsx"),
  "pages/admin/DispatchTV.tsx": join(ROOT, "pages/admin/DispatchTV.tsx"),
  "pages/admin/DispatchManagement.tsx": join(ROOT, "pages/admin/DispatchManagement.tsx"),
  "pages/admin/AdminPackingDispatch.tsx": join(ROOT, "pages/admin/AdminPackingDispatch.tsx"),
  "components/dispatch/StartShipmentCard.tsx": join(ROOT, "components/dispatch/StartShipmentCard.tsx"),
  "hooks/useCartonExplorer.ts": join(ROOT, "hooks/useCartonExplorer.ts"),
};

const DIRECT_WRITE_OPS = ["insert", "update", "upsert", "delete"] as const;

function readSrc(relative: string): string {
  const absolute = SRC_FILES[relative];
  if (!absolute) {
    throw new Error(`Unexpected source path: ${relative}`);
  }
  return readFileSync(absolute, "utf8");
}

function assertNoDirectRelationMutation(
  src: string,
  relation: string,
  ops: readonly (typeof DIRECT_WRITE_OPS)[number][] = DIRECT_WRITE_OPS,
): void {
  for (const op of ops) {
    expect(src).not.toContain(`from("${relation}").${op}`);
    expect(src).not.toContain(`from('${relation}').${op}`);
  }
}

describe("Point92 Central packing/carton/DPL authority boundary", () => {
  it("readSrc rejects paths outside the allowlist", () => {
    expect(() => readSrc("../package.json")).toThrow(/Unexpected source path/);
  });

  it("declares DispatchManagement as the sole mutation surface", () => {
    expect(PACKING_MUTATION_SURFACE).toBe("DispatchManagement");
    expect(PACKING_READ_ONLY_SURFACES).toContain("CartonExplorer");
    expect(PACKING_READ_ONLY_SURFACES).toContain("ScanTimeline");
    expect(PACKING_READ_ONLY_SURFACES).toContain("DispatchTV");
  });

  it("lists the full governed Core RPC chain", () => {
    expect(GOVERNED_PACKING_CARTON_DPL_RPCS).toEqual([
      "create_b2b_dispatch_consignment",
      "open_b2b_dispatch_carton",
      "record_b2b_dispatch_carton_item_scan",
      "record_b2b_dispatch_carton_evidence",
      "lock_b2b_dispatch_carton",
      "create_b2b_dispatch_packing_list",
      "supersede_b2b_dispatch_packing_list",
      "submit_b2b_dispatch_packing_list_to_finance",
    ]);
  });

  it("CartonExplorer is read-only — no governed RPC or direct writes", () => {
    const src = readSrc("pages/admin/CartonExplorer.tsx");
    for (const rpc of GOVERNED_PACKING_CARTON_DPL_RPCS) {
      expect(src).not.toContain(rpc);
    }
    for (const relation of [...AUTHORITATIVE_PACKING_RELATIONS, ...LEGACY_PACKING_RELATIONS_BLOCKED]) {
      assertNoDirectRelationMutation(src, relation);
    }
    expect(src).toContain("Read-only");
    expect(src).toContain("useCartonExplorer");
  });

  it("ScanTimeline remains read-only for packing mutations", () => {
    const src = readSrc("pages/admin/ScanTimeline.tsx");
    for (const rpc of GOVERNED_PACKING_CARTON_DPL_RPCS) {
      expect(src).not.toContain(rpc);
    }
  });

  it("DispatchTV remains read-only for packing mutations", () => {
    const src = readSrc("pages/admin/DispatchTV.tsx");
    for (const rpc of GOVERNED_PACKING_CARTON_DPL_RPCS) {
      expect(src).not.toContain(rpc);
    }
    expect(src).not.toMatch(/from\(["']b2b_dispatch_/);
  });

  it("DispatchManagement owns the governed RPC chain exclusively among packing surfaces", () => {
    const page = readSrc("pages/admin/DispatchManagement.tsx");
    expect(page).toContain("<StartShipmentCard");
    const dispatch = page + readSrc("components/dispatch/StartShipmentCard.tsx");
    for (const rpc of GOVERNED_PACKING_CARTON_DPL_RPCS) {
      expect(dispatch).toContain(rpc);
    }
    const cartonExplorer = readSrc("pages/admin/CartonExplorer.tsx");
    expect(cartonExplorer).not.toContain("dispatchGovernedRpc");
  });

  it("AdminPackingDispatch writes no cartons, packing lists or legacy dispatch rows", () => {
    const packing = readSrc("pages/admin/AdminPackingDispatch.tsx");
    expect(packing).toContain("B2B_DISPATCH_MANAGEMENT_ROUTE");
    for (const rpc of GOVERNED_PACKING_CARTON_DPL_RPCS) expect(packing).not.toContain(rpc);
    for (const relation of LEGACY_PACKING_RELATIONS_BLOCKED) {
      assertNoDirectRelationMutation(packing, relation, ["insert"]);
    }
  });

  it("CartonExplorer no longer advertises internal preview-only mode", () => {
    const src = readSrc("pages/admin/CartonExplorer.tsx");
    expect(src).not.toContain("Internal preview");
    expect(src).not.toContain("not live data");
    expect(src).toContain("b2b_dispatch");
  });

  it("useCartonExplorer reads governed relations only", () => {
    expect(existsSync(SRC_FILES["hooks/useCartonExplorer.ts"])).toBe(true);
    const hook = readSrc("hooks/useCartonExplorer.ts");
    expect(hook).toContain("b2b_dispatch_shipment_execution_view");
    expect(hook).toContain("b2b_dispatch_cartons");
    expect(hook).not.toMatch(/\.rpc\(/);
  });
});

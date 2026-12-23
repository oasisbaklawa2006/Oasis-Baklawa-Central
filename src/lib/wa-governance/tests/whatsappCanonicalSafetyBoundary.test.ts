import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isWaWebhookAutoOrderWritesEnabled,
  isWaWebhookOwnerReassignmentEnabled,
} from "@/config/waFlags";
import {
  scanProtectedWhatsappCommercialMutations,
} from "@/lib/wa-governance/stage1PostgrestWriteScan";

const REPO_ROOT = join(import.meta.dirname, "../../../..");

function readRepoFile(pathFromRoot: string): string {
  return readFileSync(join(REPO_ROOT, pathFromRoot), "utf8");
}

describe("WhatsApp canonical safety boundary", () => {
  it("permanently disables legacy webhook commercial mutation switches", () => {
    const hostileEnv = () => "true";
    expect(isWaWebhookAutoOrderWritesEnabled(hostileEnv)).toBe(false);
    expect(isWaWebhookOwnerReassignmentEnabled(hostileEnv)).toBe(false);
  });

  it("routes the retired Central Pool path to the governed composition hub", () => {
    const app = readRepoFile("src/App.tsx");
    expect(app).not.toMatch(/import\("\.\/pages\/admin\/CentralOrderPool\.tsx"\)/);
    expect(app).toMatch(/path="central-pool"[\s\S]*?<CentralOrderPoolCommandCentre\s*\/>/);
    expect(app).not.toContain('<Route path="central-pool" element={<Navigate to="/admin/operator-inbox" replace />} />');
  });

  it("removes commercial-table promotion writes from Central Pool", () => {
    const path = "src/pages/admin/CentralOrderPool.tsx";
    expect(
      scanProtectedWhatsappCommercialMutations(readRepoFile(path), path),
    ).toEqual([]);
    expect(readRepoFile(path)).toContain("Central Pool promotion is retired");
  });

  it("does not host stale Banyan or webhook edge sources in Central", () => {
    expect(existsSync(join(REPO_ROOT, "supabase/functions/banyan-central-parser"))).toBe(false);
    expect(existsSync(join(REPO_ROOT, "supabase/functions/whatsapp-webhook"))).toBe(false);
  });
});

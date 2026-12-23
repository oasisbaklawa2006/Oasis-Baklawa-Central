import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard: the order-tools placeholders sit as siblings of the conversation column inside an
 * `lg:flex-row`. A bare `w-full shrink-0` there takes the whole row and squeezes the conversation to zero
 * width on desktop, so every closed/collapsed variant must carry a bounded desktop width.
 */
describe("WhatsAppInbox order-tools placeholder layout", () => {
  const source = readFileSync(join(process.cwd(), "src/components/WhatsAppInbox.tsx"), "utf8");

  it("bounds the closed order-tools control on desktop", () => {
    const line = source.split("\n").find((l) => l.includes("data-operator-inbox-order-tools-closed"));
    expect(line).toBeDefined();
    expect(line).toContain("lg:w-80");
  });

  it("bounds the collapsed insights control on desktop", () => {
    const marker = ") : !insightsAsideExpanded ? (";
    const at = source.indexOf(marker);
    expect(at).toBeGreaterThan(-1);
    const next = source.slice(at, at + 400).split("\n")[1] ?? "";
    expect(next).toContain("lg:w-80");
  });

  it("drops stale owner labels when the ownership lookup fails", () => {
    const at = source.indexOf("setTeamOwnerLabels(labels)");
    expect(at).toBeGreaterThan(-1);
    const afterLookup = source.slice(at, at + 700);
    expect(afterLookup).toContain("setTeamOwnerLabels(new Map())");
  });

  it("keeps load warnings until replacement packets are ready, so a failed silent refresh stays flagged", () => {
    const start = source.indexOf("const loadPackets = useCallback(");
    const firstAwait = source.indexOf("await ", start);
    expect(start).toBeGreaterThan(-1);
    expect(firstAwait).toBeGreaterThan(start);
    // No clearing of the warnings before the first await (i.e. before the refresh has succeeded).
    expect(source.slice(start, firstAwait)).not.toContain("setMessagesBatchWarnings([])");
    // On success the warnings are replaced unconditionally (an empty list clears them).
    expect(source).toContain("setMessagesBatchWarnings([...batchMessageErrors, ...governanceWarnings, ...replyBatch.errors]);");
  });
});

import { readFileSync } from "node:fs";
import { render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { useTitleFromHeading } from "@/hooks/useTitleFromHeading";
import { source } from "./sources";

function Shell({ heading }: { heading: string }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  useTitleFromHeading(node);
  return <main ref={setNode}><h1>{heading}</h1></main>;
}

// Audit P1-10, P1-11, P2-05, P3-01.
describe("admin shell layout rules", () => {
  it("names the browser tab after the page heading", async () => {
    const view = render(<Shell heading="Factory Stock" />);
    await waitFor(() => expect(document.title).toBe("Factory Stock · Oasis Central"));
    view.rerender(<Shell heading="Audit Trail" />);
    await waitFor(() => expect(document.title).toBe("Audit Trail · Oasis Central"));
  });

  it.each(["pages/admin/AdminAnnouncements.tsx", "pages/admin/AdminGiftingEnquiries.tsx"])("%s has a page heading", (path) => {
    expect(source(path)).toMatch(/<h1\b/);
  });

  it.each(["pages/admin/ThreePgsProcurementQueue.tsx", "pages/admin/AssemblyTV.tsx"])("%s adds no second h1 where it is embedded", (path) => {
    expect(source(path)).not.toMatch(/<h1\b/);
  });

  it("retires the old department screen", () => {
    expect(source("App.tsx")).toMatch(/path="department" element=\{<Navigate to="\/department-head" replace \/>\}/);
  });

  it("gives Finance the standard light header", () => {
    expect(source("pages/admin/AdminFinance.tsx")).not.toMatch(/bg-slate-900 text-white pt-8/);
  });

  it("names the help button", () => {
    expect(source("components/AdminHelpSidebar.tsx")).toContain('aria-label="Help"');
  });

  it("keeps staff text at 12px or more", () => {
    expect(readFileSync("src/index.css", "utf8")).toMatch(/\.appverse-shell :is\([^)]*text-\\\[9px\\\][^)]*\)\s*\{\s*font-size: 12px/);
  });
});

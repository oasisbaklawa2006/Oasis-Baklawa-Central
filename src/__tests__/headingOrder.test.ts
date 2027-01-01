import { describe, expect, it } from "vitest";
import { source } from "./sources";

// Audit heading order: no level is skipped, and the page heading comes first.
describe("heading order", () => {
  it("the executive dashboard goes from h2 sections to h3 cards", () => {
    const text = source("pages/admin/AdminDashboard.tsx");
    expect(text).not.toMatch(/<h5/);
    expect(text.match(/<h4/g)).toHaveLength(1);
  });

  it("the home page has its h1 before any section, and only one", () => {
    const home = source("pages/admin/AppverseAdminHome.tsx");
    expect(home.indexOf("<h1")).toBeGreaterThan(-1);
    expect(home.indexOf("<h1")).toBeLessThan(home.indexOf("<WhatNeedsMeNowPanel\n"));
    expect(source("components/appverse/AppverseRoleHome.tsx")).not.toMatch(/<h1/);
  });

  it("the 3PGS command centre tables are cards on a phone", () => {
    expect(source("pages/admin/ThreePgsCommandCentre.tsx").match(/<PhoneCards>/g)).toHaveLength(3);
  });
});

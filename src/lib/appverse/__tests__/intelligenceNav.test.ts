import { describe, expect, it } from "vitest";
import { getVisibleIntelligenceTools, INTELLIGENCE_COMPETENCIES, INTELLIGENCE_TOOLS } from "../intelligenceNav";

describe("intelligenceNav", () => {
  it("lists all six competencies (I02-I07) with distinct routes", () => {
    expect(INTELLIGENCE_COMPETENCIES).toHaveLength(6);
    const routes = new Set(INTELLIGENCE_COMPETENCIES.map((c) => c.route));
    expect(routes.size).toBe(6);
  });

  it("grants every tool when the role has the '*' wildcard", () => {
    const visible = getVisibleIntelligenceTools(["*"] as never);
    expect(visible.map((t) => t.key).sort()).toEqual(INTELLIGENCE_TOOLS.map((t) => t.key).sort());
  });

  it("shows no tools for a role with no module grants", () => {
    expect(getVisibleIntelligenceTools([])).toEqual([]);
  });

  it("gates Audit Log on the audit module only", () => {
    const visible = getVisibleIntelligenceTools(["audit"] as never);
    expect(visible.map((t) => t.key)).toEqual(["E04"]);
  });
});

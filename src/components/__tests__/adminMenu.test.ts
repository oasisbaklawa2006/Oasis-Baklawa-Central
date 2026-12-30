import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("lists every destination in the admin menu only once", () => {
  const source = readFileSync(resolve(process.cwd(), "src/components/AdminLayout.tsx"), "utf8");
  const destinations = [...source.matchAll(/\{ to: "([^"]+)"/g)].map((match) => match[1]);
  expect(destinations.length).toBeGreaterThan(20);
  expect(destinations.filter((to, index) => destinations.indexOf(to) !== index)).toEqual([]);
});

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/index.css", "utf8");
const rootStart = css.indexOf(":root");
const shellStart = css.indexOf(".appverse-shell {");
const blocks = { buyer: css.slice(rootStart, shellStart), staff: css.slice(shellStart, css.indexOf("}", shellStart)) };

function token(block: string, name: string): [number, number, number] {
  const match = block.match(new RegExp(`--${name}:\\s*([\\d.]+) ([\\d.]+)% ([\\d.]+)%`));
  if (!match) throw new Error(`missing --${name}`);
  return [Number(match[1]), Number(match[2]) / 100, Number(match[3]) / 100];
}

function luminance([h, s, l]: [number, number, number]): number {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.tsx$/.test(name) ? [path] : [];
  });
}

describe("gold text", () => {
  it.each(Object.entries(blocks))("%s pages read at 4.5:1 or better on every light surface", (_name, block) => {
    const gold = luminance(token(block, "primary-text"));
    for (const surface of ["background", "card", "muted"]) {
      expect((luminance(token(block, surface)) + 0.05) / (gold + 0.05), surface).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("is never written as a raw light-gold colour, faded, or put under white", () => {
    const bad = /text-\[#C5A059\]|\btext-primary\/\d+|bg-\[#C5A059\](?![\/\w])[^"'`]*\btext-white\b/gi;
    const found = sources("src").flatMap((file) => (readFileSync(file, "utf8").match(bad) ?? []).map((hit) => `${file}: ${hit}`));
    expect(found).toEqual([]);
  });
});

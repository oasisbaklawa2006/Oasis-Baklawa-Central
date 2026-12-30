import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/index.css"), "utf8");
const root = css.slice(css.indexOf(":root"), css.indexOf(".appverse-shell {"));

const tokens = new Map(
  [...root.matchAll(/--([\w-]+):\s*([\d.]+) ([\d.]+)% ([\d.]+)%/g)].map((match) => [
    match[1],
    [Number(match[2]), Number(match[3]) / 100, Number(match[4]) / 100],
  ]),
);

function luminance(token: string): number {
  const hsl = tokens.get(token);
  if (!hsl) throw new Error(`missing --${token}`);
  const [h, s, l] = hsl;
  const channel = (n: number): number => {
    const k = (n + h / 30) % 12;
    const value = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

describe("text on the gold buttons", () => {
  it.each(["primary", "accent"])("is readable on %s", (token) => {
    expect(contrast(token, `${token}-foreground`)).toBeGreaterThanOrEqual(4.5);
  });
});

/** Every source file as text, keyed by its path under src. Used by tests that check what screens say. */
const files = import.meta.glob(["../**/*.{ts,tsx}", "!../**/__tests__/**"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export const SOURCES: ReadonlyMap<string, string> = new Map(
  Object.entries(files).map(([path, text]) => [path.replace(/^\.\.\//, ""), text]),
);

export function source(path: string): string {
  const text = SOURCES.get(path);
  if (!text) throw new Error(`no source text for ${path}`);
  return text;
}

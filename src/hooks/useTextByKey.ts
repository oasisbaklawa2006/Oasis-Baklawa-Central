import { useState } from "react";

/** What someone typed in a list of inputs, kept per row id. */
export function useTextByKey() {
  const [entries, setEntries] = useState<ReadonlyMap<string, string>>(new Map());
  return {
    get: (key: string, fallback = "") => entries.get(key) ?? fallback,
    set: (key: string, text: string) => { setEntries((current) => new Map(current).set(key, text)); },
    clear: () => { setEntries(new Map()); },
  };
}

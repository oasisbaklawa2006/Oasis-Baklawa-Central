import { Children, useState, type ReactNode } from "react";

/** Keeps a long list short: the first few rows, then one button for the rest. */
export default function ShowFirst({ children, count = 5, inList = false }: { children: ReactNode; count?: number; inList?: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const rows = Children.toArray(children);
  const Wrapper = inList ? "li" : "div";

  return (
    <>
      {showAll ? rows : rows.slice(0, count)}
      {rows.length > count && (
        <Wrapper className="col-span-full">
          <button
            type="button"
            aria-expanded={showAll}
            onClick={() => {
              setShowAll((open) => !open);
            }}
            className="min-h-12 w-full rounded-xl border border-border bg-background px-4 text-sm font-semibold hover:bg-muted"
          >
            {showAll ? "Show fewer" : `Show all ${rows.length}`}
          </button>
        </Wrapper>
      )}
    </>
  );
}

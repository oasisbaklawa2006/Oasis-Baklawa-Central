import { useEffect, useRef, type ReactNode } from "react";

/** On a phone, shows each table row as a card with every value under its column name (see .phone-cards). */
export function PhoneCards({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = box.current;
    if (!node) return;
    const label = () => {
      for (const table of node.querySelectorAll("table")) {
        const names = [...table.querySelectorAll("thead th")].map((cell) => cell.textContent.trim());
        for (const row of table.querySelectorAll("tbody tr")) {
          [...row.children].forEach((cell, index) => {
            cell.setAttribute("data-label", cell.hasAttribute("colspan") ? "" : names.at(index) ?? "");
          });
        }
      }
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(node, { subtree: true, childList: true });
    return () => {
      observer.disconnect();
    };
  }, []);
  return <div ref={box} className="phone-cards">{children}</div>;
}

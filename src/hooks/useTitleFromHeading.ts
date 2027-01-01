import { useEffect } from "react";

/** Names the browser tab after the page's h1, so tabs and history can be told apart. */
export function useTitleFromHeading(container: HTMLElement | null) {
  useEffect(() => {
    if (!container) return;
    const update = () => {
      const heading = container.querySelector("h1")?.textContent.trim();
      document.title = heading ? `${heading} · Oasis Central` : "Oasis Central";
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(container, { subtree: true, childList: true, characterData: true });
    return () => {
      observer.disconnect();
    };
  }, [container]);
}

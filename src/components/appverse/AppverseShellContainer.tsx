import { createContext, useContext } from "react";

/**
 * The .appverse-shell DOM node (set by AdminLayout). Every Olive/Earth
 * token -- the shadcn semantic tokens, --ops-*, and --font-* -- is scoped
 * to this class, not :root, so Buyer/Customer surfaces stay untouched.
 * Radix Dialog/Sheet portals mount to document.body by default, which is
 * outside this node, so any appverse dialog/sheet must pass this as its
 * `container` prop or its styling silently falls back to the unscoped
 * global tokens.
 */
const AppverseShellContainerContext = createContext<HTMLElement | null>(null);

export const AppverseShellContainerProvider = AppverseShellContainerContext.Provider;

export function useAppverseShellContainer(): HTMLElement | null {
  return useContext(AppverseShellContainerContext);
}

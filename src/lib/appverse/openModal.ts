/**
 * True while any Radix modal dialog/alert dialog is open. Radix marks the rest of the page `aria-hidden` while a
 * modal is open, so the command palette (mounted inside the shell) must not open over one: it would sit inside a
 * hidden subtree and be invisible to assistive technology.
 */
export function hasOpenModalDialog(root: ParentNode = document): boolean {
  return root.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]') !== null;
}

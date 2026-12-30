import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

type DrillOverlayProps = {
  title: string;
  items: { label: string; value: string | number }[];
  onClose: () => void;
};

/** Dashboard drill-down. A real dialog so it works from the keyboard. */
export function DrillOverlay({ title, items, onClose }: DrillOverlayProps) {
  // No DialogTrigger here, so remember who opened it to hand focus back.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* Portal inside the admin shell so its colour tokens still apply. */}
      <DialogContent
        container={document.querySelector<HTMLElement>(".appverse-shell")}
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener?.focus();
        }}
        className="w-[calc(100%-2rem)] max-w-md rounded-2xl bg-card"
      >
        <DialogTitle className="font-display text-lg text-foreground">{title}</DialogTitle>
        <div className="space-y-2">
          {items.map((item) => (
            <div key={item.label} className="flex items-center justify-between py-2 px-3 rounded-lg bg-muted/50">
              <span className="text-sm font-ui text-foreground">{item.label}</span>
              <span className="text-sm font-number font-semibold text-foreground">{item.value}</span>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

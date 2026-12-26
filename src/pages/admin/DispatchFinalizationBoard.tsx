import { useState } from "react";
import { Truck } from "lucide-react";
import { DeliveryProofPanel } from "@/components/admin/DeliveryProofPanel";
import { DispatchProofPanel } from "@/components/admin/DispatchProofPanel";

/** Closes orders after the gate: record how the goods left, mark the order dispatched, then confirm the delivery. */
export default function DispatchFinalizationBoard() {
  const [recordedDispatches, setRecordedDispatches] = useState(0);
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 pb-24">
      <header className="flex items-center gap-3 border-b border-border pb-4">
        <Truck className="h-7 w-7 text-primary" aria-hidden />
        <div>
          <h1 className="text-xl font-bold tracking-tight">After the gate</h1>
          <p className="text-sm text-muted-foreground">Record how the goods left, then confirm that they arrived.</p>
        </div>
      </header>
      <DispatchProofPanel onRecorded={() => { setRecordedDispatches((count) => count + 1); }} />
      <DeliveryProofPanel refreshKey={recordedDispatches} />
    </div>
  );
}

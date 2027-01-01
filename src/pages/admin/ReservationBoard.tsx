import { ListOrdered } from "lucide-react";
import { ReservationGovernancePanel } from "@/components/admin/ReservationGovernancePanel";

export default function ReservationBoard() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 pb-24">
      <header className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        <ListOrdered className="h-7 w-7 text-primary" aria-hidden />
        <h1 className="text-xl font-bold tracking-tight">Reservation board</h1>
      </header>
      <p className="text-sm text-muted-foreground">
        Check stock and reservations for dispatched orders. New reservations are made in{" "}
        <a href="/admin/ready-goods" className="underline">
          Ready Goods
        </a>
        .
      </p>

      <ReservationGovernancePanel />
    </div>
  );
}

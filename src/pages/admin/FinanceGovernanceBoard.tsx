import { Landmark } from "lucide-react";
import { Link } from "react-router-dom";
import FinanceHoldsPanel from "@/components/admin/FinanceHoldsPanel";
import OperationsClearancePanel from "@/components/admin/OperationsClearancePanel";

export const FORBIDDEN_FINANCE_UI_LABELS = [
  "Capture Payment",
  "Generate Invoice",
  "E-Way Bill",
  "Mark Dispatched",
  "Dispatch Complete",
  "Deduct Stock",
] as const;

export default function FinanceGovernanceBoard() {
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 pb-24">
      <header className="flex flex-wrap items-center gap-2 border-b border-border pb-4">
        <Landmark className="h-7 w-7 text-primary" aria-hidden />
        <h1 className="text-xl font-bold tracking-tight">Finance governance</h1>
      </header>

      <p className="text-sm text-muted-foreground">
        Place and release order holds here. Operations clearance is granted in{" "}
        <Link to="/admin/finance" className="underline">
          Finance
        </Link>
        , and can be withdrawn below.
      </p>

      <FinanceHoldsPanel />
      <OperationsClearancePanel />
    </div>
  );
}

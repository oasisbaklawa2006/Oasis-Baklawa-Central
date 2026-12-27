import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { OrderDocumentField } from "@/components/admin/OrderDocumentField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { coreErrorText } from "@/lib/coreErrorText";
import { recordVerifiedPayment } from "@/lib/order-authority/recordVerifiedPayment";

const MODES = ["Bank transfer", "UPI", "Cheque", "Cash"] as const;

/** Records the balance the customer paid after packing. Core works out whether it settles the order. */
export function BalancePaymentForm({ orderId, piId, commercialVersionId, balanceDue, actorId, onRecorded }: {
  orderId: string;
  piId: string;
  commercialVersionId: string;
  balanceDue: number;
  actorId: string;
  onRecorded: () => Promise<unknown>;
}) {
  const [amount, setAmount] = useState(String(balanceDue));
  const [mode, setMode] = useState<string>(MODES[0]);
  const [reference, setReference] = useState("");
  const [receipt, setReceipt] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) {
      toast.error("Enter the amount received.");
      return;
    }
    if (mode !== "Cash" && !reference.trim()) {
      toast.error("Enter the bank or cheque reference.");
      return;
    }
    if (!receipt) {
      toast.error("Attach the receipt first.");
      return;
    }
    setSaving(true);
    try {
      await recordVerifiedPayment({
        orderId,
        piId,
        commercialVersionId,
        paymentType: "balance",
        submittedAmount: value,
        currency: "INR",
        paymentMode: mode,
        externalReference: reference.trim() || null,
        proofEvidenceReference: receipt,
        sourceChannel: "SALES",
        sourceReference: `central:balance-payment:${orderId}`,
      }, actorId);
      toast.success(`₹${value.toLocaleString("en-IN")} received and verified.`);
      setReference("");
      setReceipt("");
    } catch (error) {
      toast.error(coreErrorText(error, "The payment was not saved."));
    } finally {
      await onRecorded();
      setSaving(false);
    }
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor="balance-amount">Amount received (₹)</Label>
        <Input id="balance-amount" type="number" inputMode="decimal" min="0" step="0.01" value={amount} onChange={(event) => { setAmount(event.target.value); }} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="balance-mode">Paid by</Label>
        <select id="balance-mode" className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={mode} onChange={(event) => { setMode(event.target.value); }}>
          {MODES.map((entry) => <option key={entry}>{entry}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="balance-reference">{mode === "Cash" ? "Reference (optional)" : "UTR or cheque number"}</Label>
        <Input id="balance-reference" value={reference} onChange={(event) => { setReference(event.target.value); }} />
      </div>
      <div className="self-end">
        <OrderDocumentField label="Receipt" orderId={orderId} actorId={actorId} value={receipt} onChange={setReceipt} />
      </div>
      <Button className="min-h-11 sm:col-span-2" disabled={saving} onClick={() => void save()}>
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}Save payment
      </Button>
    </div>
  );
}

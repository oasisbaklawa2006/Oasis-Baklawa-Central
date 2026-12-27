import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { coreErrorText } from "@/lib/coreErrorText";
import { markAdvanceVerified, releaseOrderToInProduction } from "@/lib/order-authority/orderAuthorityClient";
import { createProforma, issueProforma, type OrderFinanceStage } from "@/lib/order-authority/proformaAuthorityClient";

const formatINR = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

const STEPS = ["Proforma", "Advance", "Production"] as const;

function stepIndex(stage: OrderFinanceStage): number {
  if (stage.step === "record_advance") return 1;
  if (stage.step === "release") return 2;
  return 0;
}

interface Props {
  orderId: string;
  actorId: string;
  /** undefined while loading */
  stage: OrderFinanceStage | undefined;
  onRecordAdvance: () => void;
  onChanged: () => void;
}

/** The one next thing Finance has to do for an order, from proforma to production release. */
export function OrderFinanceSteps({ orderId, actorId, stage, onRecordAdvance, onChanged }: Props) {
  const [busy, setBusy] = useState(false);

  if (!stage) return <p role="status" className="py-3 text-xs text-slate-500">Checking the next step…</p>;

  if (stage.step === "no_price_record") {
    return (
      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
        This older order has no saved price record, so a proforma can't be made from it. Amend the order once in Orders
        to save its prices, then come back here.
      </p>
    );
  }

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    try {
      toast.success(await work());
    } catch (error) {
      toast.error(coreErrorText(error));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const issue = async (proformaId: string) => {
    const number = await issueProforma(proformaId, actorId);
    return `Proforma ${number ?? ""} issued. The customer can now pay the advance.`.replace("  ", " ");
  };

  const action = {
    create_proforma: {
      label: "Create proforma invoice",
      note: "The customer needs a proforma before paying the advance.",
      run: () => run(async () => {
        if (stage.step !== "create_proforma") throw new Error();
        return issue(await createProforma(orderId, stage.commercialVersionId, actorId));
      }),
    },
    issue_proforma: {
      label: "Issue proforma invoice",
      note: "The proforma is ready but not issued yet.",
      run: () => run(async () => {
        if (stage.step !== "issue_proforma") throw new Error();
        return issue(stage.proforma.id);
      }),
    },
    record_advance: {
      label: "Record advance payment",
      note: stage.step === "record_advance"
        ? `Advance needed ${formatINR(stage.required)}. Received ${formatINR(stage.covered)}.`
        : "",
      run: onRecordAdvance,
    },
    release: {
      label: "Release to production",
      note: stage.step === "release" ? `Advance covered: ${formatINR(stage.covered)}.` : "",
      run: () => run(async () => {
        await markAdvanceVerified(orderId);
        await releaseOrderToInProduction(orderId);
        return "Released. The factory can start this order.";
      }),
    },
  }[stage.step];

  const current = stepIndex(stage);
  return (
    <div className="space-y-3">
      <ol className="flex gap-1" aria-label="Finance steps">
        {STEPS.map((label, index) => (
          <li
            key={label}
            aria-current={index === current ? "step" : undefined}
            className={`flex flex-1 items-center justify-center gap-1 rounded-md px-1 py-1.5 text-[11px] font-bold ${
              index < current
                ? "bg-emerald-50 text-emerald-800"
                : index === current
                  ? "bg-slate-900 text-white"
                  : "bg-slate-100 text-slate-500"
            }`}
          >
            {index < current ? <Check size={12} aria-label="Done" /> : null}
            {label}
          </li>
        ))}
      </ol>
      <p className="text-xs text-slate-600">
        {"proforma" in stage && stage.proforma.number ? `${stage.proforma.number}. ` : ""}
        {action.note}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() => void action.run()}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
      >
        {busy ? <Loader2 size={16} className="animate-spin" aria-label="Working" /> : action.label}
      </button>
    </div>
  );
}

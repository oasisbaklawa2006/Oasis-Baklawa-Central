import { getFinanceExitFacts, type FinanceExitFacts } from "@/lib/order-authority/financeExitAuthorityClient";
import { getFinalPaymentPiFacts, type FinalPaymentPiFacts } from "@/lib/order-authority/finalPaymentPiAuthorityClient";

export function financeExitStage(
  facts: FinanceExitFacts | null,
  finalPaymentPi: FinalPaymentPiFacts | null,
): string {
  if (!facts) return "Choose an order";
  if (facts.dispatchProofId) return "Left the factory";
  if (facts.dispatchCleared) return "Cleared for dispatch";
  if (facts.finalInvoiceId && facts.ewayEvidenceId) return "Clear for dispatch";
  if (facts.finalInvoiceId) return "Add the e-way bill";
  if (finalPaymentPi?.available && finalPaymentPi.settled === true) return "Paid in full. Issue the final invoice";
  if (finalPaymentPi?.available) return "Waiting for the balance payment";
  if (facts.financeDplReceiptId) return "Ask for the balance";
  return "Accept the packing list";
}

/** Finance Exit facts are primary; PI projection failure must not discard them. */
export async function loadGovernedFinanceExitProjection(orderId: string): Promise<{
  facts: FinanceExitFacts;
  finalPaymentPi: FinalPaymentPiFacts | null;
}> {
  const facts = await getFinanceExitFacts(orderId);
  try {
    const finalPaymentPi = await getFinalPaymentPiFacts(orderId);
    return { facts, finalPaymentPi };
  } catch {
    return { facts, finalPaymentPi: null };
  }
}

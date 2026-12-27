import {
  buildPaymentCorrelationId,
  buildPaymentIdempotencyKey,
  buildPaymentProofIdentity,
  recordPaymentProof,
  verifyPayment,
  type PaymentProofIdentityInput,
} from "@/lib/order-authority/paymentAuthorityClient";

/**
 * Records a payment with its receipt and verifies it, in Core's two steps.
 *
 * Every key is derived from the payment itself, so repeating the call after a lost answer cannot count it twice.
 */
export async function recordVerifiedPayment(input: PaymentProofIdentityInput, actorId: string): Promise<void> {
  const identity = buildPaymentProofIdentity(input);
  const proof = await recordPaymentProof({
    ...input,
    correlationId: await buildPaymentCorrelationId("proof", identity),
    idempotencyKey: await buildPaymentIdempotencyKey("proof", identity),
    actorId,
  });
  await verifyPayment({
    paymentId: proof.paymentId,
    verifiedAmount: input.submittedAmount,
    verifiedReference: input.externalReference ?? null,
    verificationEvidenceReference: input.proofEvidenceReference,
    reason: "Finance review",
    correlationId: await buildPaymentCorrelationId("verify", proof.paymentId),
    idempotencyKey: await buildPaymentIdempotencyKey("verify", proof.paymentId),
    actorId,
  });
}

import { describe, it, expect, vi } from "vitest";
import { settleCancellationWithStripe } from "@/lib/cancellation.server";
const operation = {
  id: "op",
  rider_id: "rider",
  environment: "sandbox",
  payment_method: "card",
  payment_snapshot: { intent_id: "pi" },
  amount_cents: 727,
};
function provider(options: Record<string, unknown> = {}) {
  const intent = {
    id: "pi",
    currency: "eur",
    metadata: { user_id: "rider" },
    livemode: false,
    status: "requires_capture",
    amount: 4000,
    amount_capturable: 4000,
    customer: "cus",
    payment_method: "pm",
    ...options,
  };
  return {
    paymentIntents: {
      retrieve: vi.fn().mockResolvedValue(intent),
      capture: vi.fn().mockImplementation((_id, body) =>
        Promise.resolve({
          ...intent,
          status: "succeeded",
          amount_received: body.amount_to_capture,
        }),
      ),
      cancel: vi.fn().mockResolvedValue({ status: "canceled" }),
      create: vi.fn().mockResolvedValue({ status: "succeeded" }),
    },
    checkout: {
      sessions: {
        retrieve: vi.fn().mockResolvedValue({
          metadata: { userId: "rider" },
          payment_status: "paid",
          currency: "eur",
          livemode: false,
          amount_total: 4000,
          payment_intent: "pi",
        }),
      },
    },
    refunds: { create: vi.fn().mockResolvedValue({ id: "refund", status: "succeeded" }) },
  };
}
describe("Paiements d’annulation — simulations Stripe, aucun prélèvement", () => {
  it("C40 capture partielle 7,27 € avec référence stable", async () => {
    const stripe = provider();
    const result = await settleCancellationWithStripe(operation, stripe);
    expect(result.amountCents).toBe(727);
    expect(stripe.paymentIntents.capture).toHaveBeenCalledWith(
      "pi",
      { amount_to_capture: 727 },
      { idempotencyKey: "cancellation-capture-op" },
    );
  });
  it("libère la totalité si gratuit", async () => {
    const stripe = provider();
    await settleCancellationWithStripe({ ...operation, amount_cents: 0 }, stripe);
    expect(stripe.paymentIntents.cancel).toHaveBeenCalledOnce();
    expect(stripe.paymentIntents.capture).not.toHaveBeenCalled();
  });
  it("reprise après capture retrouve le montant sans nouvelle capture", async () => {
    const stripe = provider({ status: "succeeded", amount_received: 727 });
    await settleCancellationWithStripe(operation, stripe);
    expect(stripe.paymentIntents.capture).not.toHaveBeenCalled();
  });
  it("C42 échec capture ne confirme aucun dédommagement", async () => {
    const stripe = provider();
    stripe.paymentIntents.capture.mockRejectedValue(new Error("declined"));
    await expect(settleCancellationWithStripe(operation, stripe)).rejects.toThrow("declined");
  });
  it("refuse une autorisation appartenant à un autre compte", async () => {
    await expect(
      settleCancellationWithStripe(operation, provider({ metadata: { user_id: "other" } })),
    ).rejects.toThrow("non conforme");
  });
  it("refuse une autorisation live pour une opération test", async () => {
    await expect(
      settleCancellationWithStripe(operation, provider({ livemode: true })),
    ).rejects.toThrow("non conforme");
  });
  it("complément au-delà du montant autorisé avec clé distincte stable", async () => {
    const stripe = provider({ amount: 500 });
    await settleCancellationWithStripe(operation, stripe);
    expect(stripe.paymentIntents.capture).toHaveBeenCalledWith(
      "pi",
      { amount_to_capture: 500 },
      { idempotencyKey: "cancellation-capture-op" },
    );
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 227 }),
      { idempotencyKey: "cancellation-extra-op" },
    );
  });
  it("paiement déjà encaissé : rembourse 32,73 € sans nouveau débit", async () => {
    const stripe = provider();
    const result = await settleCancellationWithStripe(
      { ...operation, payment_snapshot: { stripeSessionId: "cs" } },
      stripe,
    );
    expect(stripe.refunds.create).toHaveBeenCalledWith(expect.objectContaining({ amount: 3273 }), {
      idempotencyKey: "cancellation-refund-op",
    });
    expect(result.prepaidCreditCents).toBe(4000);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });
  it("remboursement en attente laisse la réconciliation ouverte", async () => {
    const stripe = provider();
    stripe.refunds.create.mockResolvedValue({ id: "refund", status: "pending" });
    await expect(
      settleCancellationWithStripe(
        { ...operation, payment_snapshot: { stripeSessionId: "cs" } },
        stripe,
      ),
    ).rejects.toThrow("en attente");
  });
  it("espèces financées par plateforme sans appel bancaire", async () => {
    const stripe = provider();
    const result = await settleCancellationWithStripe(
      { ...operation, payment_method: "cash" },
      stripe,
    );
    expect(result.fundedBy).toBe("strasdrive");
    expect(stripe.paymentIntents.retrieve).not.toHaveBeenCalled();
  });
  it("aucune dette interne si paiement absent", async () => {
    await expect(
      settleCancellationWithStripe({ ...operation, payment_snapshot: {} }, provider()),
    ).rejects.toThrow("Aucun paiement bancaire");
  });
});

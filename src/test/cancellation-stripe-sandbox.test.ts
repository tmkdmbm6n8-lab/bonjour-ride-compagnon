import { describe, it, expect } from "vitest";
import { createStripeClient } from "@/lib/stripe.server";
import { settleCancellationWithStripe } from "@/lib/cancellation.server";
const enabled = process.env["RUN_CANCELLATION_STRIPE_TESTS"] === "1";
describe.skipIf(!enabled)("Stripe sandbox réel — objets artificiels uniquement", () => {
  it("autorisation 40 €, capture partielle 7,27 €, reprise sans double encaissement", async () => {
    const stripe = createStripeClient("sandbox");
    const id = crypto.randomUUID();
    const customer = await stripe.customers.create({ metadata: { cancellation_test: id } });
    let pi;
    try {
      const pm = await stripe.paymentMethods.create({ type: "card", card: { token: "tok_visa" } });
      await stripe.paymentMethods.attach(pm.id, { customer: customer.id });
      pi = await stripe.paymentIntents.create(
        {
          amount: 4000,
          currency: "eur",
          customer: customer.id,
          payment_method: pm.id,
          confirm: true,
          off_session: true,
          capture_method: "manual",
          payment_method_types: ["card"],
          metadata: { user_id: id, cancellation_test: id },
        },
        { idempotencyKey: `test-cancellation-hold-${id}` },
      );
      expect(pi.livemode).toBe(false);
      expect(pi.status).toBe("requires_capture");
      expect(pi.amount_capturable).toBe(4000);
      const op = {
        id,
        rider_id: id,
        environment: "sandbox",
        payment_method: "card",
        payment_snapshot: { intent_id: pi.id },
        amount_cents: 727,
      };
      expect((await settleCancellationWithStripe(op, stripe)).amountCents).toBe(727);
      await settleCancellationWithStripe(op, stripe);
      const result = await stripe.paymentIntents.retrieve(pi.id);
      expect(result.amount_received).toBe(727);
      expect(result.amount_capturable).toBe(0);
      const refund = await stripe.refunds.create(
        { payment_intent: pi.id, amount: 727 },
        { idempotencyKey: `test-refund-${id}` },
      );
      expect(refund.amount).toBe(727);
      expect(refund.status).toBe("succeeded");
      console.log(
        "STRIPE SANDBOX : autorisé 4000 centimes ; reçu 727 ; capturable 0 ; reprise identique",
      );
    } finally {
      if (pi) {
        const state = await stripe.paymentIntents.retrieve(pi.id);
        if (state.status === "requires_capture") await stripe.paymentIntents.cancel(pi.id);
        if (state.amount_received > 0) {
          const refunds = await stripe.refunds.list({ payment_intent: pi.id });
          if (!refunds.data.some((refund) => refund.status === "succeeded"))
            await stripe.refunds.create({ payment_intent: pi.id });
        }
      }
      await stripe.customers.del(customer.id);
    }
  }, 60000);
  it("annulation gratuite libère une autorisation 12 €", async () => {
    const stripe = createStripeClient("sandbox");
    const id = crypto.randomUUID();
    const customer = await stripe.customers.create({ metadata: { cancellation_test: id } });
    try {
      const pm = await stripe.paymentMethods.create({ type: "card", card: { token: "tok_visa" } });
      await stripe.paymentMethods.attach(pm.id, { customer: customer.id });
      const pi = await stripe.paymentIntents.create({
        amount: 1200,
        currency: "eur",
        customer: customer.id,
        payment_method: pm.id,
        confirm: true,
        off_session: true,
        capture_method: "manual",
        payment_method_types: ["card"],
        metadata: { user_id: id },
      });
      await settleCancellationWithStripe(
        {
          id,
          rider_id: id,
          environment: "sandbox",
          payment_method: "card",
          payment_snapshot: { intent_id: pi.id },
          amount_cents: 0,
        },
        stripe,
      );
      const result = await stripe.paymentIntents.retrieve(pi.id);
      expect(result.status).toBe("canceled");
      expect(result.amount_received).toBe(0);
      console.log("STRIPE SANDBOX : autorisation gratuite libérée ; reçu 0");
    } finally {
      await stripe.customers.del(customer.id);
    }
  }, 60000);
});

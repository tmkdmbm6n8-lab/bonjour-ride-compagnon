// Pure rules for rider unpaid balances (waiting supplement advanced by StrasDrive). All amounts in cents.
export const DEBT_BOOKING_MESSAGE = "Vous avez un solde impayé. Veuillez régulariser votre situation pour pouvoir commander une nouvelle course.";
export const DEVICE_RESTRICTED_MESSAGE = "Cet appareil est associé à un compte présentant un solde impayé. Veuillez régulariser votre situation ou contacter l’assistance.";
export const MIN_STRIPE_CHARGE_CENTS = 50;

/** Amount the rider must still pay: advance + known regularization fee − repaid. Unknown fees never block repaying the principal. */
export function debtDueCents(debt) {
  if (!debt || debt.status !== "open") return 0;
  const fee = Number.isSafeInteger(debt.regularization_fee_cents) ? debt.regularization_fee_cents : 0;
  return Math.max(0, debt.advanced_cents + fee - debt.repaid_cents);
}

/** Server-side summary shown to the rider; never trusts a client amount. */
export function debtSummary(debts) {
  const open = (debts || []).filter((d) => debtDueCents(d) > 0);
  const principal = open.reduce((s, d) => s + Math.max(0, d.advanced_cents - Math.min(d.repaid_cents, d.advanced_cents)), 0);
  const total = open.reduce((s, d) => s + debtDueCents(d), 0);
  return { blocked: open.length > 0, waitingCents: principal, feeCents: total - principal, totalCents: total, debtIds: open.map((d) => d.id) };
}

/** Repayment checkout amount: what is due, but Stripe cannot charge less than 0.50 €. */
export function repaymentProblem(dueCents) {
  if (!Number.isSafeInteger(dueCents) || dueCents <= 0) return "Aucun solde à régulariser.";
  if (dueCents < MIN_STRIPE_CHARGE_CENTS) return "Ce solde est inférieur au minimum de paiement par carte (0,50 €) : contactez l’assistance.";
  return null;
}

/** Outcome of the separate waiting-supplement charge. Only a definitive bank refusal lets StrasDrive advance the difference. */
export function supplementOutcome(extra, error) {
  if (extra?.status === "succeeded") return "paid";
  if (error) return error.type === "StripeCardError" || error.rawType === "card_error" || error.raw?.type === "card_error" ? "declined" : "unknown";
  if (["requires_payment_method", "requires_action", "canceled"].includes(extra?.status)) return "declined";
  return "unknown";
}

/** Shared gateway transport; keep the SDK and its pinned API version unchanged. */
export async function createDriverAccount(stripe, { email, userId, environment }) {
  if (typeof email !== "string" || !email.includes("@"))
    throw new Error("Adresse e-mail vérifiée requise pour Stripe");
  return stripe.v2.core.accounts.create(
    {
      contact_email: email,
      identity: { country: "FR" },
      dashboard: "express",
      defaults: {
        currency: "eur",
        responsibilities: { fees_collector: "application", losses_collector: "application" },
      },
      configuration: {
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
      metadata: { userId },
    },
    { idempotencyKey: `connect-account-${environment}-${userId}` },
  );
}

export async function driverOnboardingLink(stripe, accountId, base, modern) {
  const returnUrl = `${base}/driver/earnings?payout=done`;
  const refreshUrl = `${base}/driver/earnings?payout=refresh`;
  if (!modern)
    return stripe.accountLinks.create({
      account: accountId,
      type: "account_onboarding",
      return_url: returnUrl,
      refresh_url: refreshUrl,
    });
  return stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        configurations: ["recipient"],
        return_url: returnUrl,
        refresh_url: refreshUrl,
      },
    },
  });
}

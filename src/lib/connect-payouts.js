/** A Connect transfer is not a bank payout. Never infer bank settlement from it. */
export function bankStatus(payout) {
  return ["pending", "in_transit", "paid", "failed", "canceled"].includes(payout?.status)
    ? payout.status
    : "manual_review";
}

/** Only a provider ledger entry for this payout proves its actual Stripe fee. */
export function actualPayoutFee(transaction, payoutId) {
  const source =
    typeof transaction?.source === "string" ? transaction.source : transaction?.source?.id;
  if (
    !transaction?.id ||
    source !== payoutId ||
    transaction.type !== "payout" ||
    transaction.currency !== "eur" ||
    !Number.isSafeInteger(transaction.fee) ||
    transaction.fee < 0
  )
    return null;
  const details = transaction.fee_details;
  if (!Array.isArray(details)) return null;
  let cents = 0;
  for (const fee of details) {
    if (fee.type !== "stripe_fee") continue; // Application margins are not Stripe costs.
    if (fee.currency !== "eur" || !Number.isSafeInteger(fee.amount) || fee.amount < 0) return null;
    cents += fee.amount;
  }
  if (cents > transaction.fee || !Number.isSafeInteger(cents)) return null;
  return { cents, reference: transaction.id };
}

export function assertPayoutAuthority(environment, settings) {
  if (!["sandbox", "live"].includes(environment)) throw new Error("Environnement Stripe invalide");
  if (environment === "live" && settings?.live_authorized !== true)
    throw new Error("Versements réels non autorisés. Aucun débit ni transfert effectué.");
}

export function assertBankPayout(operation, payout) {
  if (
    payout?.id !== operation.bank_payout_id ||
    payout.currency !== "eur" ||
    payout.amount !== Number(operation.amount_cents) ||
    payout.method !== operation.method ||
    payout.livemode !== (operation.environment === "live")
  )
    throw new Error("Versement bancaire incohérent : rapprochement manuel requis");
}

export function instantDestination(accounts) {
  return (
    accounts?.data?.find(
      (account) =>
        account.currency === "eur" && account.available_payout_methods?.includes("instant"),
    )?.id ?? null
  );
}

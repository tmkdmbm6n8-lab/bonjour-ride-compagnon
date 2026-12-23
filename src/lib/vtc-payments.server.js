import { paymentEnvironment, withPaymentLease } from "./payment-mode.server";
import { withdrawalState, requestWithdrawal, adminWithdrawalAction } from "./withdrawals.server";
import { createStripeClient } from "./stripe.server";
import { payoutAuthority, sendBankPayout, bankOverview } from "./connect-payouts.server";
import { createDriverAccount, driverOnboardingLink } from "./connect-onboarding.server";
async function getStripe() {
  try {
    return createStripeClient((await paymentEnvironment()));
  } catch {
    return null;
  }
}
import {
  earlyPayoutQuote,
  weeklyPayoutAmount,
  nextPayoutAt,
  payoutWeekKey,
  EARLY_PAYOUT_FEE,
  MIN_EARLY_PAYOUT,
} from "./vtc-payouts";

/** Balance, next automatic transfer and recent payouts shown on the driver's earnings page. */
async function payoutSummary(admin, uid, profile) {
  const { data: rows } = await admin
    .from("payouts")
    .select("id,kind,amount,fee,status,created_at,paid_at,failure")
    .eq("driver_id", uid)
    .order("created_at", { ascending: false })
    .limit(10);
  const balance = Number(profile.balance);
  const banks = await bankOverview(
    admin,
    (rows || []).map((r) => r.id),
  );
  return {
    withdrawals: await withdrawalState(admin, uid),
    balance,
    nextPayoutAt: nextPayoutAt().toISOString(),
    nextPayoutAmount: weeklyPayoutAmount(balance),
    earlyFee: EARLY_PAYOUT_FEE,
    minPayout: MIN_EARLY_PAYOUT + EARLY_PAYOUT_FEE,
    earlyQuote: earlyPayoutQuote(balance),
    payouts: (rows || []).map((r) => ({
      ...r,
      bank: banks.find((b) => b.payout_id === r.id) || null,
      amount: Number(r.amount),
      fee: Number(r.fee),
    })),
    lastPayoutAt: (rows || []).find((r) => r.status === "paid")?.paid_at || null,
  };
}

/** Sends one recorded payout to the driver's Stripe account; a refusal puts the money back in the wallet. */
async function sendTransfer(admin, stripe, payout, accountId) {
  return sendBankPayout(admin, stripe, payout, accountId, (await paymentEnvironment()), "standard");
}
/** Weekly run (Monday 00:00 Paris): pays each driver's whole positive balance, no fee. Idempotent per week. */
export async function runWeeklyPayouts(admin, now = new Date()) {
  return withPaymentLease(() => runWeeklyPayoutsLocked(admin, now));
}
async function runWeeklyPayoutsLocked(admin, now) {
  const week = payoutWeekKey(now);
  const stripe = await getStripe();
  if (!stripe) return { week, paid: 0, skipped: "stripe_not_connected" };
  try {
    await payoutAuthority(admin, (await paymentEnvironment()));
  } catch {
    return { week, paid: 0, skipped: "live_payouts_not_authorized" };
  }
  const { data: ds, error } = await admin.from("drivers").select("user_id,payout");
  if (error) throw error;
  let paid = 0,
    failed = 0,
    waiting = 0;
  for (const d of ds || []) {
    const requests = await withdrawalState(admin, d.user_id);
    if (requests.requests.some((r) => ["pending", "processing"].includes(r.status))) {
      waiting++;
      continue;
    }
    const acct = d.payout?.stripeAccountId;
    const { data: prof } = await admin
      .from("profiles")
      .select("balance")
      .eq("id", d.user_id)
      .single();
    const amount = weeklyPayoutAmount(prof?.balance);
    if (!amount) continue;
    if (!acct) {
      waiting++;
      continue;
    }
    let account;
    try {
      account = await stripe.accounts.retrieve(acct);
    } catch {
      waiting++;
      continue;
    }
    if (!account.payouts_enabled) {
      waiting++;
      continue;
    }
    const { data: pid, error: e } = await admin.rpc("create_payout", {
      _driver: d.user_id,
      _kind: "weekly",
      _amount: amount,
      _fee: 0,
      _week: week,
    });
    if (e || !pid) continue;
    try {
      const result = await sendTransfer(admin, stripe, { id: pid, amount }, account.id);
      if (result.status === "paid") paid++;
      else waiting++;
    } catch {
      failed++;
    }
  }
  return { week, paid, failed, waiting };
}
export async function handlePayments({ admin, profile, uid, role, p, q, method, body }) {
  if (p === "/api/admin/withdrawals") {
    if (role !== "admin") throw new Error("Accès refusé");
    if (method === "GET") {
      const state = await withdrawalState(admin, null);
      const banks = await bankOverview(
        admin,
        state.requests.map((r) => r.payout_id).filter(Boolean),
      );
      const { data: settings, error } = await admin
        .from("connect_payout_settings")
        .select("live_authorized")
        .eq("id", 1)
        .single();
      if (error) throw new Error(error.message);
      const { data: disputes, error: disputeError } = await admin
        .from("connect_disputes")
        .select("dispute_id,amount_cents,currency,status,reason,evidence_due_at")
        .order("last_checked_at", { ascending: false })
        .limit(50);
      if (disputeError) throw new Error(disputeError.message);
      return {
        ...state,
        liveAuthorized: settings?.live_authorized === true,
        disputes: disputes || [],
        requests: state.requests.map((r) => ({
          ...r,
          bank: banks.find((b) => b.payout_id === r.payout_id) || null,
        })),
      };
    }
    if (method !== "POST") throw new Error("Méthode non autorisée");
    const stripe = await getStripe();
    if (body.action === "approve") await payoutAuthority(admin, (await paymentEnvironment()));
    return adminWithdrawalAction(admin, {
      uid,
      body,
      stripe,
      sendTransfer: sendApprovedTransfer,
      environment: (await paymentEnvironment()),
    });
  }
  if (p !== "/api/drivers/me/payouts" || !["GET", "POST"].includes(method))
    throw new Error("Méthode non autorisée");
  const stripe = await getStripe();
  if (p === "/api/drivers/me/payouts" && method === "GET" && !stripe)
    return { ...(await payoutSummary(admin, uid, profile)), configured: false, canCashOut: false };
  if (!stripe)
    throw new Error("Stripe n’est pas encore connecté : aucun paiement n’a été effectué.");
  const base = process.env.APP_URL;
  if (!base) throw new Error("L’adresse publique doit être configurée avant les paiements.");
  const { data: d, error } = await admin.from("drivers").select("*").eq("user_id", uid).single();
  if (error || !d) throw new Error("Chauffeur introuvable");
  let account = d.payout?.stripeAccountId
    ? await stripe.accounts.retrieve(d.payout.stripeAccountId)
    : null;
  if (method === "GET") {
    let authorized = true;
    try {
      await payoutAuthority(admin, (await paymentEnvironment()));
    } catch {
      authorized = false;
    }
    return {
      ...(await payoutSummary(admin, uid, profile)),
      configured: true,
      connected: Boolean(account),
      bankLast4: account?.external_accounts?.data?.[0]?.last4 || null,
      detailsSubmitted: account?.details_submitted,
      payoutsEnabled: account?.payouts_enabled,
      canCashOut:
        authorized && Boolean(account?.payouts_enabled) && earlyPayoutQuote(profile.balance).ok,
    };
  }
  if (body.action === "onboard") {
    let modern = d.payout?.accountApiVersion === 2;
    if (!account) {
      const identity = await admin.auth.admin.getUserById(uid);
      if (identity.error) throw new Error("Adresse du compte indisponible");
      const created = await createDriverAccount(stripe, {
        email: identity.data.user?.email,
        userId: uid,
        environment: (await paymentEnvironment()),
      });
      const saved = await admin
        .from("drivers")
        .update({
          payout: {
            ...d.payout,
            stripeAccountId: created.id,
            accountApiVersion: 2,
            stripeEnvironment: (await paymentEnvironment()),
          },
        })
        .eq("user_id", uid)
        .eq("payout", JSON.stringify(d.payout))
        .select("user_id");
      if (saved.error || !saved.data?.length)
        throw new Error("La configuration a changé. Reprenez sans créer un nouveau compte.");
      account = { id: created.id };
      modern = true;
    }
    const link = await driverOnboardingLink(stripe, account.id, base, modern);
    return { url: link.url };
  }
  if (body.action === "request" || body.action === "cashout") {
    await payoutAuthority(admin, (await paymentEnvironment()));
    if (!account?.payouts_enabled) throw new Error("Configurez d’abord vos coordonnées bancaires");
    return requestWithdrawal(admin, {
      uid,
      profile,
      value: body.amount,
      environment: (await paymentEnvironment()),
    });
  }
  throw new Error("Action de versement inconnue");
}

async function sendApprovedTransfer(admin, stripe, payout, accountId) {
  return sendBankPayout(admin, stripe, payout, accountId, (await paymentEnvironment()), "instant");
}

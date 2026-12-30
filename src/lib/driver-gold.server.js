import { createStripeClient } from "./stripe.server";
import { paymentPublicKeys } from "./payment-public-keys";
import { appleGolds, saveAppleGold } from "./apple-gold.server";
import { GOLD_MONTHLY_CENTS, GOLD_TRIAL_DAYS, goldEntitlement } from "./driver-gold";

const KIND = "strasdrive_gold";
const TABLE = "driver_gold_subscriptions";
const paidInvoiceCache = new Map();
const allowedStatuses = new Set(["trialing", "active", "past_due", "canceled"]);
const terminal = new Set(["canceled", "incomplete_expired"]);
const objectId = (object) => typeof object === "string" ? object : object?.id;
const iso = (seconds) => Number.isFinite(seconds) ? new Date(seconds * 1000).toISOString() : null;

function required({ data, error }) {
  if (error) throw new Error("Le suivi StrasDrive Gold est indisponible.");
  return data;
}

function billingEnv() {
  const env = process.env.GOLD_STRIPE_ENV;
  return env === "live" || env === "sandbox" ? env : null;
}

function billingRow(admin, driverId, env) {
  return admin.from(TABLE).select("*").eq("driver_id", driverId).eq("environment", env);
}

export async function driverGold(admin, driver) {
  const env = billingEnv();
  if (!driver) return goldEntitlement(driver, null);
  const apple = driver.is_priority ? null : (await appleGolds(admin)).get(driver.user_id);
  if (apple) return goldEntitlement(driver, null, Date.now(), apple);
  if (!env) return { ...goldEntitlement(driver, null), unavailable: !driver.is_priority };
  const result = await billingRow(admin, driver.user_id, env).maybeSingle();
  if (result.error) return { ...goldEntitlement(driver, null), unavailable: !driver.is_priority };
  return goldEntitlement(driver, result.data);
}

export async function goldDispatchPool(admin, drivers) {
  const env = billingEnv();
  const ids = drivers.filter((driver) => !driver.is_priority).map((driver) => driver.user_id);
  if (!ids.length) return drivers;
  const apple = await appleGolds(admin);
  if (!env) return apple.size ? drivers.map((driver) => (apple.has(driver.user_id) ? { ...driver, gold_active: true } : driver)) : drivers;
  const { data } = await admin.from(TABLE)
    .select("driver_id,gold_status,gold_trial_ends_at,gold_current_period_end")
    .eq("environment", env).in("driver_id", ids);
  const billing = new Map((data || []).map((row) => [row.driver_id, row]));
  return drivers.map((driver) => ({ ...driver, gold_active: goldEntitlement(driver, billing.get(driver.user_id), Date.now(), apple.get(driver.user_id)).active }));
}

export async function hasPaidDriverGold(admin, driverId) {
  if ((await appleGolds(admin)).get(driverId)?.paid) return true;
  const env = billingEnv();
  if (!env) return false;
  const { data, error } = await billingRow(admin, driverId, env).maybeSingle();
  if (["42P01", "PGRST205"].includes(error?.code)) return false;
  if (error) throw new Error("La facturation StrasDrive Gold est temporairement indisponible.");
  if (data?.gold_status !== "active" || !goldEntitlement(null, data).active || !data.stripe_subscription_id) return false;
  const key = `${env}:${data.stripe_subscription_id}`;
  if (paidInvoiceCache.get(key) > Date.now()) return true;
  const stripe = createStripeClient(env);
  for await (const invoice of stripe.invoices.list({
    subscription: data.stripe_subscription_id, status: "paid",
  })) {
    if (invoice.amount_paid <= 0) continue;
    if (paidInvoiceCache.size >= 256) paidInvoiceCache.delete(paidInvoiceCache.keys().next().value);
    paidInvoiceCache.set(key, Date.now() + 60000);
    return true;
  }
  return false;
}

export async function loadDriverGold(admin, driverId) {
  const driver = required(await admin.from("drivers").select("user_id,is_priority").eq("user_id", driverId).single());
  return driverGold(admin, driver);
}

async function goldSubscriptions(stripe, customer) {
  const subscriptions = [];
  for await (const subscription of stripe.subscriptions.list({ customer, status: "all", expand: ["data.latest_invoice"] })) {
    if (subscription.metadata?.kind === KIND) subscriptions.push(subscription);
  }
  return subscriptions;
}

async function syncBilling(admin, stripe, owner) {
  // Read before querying Stripe, then compare-and-set. A webhook racing with another
  // snapshot must read Stripe again, even if the events share the same timestamp.
  for (let attempt = 0; attempt < 5; attempt++) {
    const query = () => billingRow(admin, owner.driver_id, owner.environment);
    const row = required(await query().maybeSingle());
    if (!row || row.stripe_customer_id !== owner.stripe_customer_id) return null;
    const subscriptions = await goldSubscriptions(stripe, row.stripe_customer_id);
    const current = subscriptions.find((subscription) => !terminal.has(subscription.status));
    const latest = current || subscriptions[0];
    const item = latest?.items?.data?.find(({ price }) =>
      price.unit_amount === GOLD_MONTHLY_CENTS && price.currency === "eur" &&
      ["inclusive", "unspecified"].includes(price.tax_behavior) && price.recurring?.interval === "month" && price.recurring.interval_count === 1);
    const invoice = latest?.latest_invoice;
    const failedCollection = invoice?.collection_method === "charge_automatically" &&
      invoice.status === "open" && invoice.attempt_count > 0 && invoice.amount_remaining > 0;
    const status = item && allowedStatuses.has(latest.status)
      ? latest.status === "active" && failedCollection ? "past_due" : latest.status
      : "inactive";
    const updated = required(await admin.from(TABLE).update({
      revision: row.revision + 1,
      gold_status: status,
      gold_trial_ends_at: iso(latest?.trial_end),
      gold_current_period_end: iso(item?.current_period_end),
      stripe_subscription_id: latest?.id || null,
      trial_used: row.trial_used || subscriptions.some(({ trial_start }) => trial_start != null),
      can_manage: Boolean(current),
      cancel_at_period_end: Boolean(latest?.cancel_at_period_end),
    }).eq("driver_id", row.driver_id).eq("environment", row.environment)
      .eq("revision", row.revision).select("*").maybeSingle());
    if (updated) return updated;
  }
  throw new Error("La synchronisation StrasDrive Gold doit être relancée.");
}

export async function syncGoldEvent(admin, env, event) {
  if (env !== billingEnv()) return;
  const object = event.data.object;
  // A paid Gold Checkout never enters the wallet-credit path.
  if (object.object === "checkout.session" && (object.mode !== "subscription" || object.metadata?.kind !== KIND)) return;
  const customer = objectId(object.customer);
  if (!customer) return;
  const owner = required(await admin.from(TABLE).select("driver_id,environment,stripe_customer_id")
    .eq("environment", env).eq("stripe_customer_id", customer).maybeSingle());
  if (owner) await syncBilling(admin, createStripeClient(env), owner);
}

export async function openGoldBilling(admin, driverId, manage = false) {
  const driver = required(await admin.from("drivers").select("user_id,is_priority,is_approved").eq("user_id", driverId).single());
  if (driver.is_priority && !manage) throw new Error("StrasDrive Gold est déjà actif sur votre compte.");
  if (!driver.is_approved && !manage) throw new Error("Votre compte chauffeur doit être approuvé.");
  const env = billingEnv();
  const base = process.env.APP_URL;
  const priceId = process.env.GOLD_STRIPE_PRICE_ID || "strasdrive_gold_monthly";
  if (!env || !base || !priceId) throw new Error("Les abonnements StrasDrive Gold ne sont pas encore disponibles.");
  const returnUrl = new URL("/driver/menu", base).href;
  const stripe = createStripeClient(env);

  let owner = required(await billingRow(admin, driverId, env).maybeSingle());
  if (!owner && !manage) {
    const customer = await stripe.customers.create({
      metadata: { kind: KIND, driverId },
    }, { idempotencyKey: `${KIND}:customer:${env}:${driverId}` });
    required(await admin.from(TABLE).upsert({
      driver_id: driverId, environment: env, stripe_customer_id: customer.id,
    }, { onConflict: "driver_id,environment", ignoreDuplicates: true }));
    owner = required(await billingRow(admin, driverId, env).single());
  }
  if (!owner) throw new Error("Aucun compte de facturation StrasDrive Gold.");

  const customer = owner.stripe_customer_id;
  const { data: [lastSession] } = await stripe.checkout.sessions.list({ customer, limit: 1 });
  const billing = await syncBilling(admin, stripe, owner);
  if (!billing) throw new Error("Compte de facturation StrasDrive Gold introuvable.");
  const checkoutSubscription = lastSession?.status === "complete" && objectId(lastSession.subscription);
  const hasPendingSubscription = checkoutSubscription && checkoutSubscription !== billing.stripe_subscription_id &&
    !terminal.has((await stripe.subscriptions.retrieve(checkoutSubscription)).status);
  if (manage || billing.can_manage || hasPendingSubscription) {
    const portal = await stripe.billingPortal.sessions.create({ customer, return_url: `${returnUrl}?gold=manage` });
    return { url: portal.url };
  }

  if (lastSession?.status === "open" && lastSession.url) return { url: lastSession.url };
  const price = priceId.startsWith("price_")
    ? await stripe.prices.retrieve(priceId)
    : (await stripe.prices.list({ lookup_keys: [priceId], active: true, limit: 1 })).data[0];
  if (!price) throw new Error("Le tarif StrasDrive Gold n’est pas correctement configuré.");
  if (!price.active || price.unit_amount !== GOLD_MONTHLY_CENTS || price.currency !== "eur" ||
      !["inclusive", "unspecified"].includes(price.tax_behavior) || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1) {
    throw new Error("Le tarif StrasDrive Gold n’est pas correctement configuré.");
  }
  const metadata = { kind: KIND, driverId };
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer,
    payment_method_types: ["card"],
    line_items: [{ price: price.id, quantity: 1 }],
    payment_method_collection: billing.trial_used ? "always" : "if_required",
    subscription_data: {
      metadata,
      ...(!billing.trial_used && {
        trial_period_days: GOLD_TRIAL_DAYS,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      }),
    },
    metadata,
    success_url: `${returnUrl}?gold=return`,
    cancel_url: `${returnUrl}?gold=manage`,
  }, { idempotencyKey: `${KIND}:checkout:${customer}:${lastSession?.id || "initial"}` });
  return { url: session.url };
}

/** Message destiné au chauffeur : tout le reste devient un message général, sans détail technique. */
class GoldMessage extends Error {}

async function goldPrice(stripe) {
  const priceId = process.env.GOLD_STRIPE_PRICE_ID || "strasdrive_gold_monthly";
  const price = priceId.startsWith("price_")
    ? await stripe.prices.retrieve(priceId)
    : (await stripe.prices.list({ lookup_keys: [priceId], active: true, limit: 1 })).data[0];
  if (!price?.active || price.unit_amount !== GOLD_MONTHLY_CENTS || price.currency !== "eur" ||
      !["inclusive", "unspecified"].includes(price.tax_behavior) || price.recurring?.interval !== "month" || price.recurring.interval_count !== 1) {
    throw new GoldMessage("Le tarif StrasDrive Gold n’est pas correctement configuré.");
  }
  return price;
}

const endsSoon = (subscription) => Boolean(subscription?.cancel_at_period_end || subscription?.cancel_at);

/** Tout ce que montre l'écran Gold de l'app : état, prix, prochain paiement, carte et factures. */
async function goldAccountView(admin, stripe, driver, owner) {
  const gold = await driverGold(admin, driver);
  const view = { approved: driver.is_approved === true, gold: gold.active === true, included: Boolean(driver.is_priority), monthlyCents: GOLD_MONTHLY_CENTS, trialDays: GOLD_TRIAL_DAYS,
    trialAvailable: !owner?.trial_used, status: "none", endsAt: null, renewsAt: null, canceling: false, card: null, invoices: [] };
  if (!owner) return view;
  const subscription = (await goldSubscriptions(stripe, owner.stripe_customer_id)).find(({ status }) => !terminal.has(status) && status !== "incomplete");
  const customer = await stripe.customers.retrieve(owner.stripe_customer_id);
  if (subscription) {
    const periodEnd = iso(subscription.cancel_at || subscription.items?.data?.[0]?.current_period_end || subscription.trial_end);
    Object.assign(view, { status: subscription.status, canceling: endsSoon(subscription),
      endsAt: endsSoon(subscription) ? periodEnd : null, renewsAt: endsSoon(subscription) ? null : periodEnd });
  }
  const methodId = objectId(subscription?.default_payment_method) || objectId(customer.invoice_settings?.default_payment_method);
  if (methodId) {
    const method = await stripe.paymentMethods.retrieve(methodId);
    if (method.card) view.card = { brand: method.card.brand, last4: method.card.last4, expMonth: method.card.exp_month, expYear: method.card.exp_year };
  }
  const invoices = await stripe.invoices.list({ customer: owner.stripe_customer_id, limit: 24 });
  view.invoices = invoices.data.filter(({ status, total }) => status !== "draft" && total > 0).map((invoice) => ({
    id: invoice.id, number: invoice.number, createdAt: iso(invoice.created), cents: invoice.total, status: invoice.status, pdf: invoice.invoice_pdf || null,
  }));
  return view;
}

async function goldAction(admin, driverId, action, body, email) {
  const driver = required(await admin.from("drivers").select("user_id,is_priority,is_approved").eq("user_id", driverId).single());
  // Reçus signés par Apple, envoyés par l'app iPhone après un achat, un renouvellement ou une restauration.
  if (action === "apple") {
    try { await saveAppleGold(admin, driverId, body.receipts); }
    catch (error) { throw /compte StrasDrive|non reconnu/.test(error?.message) ? new GoldMessage(error.message) : error; }
  }
  const apple = driver.is_priority ? null : (await appleGolds(admin)).get(driverId);
  if (apple || action === "apple") {
    if (action === "start") throw new GoldMessage("Gold est déjà actif : votre abonnement est géré par Apple.");
    if (["view", "refresh", "apple"].includes(action)) {
      const until = apple ? new Date(apple.until).toISOString() : null;
      return { account: { gold: Boolean(apple) || Boolean(driver.is_priority), included: Boolean(driver.is_priority), approved: driver.is_approved === true, monthlyCents: GOLD_MONTHLY_CENTS, trialDays: GOLD_TRIAL_DAYS, trialAvailable: false,
        status: apple ? (apple.trial ? "trialing" : "active") : "none", apple: Boolean(apple), endsAt: until, renewsAt: null, canceling: false, card: null, invoices: [] } };
    }
  }
  const env = billingEnv();
  if (!env) {
    if (action === "view") return { account: await goldAccountView(admin, null, driver, null) };
    throw new GoldMessage("Les abonnements StrasDrive Gold ne sont pas encore disponibles.");
  }
  const stripe = createStripeClient(env);
  const findOwner = async () => required(await billingRow(admin, driverId, env).maybeSingle());
  let owner = await findOwner();
  const view = async (extra = {}) => {
    if (owner) await syncBilling(admin, stripe, owner);
    owner = await findOwner();
    return { ...extra, account: await goldAccountView(admin, stripe, driver, owner) };
  };
  if (action === "view") return { account: await goldAccountView(admin, stripe, driver, owner) };
  if (action === "refresh") return view();

  if (action === "start") {
    if (driver.is_priority) throw new GoldMessage("StrasDrive Gold est déjà actif sur votre compte.");
    if (!driver.is_approved) throw new GoldMessage("Votre compte chauffeur doit être approuvé avant d’activer Gold.");
    if (!owner) {
      const customer = await stripe.customers.create({ metadata: { kind: KIND, driverId } }, { idempotencyKey: `${KIND}:customer:${env}:${driverId}` });
      required(await admin.from(TABLE).upsert({ driver_id: driverId, environment: env, stripe_customer_id: customer.id },
        { onConflict: "driver_id,environment", ignoreDuplicates: true }));
      owner = await findOwner();
    }
    const customer = owner.stripe_customer_id;
    const billing = await syncBilling(admin, stripe, owner);
    if (!billing) throw new Error("Compte de facturation introuvable");
    if (billing.can_manage) return view();
    const { data: [last] } = await stripe.checkout.sessions.list({ customer, limit: 1 });
    // Un paiement terminé à l'instant n'est pas encore visible dans la liste : jamais deux abonnements.
    const paidSubscription = last?.status === "complete" && objectId(last.subscription);
    if (paidSubscription && paidSubscription !== billing.stripe_subscription_id &&
        !terminal.has((await stripe.subscriptions.retrieve(paidSubscription)).status)) return view();
    // Une ancienne page Stripe encore ouverte ne doit plus pouvoir créer un second abonnement.
    if (last?.status === "open" && last.ui_mode !== "elements") await stripe.checkout.sessions.expire(last.id);
    const price = await goldPrice(stripe);
    const metadata = { kind: KIND, driverId };
    if (!billing.trial_used) {
      // Essai gratuit : aucune carte demandée. Sans carte à la fin, il s'arrête tout seul.
      if (last?.status === "open" && last.ui_mode === "elements") await stripe.checkout.sessions.expire(last.id);
      await stripe.subscriptions.create({
        customer, items: [{ price: price.id, quantity: 1 }], metadata, trial_period_days: GOLD_TRIAL_DAYS,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
        payment_settings: { payment_method_types: ["card"], save_default_payment_method: "on_subscription" },
      }, { idempotencyKey: `${KIND}:trial:${customer}` });
      return view({ started: true });
    }
    const base = process.env.APP_URL || "https://strasdrive.fr";
    const session = last?.status === "open" && last.ui_mode === "elements"
      ? await stripe.checkout.sessions.retrieve(last.id)
      : await stripe.checkout.sessions.create({
        mode: "subscription", ui_mode: "elements", customer, payment_method_types: ["card"],
        line_items: [{ price: price.id, quantity: 1 }], subscription_data: { metadata }, metadata,
        saved_payment_method_options: { allow_redisplay_filters: ["always", "limited", "unspecified"] },
        return_url: `${base}/pay.html?return=checkout`,
      }, { idempotencyKey: `${KIND}:in-app:${customer}:${last?.id || "initial"}` });
    return { form: { type: "checkout", clientSecret: session.client_secret, publicKey: paymentPublicKeys[env], email: email || null } };
  }

  if (!owner) throw new GoldMessage("Aucun abonnement StrasDrive Gold sur ce compte.");
  const customer = owner.stripe_customer_id;
  const subscription = (await goldSubscriptions(stripe, customer)).find(({ status }) => !terminal.has(status) && status !== "incomplete");

  if (action === "card") {
    const intent = await stripe.setupIntents.create({ customer, payment_method_types: ["card"], usage: "off_session", metadata: { kind: KIND, driverId } });
    return { form: { type: "setup", clientSecret: intent.client_secret, publicKey: paymentPublicKeys[env] } };
  }
  if (action === "card-save") {
    const methodId = String(body.paymentMethodId || "");
    if (!/^pm_[A-Za-z0-9_]{1,150}$/.test(methodId)) throw new GoldMessage("Carte non confirmée.");
    const method = await stripe.paymentMethods.retrieve(methodId);
    if (method.type !== "card" || objectId(method.customer) !== customer) throw new GoldMessage("Carte non confirmée.");
    const setups = await stripe.setupIntents.list({ customer, payment_method: methodId, limit: 10 });
    if (!setups.data.some(({ status }) => status === "succeeded")) throw new GoldMessage("Carte non confirmée.");
    await stripe.customers.update(customer, { invoice_settings: { default_payment_method: methodId } });
    if (subscription) await stripe.subscriptions.update(subscription.id, { default_payment_method: methodId });
    // Paiement en retard : la nouvelle carte est essayée tout de suite.
    const invoice = subscription?.latest_invoice;
    if (subscription?.status === "past_due" && invoice?.status === "open") {
      try { await stripe.invoices.pay(invoice.id, { payment_method: methodId }); }
      catch { return view({ message: "Carte enregistrée, mais le paiement en retard a été refusé par la banque." }); }
    }
    return view({ message: "Carte enregistrée." });
  }
  if (!subscription) throw new GoldMessage("Aucun abonnement StrasDrive Gold en cours.");
  if (action === "cancel") {
    if (!endsSoon(subscription)) await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true });
    return view();
  }
  if (action === "resume") {
    if (subscription.cancel_at_period_end) await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: false });
    else if (subscription.cancel_at) await stripe.subscriptions.update(subscription.id, { cancel_at: "" });
    return view();
  }
  throw new GoldMessage("Action inconnue.");
}

/** Écran « StrasDrive Gold » de l'app : tout se gère sans quitter l'application. */
export async function goldAccount(admin, driverId, action, body = {}, email = null) {
  try {
    return await goldAction(admin, driverId, action, body, email);
  } catch (error) {
    if (error instanceof GoldMessage) throw error;
    console.error("StrasDrive Gold (app)", error?.message || error);
    throw new Error("Abonnement StrasDrive Gold momentanément indisponible. Réessayez ou contactez l’assistance.");
  }
}

// Gold uses a dedicated customer. Deleting it in Stripe stops its subscriptions before
// the account erasure RPC cascades the local billing link.
export async function closeGoldBillingForDeletedAccount(admin, driverId) {
  const result = await admin.from(TABLE).select("environment,stripe_customer_id").eq("driver_id", driverId);
  if (["42P01", "PGRST205"].includes(result.error?.code)) return;
  for (const row of required(result)) {
    const stripe = createStripeClient(row.environment);
    const customer = await stripe.customers.retrieve(row.stripe_customer_id);
    if (!customer.deleted) await stripe.customers.del(customer.id);
  }
}

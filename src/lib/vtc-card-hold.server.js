import { paymentEnvironment } from "./payment-mode.server";
import { paymentPublicKeys } from "./payment-public-keys";
import { createStripeClient } from './stripe.server';
import { resolveOrCreateCustomer } from './vtc-checkout.server';

async function stripeClient() {
  const env = await paymentEnvironment();
  return createStripeClient(env);
}
function cents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100 && Math.abs(Math.round(amount * 100) - amount * 100) > 1e-7)
    throw new Error('Montant en euros invalide');
  const result = Math.round(amount * 100);
  if (!Number.isSafeInteger(result)) throw new Error('Montant trop élevé');
  return result;
}
/** Turns a Stripe card error (English) into a short French message for the rider. null if not a card error. */
function frenchCardError(error) {
  if (!error || error.type !== 'StripeCardError') return null;
  const byDecline = {
    insufficient_funds: 'Carte refusée : fonds insuffisants.',
    lost_card: 'Carte refusée. Contactez votre banque.',
    stolen_card: 'Carte refusée. Contactez votre banque.',
    card_velocity_exceeded: 'Carte refusée : limite atteinte. Contactez votre banque.',
    do_not_honor: 'Carte refusée par votre banque.',
    generic_decline: 'Carte refusée par votre banque.',
  };
  const byCode = {
    expired_card: 'Carte expirée.',
    incorrect_cvc: 'Code de sécurité (CVC) incorrect.',
    incorrect_number: 'Numéro de carte incorrect.',
    processing_error: 'Erreur lors du traitement de la carte, réessayez.',
  };
  return byDecline[error.decline_code] || byCode[error.code] || 'Votre carte a été refusée.';
}
function requiredId(value, name) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(value)) throw new Error(name + ' invalide');
  return value;
}

/** Prépare l'enregistrement d'une carte sans prélèvement. Le client doit confirmer le SetupIntent côté Stripe. */
export async function createCardSetupIntent(admin, { userId, email }) {
  requiredId(userId, 'Utilisateur');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId, email });
  const intent = await stripe.setupIntents.create({
    customer: customerId, payment_method_types: ['card'], usage: 'off_session',
    metadata: { userId },
  }, { idempotencyKey: `card-setup-${userId}-${crypto.randomUUID()}` });
  return { clientSecret: intent.client_secret, customerId, publicKey: paymentPublicKeys[await paymentEnvironment()] };
}

/** App native : enregistrement de carte via la page Stripe hébergée (sans SDK dans l'app). */
export async function createCardSetupSession(admin, { userId, email, returnUrl }) {
  requiredId(userId, 'Utilisateur');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId, email });
  const session = await stripe.checkout.sessions.create({
    mode: 'setup', customer: customerId, payment_method_types: ['card'], currency: 'eur',
    success_url: `${returnUrl}?card_session={CHECKOUT_SESSION_ID}`,
    cancel_url: returnUrl,
    setup_intent_data: { metadata: { userId } },
    metadata: { userId, kind: 'card_setup' },
  });
  return { url: session.url, sessionId: session.id };
}

export async function completeCardSetupSession(admin, { userId, sessionId }) {
  requiredId(userId, 'Utilisateur');
  if (typeof sessionId !== 'string' || !/^cs_[A-Za-z0-9_]+$/.test(sessionId)) throw new Error('Session invalide');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId });
  const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['setup_intent'] });
  if (session.customer !== customerId || session.metadata?.userId !== userId || session.metadata?.kind !== 'card_setup')
    throw new Error('Session inaccessible');
  const intent = session.setup_intent;
  if (session.status !== 'complete' || !intent || intent.status !== 'succeeded' || !intent.payment_method)
    throw new Error('Carte non confirmée');
  const paymentMethodId = typeof intent.payment_method === 'string' ? intent.payment_method : intent.payment_method.id;
  return saveRiderCard(admin, { userId, paymentMethodId, isDefault: true });
}

/** N'enregistre que les métadonnées d'une carte confirmée et appartenant à ce client Stripe. */
export async function saveRiderCard(admin, { userId, paymentMethodId, isDefault = false }) {
  requiredId(userId, 'Utilisateur');
  requiredId(paymentMethodId, 'Moyen de paiement');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId });
  const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
  if (pm.type !== 'card' || pm.customer !== customerId) throw new Error('Cette carte ne correspond pas au client');
  const setups = await stripe.setupIntents.list({ customer: customerId, payment_method: paymentMethodId, limit: 10 });
  if (!setups.data.some(intent => intent.status === 'succeeded' && intent.usage === 'off_session'))
    throw new Error('Carte non confirmée pour les paiements futurs');
  // Default flag changes must be atomic in the database to avoid two default cards.
  const { data, error } = await admin.from('rider_payment_methods').upsert({
    user_id: userId, stripe_payment_method_id: pm.id, environment: await paymentEnvironment(),
    brand: pm.card.brand, last4: pm.card.last4,
    exp_month: pm.card.exp_month, exp_year: pm.card.exp_year,
    is_default: Boolean(isDefault),
  }, { onConflict: 'stripe_payment_method_id' }).select().single();
  if (error) throw new Error(error.message);
  return data;
}

/** Réserve les fonds sans encaisser. Ne doit être appelé qu'après vérification serveur du prix et de la course. */
export async function holdRideFare(admin, { userId, rideId, fareEuros, paymentMethodId, scheduled = false }) {
  requiredId(userId, 'Utilisateur');
  requiredId(rideId, 'Course');
  requiredId(paymentMethodId, 'Moyen de paiement');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId });
  const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
  if (pm.customer !== customerId || pm.type !== 'card') throw new Error('Carte non autorisée');
  let intent;
  const hold = (key) => stripe.paymentIntents.create({
      amount: cents(fareEuros), currency: 'eur', customer: customerId,
      payment_method: paymentMethodId, capture_method: 'manual',
      confirm: true, off_session: true,
      metadata: { ride_id: rideId, user_id: userId, type: 'ride_hold' },
      description: `StrasDrive — Empreinte course ${rideId}`,
    }, { idempotencyKey: key });
  try {
    intent = await hold(`ride-hold-${rideId}`);
    // Réservation relancée après un départ manqué : la même clé rendrait l’ancienne empreinte, déjà libérée.
    for (let n = 2; scheduled && n < 6 && (await stripe.paymentIntents.retrieve(intent.id)).status === 'canceled'; n++)
      intent = await hold(`ride-hold-${rideId}-${n}`);
  } catch (error) {
    // Carte refusée : Stripe laisse le paiement ouvert (requires_payment_method). On le ferme pour ne rien laisser traîner.
    const failedId = error?.raw?.payment_intent?.id || error?.payment_intent?.id;
    if (failedId) await stripe.paymentIntents.cancel(failedId).catch(() => {});
    const french = frenchCardError(error);
    if (french) throw new Error(french);
    throw error;
  }
  return { intentId: intent.id, status: intent.status };
}

/** Nouveau prix en cours de course : une deuxième empreinte, sur la même carte, avant de libérer la première. */
export async function replaceRideHold(admin, { userId, paymentIntentId, fareEuros }) {
  requiredId(paymentIntentId, 'Empreinte');
  const stripe = await stripeClient();
  const current = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (current.status !== 'requires_capture' || current.metadata?.user_id !== userId) throw new Error('Empreinte non modifiable');
  if (cents(fareEuros) <= current.amount_capturable) return null;
  const card = typeof current.payment_method === 'string' ? current.payment_method : current.payment_method?.id;
  const hold = await holdRideFare(admin, { userId, rideId: crypto.randomUUID(), fareEuros, paymentMethodId: card });
  if (hold.status === 'requires_capture') return hold;
  await stripe.paymentIntents.cancel(hold.intentId).catch(() => {});
  throw new Error('La banque demande une validation supplémentaire de la carte.');
}

/** Encaisse au maximum le montant encore autorisé. Appel réservé au serveur après contrôle de la course. */
export async function captureRideFare(admin, { paymentIntentId, finalFareEuros }) {
  requiredId(paymentIntentId, 'Empreinte');
  const stripe = await stripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  const captureAmount = cents(finalFareEuros);
  if (intent.status !== 'requires_capture') throw new Error('Empreinte non capturable');
  if (captureAmount > intent.amount_capturable) throw new Error('Montant final supérieur à l’autorisation bancaire');
  const captured = await stripe.paymentIntents.capture(paymentIntentId, {
    amount_to_capture: captureAmount,
  }, { idempotencyKey: `ride-capture-${paymentIntentId}` });
  return { intentId: captured.id, status: captured.status, amountCaptured: captured.amount_received / 100 };
}

/** Annule l'empreinte ; le délai de libération des fonds dépend de la banque. */
export async function cancelRideHold(admin, { paymentIntentId }) {
  requiredId(paymentIntentId, 'Empreinte');
  const stripe = await stripeClient();
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  if (intent.status === 'canceled') return { intentId: intent.id, status: intent.status };
  if (intent.status !== 'requires_capture') throw new Error('Empreinte non annulable');
  const canceled = await stripe.paymentIntents.cancel(paymentIntentId, {}, {
    idempotencyKey: `ride-cancel-${paymentIntentId}`,
  });
  return { intentId: canceled.id, status: canceled.status };
}

/** Liste des cartes enregistrées du passager, sans données bancaires sensibles. */
export async function listRiderCards(admin, userId) {
  requiredId(userId, 'Utilisateur');
  const { data, error } = await admin.from('rider_payment_methods')
    .select('id, brand, last4, exp_month, exp_year, is_default, created_at')
    .eq('user_id', userId).eq('environment', await paymentEnvironment())
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return data || [];
}

/** Détache la carte Stripe et supprime son enregistrement local. */
export async function deleteRiderCard(admin, { userId, cardId }) {
  requiredId(userId, 'Utilisateur');
  requiredId(cardId, 'Identifiant carte');
  const { data: card, error: fetchErr } = await admin.from('rider_payment_methods')
    .select('id, stripe_payment_method_id').eq('id', cardId).eq('user_id', userId).single();
  if (fetchErr || !card) throw new Error('Carte introuvable');
  const stripe = await stripeClient();
  const customerId = await resolveOrCreateCustomer(stripe, { userId });
  const pm = await stripe.paymentMethods.retrieve(card.stripe_payment_method_id);
  if (pm.customer && pm.customer !== customerId) throw new Error('Carte associée à un autre client Stripe');
  if (pm.customer === customerId) await stripe.paymentMethods.detach(pm.id);
  const { error } = await admin.from('rider_payment_methods').delete().eq('id', cardId).eq('user_id', userId);
  if (error) throw new Error(error.message);
  return { ok: true };
}

/** Définit une carte appartenant au passager comme carte par défaut. */
export async function setDefaultRiderCard(admin, { userId, cardId }) {
  requiredId(userId, 'Utilisateur');
  requiredId(cardId, 'Identifiant carte');
  const { data: card, error: lookupError } = await admin.from('rider_payment_methods')
    .select('id').eq('id', cardId).eq('user_id', userId).maybeSingle();
  if (lookupError || !card) throw new Error('Carte introuvable');
  const cleared = await admin.from('rider_payment_methods').update({ is_default: false }).eq('user_id', userId);
  if (cleared.error) throw new Error(cleared.error.message);
  const { data, error } = await admin.from('rider_payment_methods')
    .update({ is_default: true }).eq('id', cardId).eq('user_id', userId).select('id').maybeSingle();
  if (error || !data) throw new Error(error?.message || 'Carte introuvable');
  return { ok: true };
}

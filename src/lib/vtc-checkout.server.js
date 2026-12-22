import { paymentEnvironment, trackedCheckout, finishTrackedCheckout } from "./payment-mode.server";
import { createStripeClient, getStripeErrorMessage } from "./stripe.server";
import { paymentPublicKeys } from "./payment-public-keys";
import { topupAmountProblem, toCents, isStripeEnv, cardBookingExpired, safeOrigin } from "./vtc-checkout";
const VEHICLE_CLASS_LABELS = { economy: "Go", comfort: "Comfort", pet: "Pet", xl: "XL" };

// Reuse only a Stripe Customer already linked to this verified user; matching email alone never transfers ownership.
export async function resolveOrCreateCustomer(stripe, options) {
  if (options.userId && !/^[a-zA-Z0-9_-]+$/.test(options.userId)) throw new Error("Invalid userId");
  if (options.userId) {
    const found = await stripe.customers.search({ query: `metadata['userId']:'${options.userId}'`, limit: 1 });
    if (found.data.length) return found.data[0].id;
  }
  if (options.email) {
    const existing = await stripe.customers.list({ email: options.email, limit: 1 });
    const owned = existing.data.find(customer => customer.metadata?.userId === options.userId);
    if (owned && options.userId) return owned.id;
  }
  // Stripe's customer search index lags a second, so a card attached right after sign-up did not find
  // the just-created customer and made a duplicate. The idempotency key (per user) makes two near-
  // simultaneous creates return the SAME customer instead (load test, Dec 2026).
  const created = await stripe.customers.create(
    {
      ...(options.email && { email: options.email }),
      ...(options.userId && { metadata: { userId: options.userId } }),
    },
    options.userId ? { idempotencyKey: `customer-${options.userId}` } : undefined,
  );
  return created.id;
}

/** Credits the paid amount of a Checkout Session to its user's wallet. Idempotent per session (webhook + return page). */
export async function creditPaidSession(admin, session) {
  if (session?.metadata?.kind === "debt") {
    const { applyDebtSession } = await import("./rider-debts.server");
    const applied = await applyDebtSession(admin, session);
    if (applied) await finishTrackedCheckout(admin, session, "completed");
    return applied;
  }
  const userId = session?.metadata?.userId;
  if (!userId || session.payment_status !== "paid") return false;
  if (!Number.isSafeInteger(session.amount_total) || session.amount_total <= 0 ||
      !["topup", "ride"].includes(session.metadata?.kind) ||
      session.client_reference_id !== userId) {
    throw new Error("Session de paiement invalide : crédit refusé");
  }
  const configuredEnv = (await paymentEnvironment());
  if (!isStripeEnv(configuredEnv) || session.livemode !== (configuredEnv === "live") ||
      session.currency?.toLowerCase() !== "eur" || session.mode !== "payment") {
    throw new Error("Environnement ou devise de paiement non autorisé");
  }
  const { error } = await admin.rpc("wallet_entry", {
    _user: userId,
    _amount: session.amount_total / 100,
    _type: "topup",
    _provider: session.id,
  });
  if (error) throw new Error("Le paiement a été reçu mais doit être réconcilié — contactez le support");
  await finishTrackedCheckout(admin, session, "completed");
  return true;
}

// Expire only the matching booking; a claimed or completed ride cannot be released.
export async function releaseAbandonedCompensation(admin, bookingId, sessionId) {
  const expired = await admin.from("card_bookings").update({ status: "expired" })
    .eq("id", bookingId).eq("stripe_session_id", sessionId).eq("status", "pending").select("id");
  if (expired.error) throw new Error(expired.error.message);
  // Retry safely after a partial failure, without releasing another booking's reservation.
  const booking = await admin.from("card_bookings").select("id,status")
    .eq("id", bookingId).eq("stripe_session_id", sessionId).maybeSingle();
  if (booking.error) throw new Error(booking.error.message);
  if (booking.data?.status !== "expired") return false;
  const released = await admin.from("rider_compensations")
    .update({ status: "available", reserved_booking_id: null })
    .eq("reserved_booking_id", bookingId).eq("status", "reserved");
  if (released.error) throw new Error(released.error.message);
  return true;
}

function embeddedSession(admin, stripe, { uid, customer, amount, name, returnUrl, metadata }) {
  return trackedCheckout(admin, stripe, {
    mode: "payment",
    ui_mode: "embedded_page",
    redirect_on_completion: "if_required",
    return_url: returnUrl,
    customer,
    client_reference_id: uid,
    line_items: [{ price_data: { currency: "eur", unit_amount: toCents(amount), product_data: { name } }, quantity: 1 }],
    payment_intent_data: { description: name, metadata },
    metadata,
  });
}

/** App native : même session de paiement que la page Stripe, mais affichée par le formulaire intégré à l'app (pay.html). */
async function inAppSession(admin, stripe, { uid, customer, cents, name, metadata, env, base }) {
  const session = await trackedCheckout(admin, stripe, {
    mode: "payment",
    ui_mode: "elements",
    customer,
    client_reference_id: uid,
    payment_method_types: ["card"],
    // Les cartes déjà enregistrées dans l'app sont proposées d'office.
    saved_payment_method_options: { allow_redisplay_filters: ["always", "limited", "unspecified"] },
    line_items: [{ price_data: { currency: "eur", unit_amount: cents, product_data: { name } }, quantity: 1 }],
    payment_intent_data: { description: name, metadata },
    metadata,
    return_url: `${base}/pay.html?return=checkout`,
  });
  return { clientSecret: session.client_secret, sessionId: session.id, publicKey: paymentPublicKeys[env], amountCents: cents };
}

/**
 * Card payments: wallet top-up (free amount) and ride paid by card at booking.
 * A card ride credits the exact fare to the wallet, then the ride is booked with that fare and settled from the wallet.
 */
export async function handleCheckout({ admin, uid, role, email, p, q, method, body, createRide, quoteRide, resolveFavorite, serializeRide, cardBookingProblem, preparePassenger }) {
  // L'app native n'a pas le jeton Stripe du navigateur : elle demande « hosted » et le serveur impose son propre environnement.
  const inApp = method === "POST" && body.inApp === true;
  const hosted = method === "GET" ? q.get("hosted") === "1" : body.hosted === true || inApp;
  const env = (method === "GET" ? q.get("env") : body.environment) || (hosted ? (await paymentEnvironment()) : undefined);
  // Never let a request select the Stripe account whose payments fund the real wallet.
  // Configure PAYMENTS_STRIPE_ENV (sandbox/live) on the server; no implicit sandbox fallback.
  const configuredEnv = (await paymentEnvironment());
  if (!isStripeEnv(configuredEnv) || env !== configuredEnv) {
    throw new Error("Environnement de paiement indisponible ou non autorisé");
  }
  let stripe;
  try {
    stripe = createStripeClient(env);
  } catch {
    throw new Error("Le paiement par carte n’est pas encore activé");
  }
  try {
    if (p === "/api/wallet/checkout" && method === "POST") {
      const problem = topupAmountProblem(body.amount);
      if (problem) return { error: problem };
      const origin = safeOrigin(body.origin, process.env.APP_URL || '');
      if (!origin) return { error: "Adresse de retour invalide" };
      const customer = await resolveOrCreateCustomer(stripe, { email, userId: uid });
      const metadata = { userId: uid, kind: "topup" };
      if (hosted) {
        const base = process.env.APP_URL || "https://strasdrive.fr";
        const name = "Recharge du portefeuille StrasDrive";
        if (inApp) return await inAppSession(admin, stripe, { uid, customer, cents: toCents(Number(body.amount)), name, metadata, env, base });
        const page = await trackedCheckout(admin, stripe, {
          mode: "payment",
          customer,
          client_reference_id: uid,
          line_items: [{ price_data: { currency: "eur", unit_amount: toCents(Number(body.amount)), product_data: { name } }, quantity: 1 }],
          payment_intent_data: { description: name, metadata },
          metadata,
          success_url: `${base}/wallet?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/wallet`,
        });
        return { url: page.url, sessionId: page.id };
      }
      const session = await embeddedSession(admin, stripe, {
        uid, customer, amount: Number(body.amount), metadata,
        name: "Recharge du portefeuille StrasDrive",
        returnUrl: `${origin}${body.view === "rider" ? "" : role === "driver" ? "/driver" : ""}/wallet?session_id={CHECKOUT_SESSION_ID}`,
      });
      return { clientSecret: session.client_secret, sessionId: session.id };
    }
    if (p === "/api/wallet/checkout") {
      const session = await stripe.checkout.sessions.retrieve(String(q.get("session_id") || ""));
      if (session.metadata?.userId !== uid || session.metadata?.kind !== "topup") return { error: "Paiement inaccessible" };
      if (session.payment_status !== "paid") return { paid: false };
      if (!await creditPaidSession(admin, session)) return { paid: false, credited: false };
      return { paid: true, credited: true, amount: session.amount_total / 100 };
    }
    if (p === "/api/riders/me/debts/checkout" && method === "POST") {
      const { riderDebtView } = await import("./rider-debts.server");
      const { repaymentProblem } = await import("./rider-debts");
      const view = await riderDebtView(admin, uid);
      const debt = view.debts.find((d) => d.dueCents > 0);
      const problem = repaymentProblem(debt?.dueCents);
      if (problem) return { error: problem };
      const origin = safeOrigin(body.origin, process.env.APP_URL || '');
      if (!origin) return { error: "Adresse de retour invalide" };
      const customer = await resolveOrCreateCustomer(stripe, { email, userId: uid });
      if (hosted) {
        const base = process.env.APP_URL || "https://strasdrive.fr";
        const name = "Régularisation du solde StrasDrive";
        const metadata = { userId: uid, kind: "debt", debtId: debt.id };
        if (inApp) return await inAppSession(admin, stripe, { uid, customer, cents: debt.dueCents, name, metadata, env, base });
        const page = await trackedCheckout(admin, stripe, {
          mode: "payment",
          customer,
          client_reference_id: uid,
          line_items: [{ price_data: { currency: "eur", unit_amount: toCents(debt.dueCents / 100), product_data: { name } }, quantity: 1 }],
          payment_intent_data: { description: name, metadata },
          metadata,
          success_url: `${base}/dashboard?debt_session={CHECKOUT_SESSION_ID}`,
          cancel_url: `${base}/dashboard`,
        });
        return { url: page.url, sessionId: page.id };
      }
      const session = await embeddedSession(admin, stripe, {
        uid, customer, amount: debt.dueCents / 100, metadata: { userId: uid, kind: "debt", debtId: debt.id },
        name: "Régularisation du solde StrasDrive",
        returnUrl: `${origin}/dashboard?debt_session={CHECKOUT_SESSION_ID}`,
      });
      return { clientSecret: session.client_secret, sessionId: session.id };
    }
    if (p === "/api/riders/me/debts/checkout") {
      const session = await stripe.checkout.sessions.retrieve(String(q.get("session_id") || ""));
      if (session.metadata?.userId !== uid || session.metadata?.kind !== "debt") return { error: "Paiement inaccessible" };
      if (session.payment_status !== "paid") return { paid: false };
      return { paid: await creditPaidSession(admin, session) };
    }
    if (p === "/api/rides/card-checkout") {
      await preparePassenger();
      const origin = safeOrigin(body.origin, process.env.APP_URL || '');
      if (!origin) return { error: "Adresse de retour invalide" };
      // The favorite choice is kept with the paid booking so the ride never changes circuit after payment.
      const favorite = body.favorite === true ? await resolveFavorite() : null;
      const vehicleType = favorite ? favorite.vehicleType : body.vehicleType;
      let { fare, route } = await quoteRide({ ...body, vehicleType });
      const payProblem = cardBookingProblem(fare);
      if (payProblem) return { error: payProblem };
      const { data: booking, error } = await admin
        .from("card_bookings")
        .insert({ rider_id: uid, vehicle_type: vehicleType, pickup: body.pickup, dropoff: body.dropoff, route, fare, environment: env, favorite_driver_id: favorite?.driverId || null })
        .select("id")
        .single();
      if (error) return { error: "La réservation n’a pas pu être préparée" };
      if (fare.compensation) {
        const reserved = await admin.rpc("reserve_rider_compensation", { _rider: uid, _booking: booking.id });
        if (reserved.error || reserved.data?.id !== fare.compensation.id) return { error: "Cette compensation a déjà été réservée. Relancez votre devis." };
        fare = { ...fare, compensation: { ...fare.compensation, bookingId: booking.id } };
        const updated = await admin.from("card_bookings").update({ fare }).eq("id", booking.id).eq("status", "pending");
        if (updated.error) return { error: "Compensation réservée ; paiement non démarré. Contactez l’assistance." };
      }
      const customer = await resolveOrCreateCustomer(stripe, { email, userId: uid });
      const metadata = { userId: uid, kind: "ride", bookingId: booking.id };
      const session = await embeddedSession(admin, stripe, {
        uid, customer, amount: fare.total, metadata,
        name: `Course StrasDrive ${VEHICLE_CLASS_LABELS[vehicleType] || ""}`.trim(),
        returnUrl: `${origin}/dashboard?card_session={CHECKOUT_SESSION_ID}`,
      });
      const linked = await admin.from("card_bookings").update({ stripe_session_id: session.id }).eq("id", booking.id).select("id");
      if (linked.error || linked.data?.length !== 1) return { error: "Session de paiement créée mais non enregistrée. Aucun paiement ne doit être lancé ; contactez le support." };
      return { clientSecret: session.client_secret, sessionId: session.id, amount: fare.total };
    }
    if (p === "/api/rides/card-confirm") {
      const session = await stripe.checkout.sessions.retrieve(String(body.sessionId || ""));
      if (session.metadata?.userId !== uid || session.metadata?.kind !== "ride" ||
          !session.metadata?.bookingId) return { error: "Paiement inaccessible" };
      if (session.payment_status !== "paid") return { paid: false };
      if (!await creditPaidSession(admin, session)) return { paid: false, booked: false };
      const { data: booking, error: bookingError } = await admin
        .from("card_bookings").select("*").eq("id", session.metadata.bookingId).eq("rider_id", uid).maybeSingle();
      if (bookingError) return { paid: true, booked: false, error: "Impossible de vérifier la réservation payée. Contactez le support." };
      if (!booking) return { paid: true, booked: false };
      if (booking.environment !== env || booking.stripe_session_id !== session.id) {
        return { paid: true, booked: false, error: "La session de paiement ne correspond pas à cette réservation. Contactez le support." };
      }
      if (booking.ride_id) return { paid: true, booked: true, ride: await serializeRide(booking.ride_id) };
      if (booking.status !== "pending") return { paid: true, booked: false, processing: booking.status === "booking" };
      if (cardBookingExpired(booking.created_at)) {
        const expired = await releaseAbandonedCompensation(admin, booking.id, session.id);
        if (!expired) return { paid: true, booked: false, processing: true };
        return { paid: true, booked: false, expired: true };
      }
      // Only one confirmation (return page or callback) may create the ride.
      const { data: claimed, error: claimError } = await admin
        .from("card_bookings").update({ status: "booking" }).eq("id", booking.id).eq("status", "pending").select("id");
      if (claimError) return { paid: true, booked: false, error: "Impossible de confirmer la réservation payée. Contactez le support." };
      if (!claimed?.length) return { paid: true, booked: false, processing: true };
      try {
        const ride = await createRide({
          vehicleType: booking.vehicle_type, pickup: booking.pickup, dropoff: booking.dropoff,
          route: booking.route, fare: booking.fare, payment: { method: "card", stripeSessionId: session.id },
          favoriteDriverId: booking.favorite_driver_id || null,
        });
        const saved = await admin.from("card_bookings").update({ status: "booked", ride_id: ride.id }).eq("id", booking.id).eq("status", "booking").select("id");
        if (saved.error || saved.data?.length !== 1) {
          // Ride creation already succeeded: never reset to pending or create it again.
          return { paid: true, booked: false, processing: true, error: "Course créée mais confirmation non enregistrée. Contactez le support." };
        }
        return { paid: true, booked: true, ride };
      } catch (e) {
        // Only release our own claim; do not overwrite a concurrently completed booking.
        const reset = await admin.from("card_bookings").update({ status: "pending" }).eq("id", booking.id).eq("status", "booking").is("ride_id", null).select("id");
        if (reset.error || reset.data?.length !== 1) {
          return { paid: true, booked: false, processing: true, error: "Échec de création de la course ; état de réservation à vérifier par le support." };
        }
        return { paid: true, booked: false, error: `${e?.message || "La course n’a pas pu être créée"} — le montant payé est sur votre portefeuille` };
      }
    }
  } catch (error) {
    return { error: getStripeErrorMessage(error) };
  }
  throw new Error("Action de paiement inconnue");
}

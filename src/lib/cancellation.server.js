import { paymentEnvironment } from "./payment-mode.server";
import { supplementOutcome } from "./rider-debts";
import { createStripeClient } from "./stripe.server";
import {
  CANCELLATION_MESSAGES,
  advanceCashAllowed,
  approachAnomaly,
  cancellationDecision,
  compensationFare,
  roadDeviationMeters,
} from "./cancellation-rules";

const required = (result) => {
  if (result.error) throw new Error(result.error.message);
  return result.data;
};
// Read on every ride-status poll: shared 15 s per server copy; an admin save clears it here at once.
let settingsCache = null;
export function forgetCancellationSettings() {
  settingsCache = null;
}
export async function cancellationSettings(db) {
  if (settingsCache && Date.now() - settingsCache.at < 15000) return settingsCache.value;
  const value = required(await db.from("cancellation_settings").select("*").eq("id", 1).single());
  settingsCache = { at: Date.now(), value };
  return value;
}
export async function cancellationPolicy(db, ride, actor) {
  const settings = await cancellationSettings(db);
  const anomaly = required(
    await db
      .from("ride_approach_anomalies")
      .select("reason,detected_at")
      .eq("ride_id", ride.id)
      .eq("driver_id", ride.driver_id || "00000000-0000-0000-0000-000000000000")
      .maybeSingle(),
  );
  const now = Date.now();
  const enabled =
    settings.finance_enabled &&
    ((await paymentEnvironment()) === "sandbox" || settings.live_authorized);
  if (!enabled)
    return {
      enabled: false,
      advanceAllowed: false,
      anomaly: Boolean(anomaly),
      serverNow: new Date(now).toISOString(),
    };
  const decision = cancellationDecision(ride, {
    now,
    anomaly: Boolean(anomaly),
    actor: actor === ride.driver_id ? "driver" : "rider",
  });
  return {
    enabled: true,
    fee: decision.amountCents / 100,
    free: decision.free,
    anomaly: Boolean(anomaly),
    freeUntil: ride.accepted_at
      ? new Date(Date.parse(ride.accepted_at) + 180000).toISOString()
      : null,
    noShowAt: ride.arrived_at ? new Date(Date.parse(ride.arrived_at) + 420000).toISOString() : null,
    advanceAllowed: advanceCashAllowed(ride),
    serverNow: new Date(now).toISOString(),
  };
}
export async function availableCompensation(db, riderId) {
  const settings = await cancellationSettings(db);
  // No financial rollout through a quote or forged request.
  if (
    !settings.compensation_enabled ||
    !settings.finance_enabled ||
    ((await paymentEnvironment()) === "live" && !settings.live_authorized)
  )
    return null;
  return required(
    await db
      .from("rider_compensations")
      .select("*")
      .eq("rider_id", riderId)
      .eq("status", "available")
      .order("created_at")
      .limit(1)
      .maybeSingle(),
  );
}
export async function compensatedQuote(db, riderId, quote) {
  const comp = await availableCompensation(db, riderId);
  return {
    ...quote,
    estimates: Object.fromEntries(
      Object.entries(quote.estimates).map(([key, fare]) => [key, compensationFare(fare, comp)]),
    ),
  };
}
export async function consumeCompensation(db, ride, bookingId = null) {
  if (!ride.fare?.compensation?.id) return;
  required(
    await db.rpc("consume_rider_compensation", {
      _ride: ride.id,
      _compensation: ride.fare.compensation.id,
      _booking: bookingId,
    }),
  );
}
export async function processCancellationOperation(db, id) {
  const op = required(await db.rpc("claim_cancellation_operation", { _id: id }));
  if (!op?.id)
    return required(await db.from("cancellation_operations").select("*").eq("id", id).single());
  try {
    const result = await settleCancellationWithStripe(op);
    return required(
      await db.rpc("finish_cancellation_operation", {
        _id: op.id,
        _lease: op.lease_token,
        _result: result,
      }),
    );
  } catch (error) {
    // The lease expires naturally: a timeout may have happened AFTER Stripe performed the request.
    required(
      await db
        .from("cancellation_operations")
        .update({ failure: "Paiement à vérifier ; nouvelle tentative avec la même référence." })
        .eq("id", op.id)
        .eq("lease_token", op.lease_token),
    );
    console.error("Réconciliation annulation", op.id, error?.message);
    return { ...op, pending: true };
  }
}
export async function settleCancellationWithStripe(op, suppliedStripe) {
  if (op.payment_method === "cash")
    return { status: "succeeded", fundedBy: "strasdrive", amountCents: op.amount_cents };
  if (op.payment_snapshot?.free) {
    if (op.amount_cents > 0) throw new Error("Course promotionnelle à examiner sans prélèvement");
    return { status: "succeeded", amountCents: 0 };
  }
  const stripe = suppliedStripe || createStripeClient(op.environment);
  const payment = op.payment_snapshot;
  if (payment?.intent_id) {
    const pi = await stripe.paymentIntents.retrieve(payment.intent_id);
    if (
      pi.currency !== "eur" ||
      pi.metadata?.user_id !== op.rider_id ||
      pi.livemode !== (op.environment === "live")
    )
      throw new Error("Autorisation bancaire non conforme");
    if (op.amount_cents === 0) {
      if (pi.status === "requires_capture")
        await stripe.paymentIntents.cancel(
          pi.id,
          {},
          { idempotencyKey: `cancellation-release-${op.id}` },
        );
      else if (pi.status !== "canceled") throw new Error("Autorisation non libérable");
    } else {
      const capture = Math.min(op.amount_cents, pi.amount);
      if (pi.status === "requires_capture") {
        const captured = await stripe.paymentIntents.capture(
          pi.id,
          { amount_to_capture: capture },
          { idempotencyKey: `cancellation-capture-${op.id}` },
        );
        if (captured.status !== "succeeded" || captured.amount_received !== capture)
          throw new Error("Capture non confirmée");
      } else if (pi.status !== "succeeded" || pi.amount_received !== capture)
        throw new Error("Montant capturé différent");
      if (op.amount_cents > capture) {
        const extra = await stripe.paymentIntents.create(
          {
            amount: op.amount_cents - capture,
            currency: "eur",
            customer: pi.customer,
            payment_method: pi.payment_method,
            confirm: true,
            off_session: true,
            metadata: { user_id: op.rider_id, cancellation_id: op.id },
          },
          { idempotencyKey: `cancellation-extra-${op.id}` },
        );
        if (extra.status !== "succeeded") throw new Error("Complément bancaire non confirmé");
      }
    }
    return { status: "succeeded", intentId: pi.id, amountCents: op.amount_cents };
  }
  if (payment?.stripeSessionId) {
    const session = await stripe.checkout.sessions.retrieve(payment.stripeSessionId);
    if (
      session.metadata?.userId !== op.rider_id ||
      session.payment_status !== "paid" ||
      session.currency !== "eur" ||
      session.livemode !== (op.environment === "live")
    )
      throw new Error("Paiement déjà encaissé non conforme");
    const amount = session.amount_total;
    if (
      !Number.isSafeInteger(amount) ||
      amount < op.amount_cents ||
      typeof session.payment_intent !== "string"
    )
      throw new Error("Paiement à réconcilier");
    if (amount > op.amount_cents) {
      const refund = await stripe.refunds.create(
        {
          payment_intent: session.payment_intent,
          amount: amount - op.amount_cents,
          metadata: { cancellation_id: op.id },
        },
        { idempotencyKey: `cancellation-refund-${op.id}` },
      );
      if (refund.status !== "succeeded") throw new Error("Remboursement en attente");
      return {
        status: "succeeded",
        refundId: refund.id,
        amountCents: op.amount_cents,
        prepaidCreditCents: amount,
      };
    }
    return { status: "succeeded", amountCents: op.amount_cents, prepaidCreditCents: amount };
  }
  if (op.amount_cents > 0) throw new Error("Aucun paiement bancaire utilisable ; examen requis");
  return { status: "succeeded", amountCents: 0 };
}
export async function cancelRideV2(db, ride, userId, reason, send, expected = null) {
  const env = (await paymentEnvironment());
  if (!["sandbox", "live"].includes(env)) throw new Error("Environnement bancaire non configuré");
  if (expected !== null && (!Number.isSafeInteger(expected) || expected < 0))
    throw new Error("Frais confirmés invalides");
  const op = required(
    await db.rpc("prepare_confirmed_ride_cancellation", {
      _ride: ride.id,
      _actor: userId,
      _reason: reason,
      _environment: env,
      _expected: expected,
    }),
  );
  const finished = await processCancellationOperation(db, op.id);
  if (send)
    await drainCancellationNotifications(db, send).catch((error) =>
      console.error("Notifications annulation", error?.message),
    );
  return { operationId: finished.id, state: finished.status, amount: finished.amount_cents / 100 };
}
export async function observeApproach(db, ride, fix, send) {
  const settings = await cancellationSettings(db);
  if (!settings.approach_enabled || ride.status !== "accepted" || ride.is_test) return;
  const previous = required(
    await db.from("ride_approach_samples").select("*").eq("ride_id", ride.id).maybeSingle(),
  );
  const now = Date.now();
  const baseline = previous?.baseline_route || ride.live_route?.geometry || null;
  const routeDeviationMeters = roadDeviationMeters(fix, baseline);
  const samples = [
    ...(previous?.samples || []).filter((p) => p.at >= now - 600000),
    { lat: fix.lat, lng: fix.lng, at: now, routeDeviationMeters },
  ].slice(-200);
  if (previous) {
    const saved = required(
      await db
        .from("ride_approach_samples")
        .update({ samples, baseline_route: baseline, updated_at: new Date(now).toISOString() })
        .eq("ride_id", ride.id)
        .eq("samples", JSON.stringify(previous.samples))
        .select("ride_id"),
    );
    if (!saved.length) return;
  } else
    required(
      await db
        .from("ride_approach_samples")
        .upsert(
          { ride_id: ride.id, driver_id: ride.driver_id, samples, baseline_route: baseline },
          { onConflict: "ride_id", ignoreDuplicates: true },
        ),
    );
  const anomaly = approachAnomaly(ride, samples, now, settings.deviation_thresholds);
  if (!anomaly) return;
  // Persist once. Notifications are independently deduplicated in the durable outbox.
  required(
    await db.from("ride_approach_anomalies").upsert(
      {
        ride_id: ride.id,
        driver_id: ride.driver_id,
        rider_id: ride.rider_id,
        reason: anomaly.reason,
        evidence: anomaly,
      },
      { onConflict: "ride_id", ignoreDuplicates: true },
    ),
  );
  for (const [kind, user_id] of [
    ["driver_anomaly", ride.driver_id],
    ["rider_anomaly", ride.rider_id],
  ])
    required(
      await db
        .from("cancellation_notifications")
        .upsert(
          { event_key: `${kind}:${ride.id}`, user_id, kind, ride_id: ride.id },
          { onConflict: "event_key", ignoreDuplicates: true },
        ),
    );
  if (send) await drainCancellationNotifications(db, send);
}
export async function drainCancellationNotifications(db, send) {
  const now = new Date().toISOString();
  const rows = required(
    await db
      .from("cancellation_notifications")
      .select("*")
      .or(`status.eq.pending,and(status.eq.sending,lease_until.lt.${now})`)
      .order("created_at")
      .limit(20),
  );
  let sent = 0;
  for (const row of rows) {
    const message = CANCELLATION_MESSAGES[row.kind];
    if (!message) continue;
    const token = crypto.randomUUID();
    const claimed = required(
      await db
        .from("cancellation_notifications")
        .update({
          status: "sending",
          lease_token: token,
          lease_until: new Date(Date.now() + 120000).toISOString(),
          attempts: row.attempts + 1,
        })
        .eq("id", row.id)
        .eq("status", row.status)
        .eq("attempts", row.attempts)
        .select("id"),
    );
    if (!claimed.length) continue;
    const delivered = await send(db, [row.user_id], {
      notification: message,
      data: {
        type: row.kind,
        rideId: row.ride_id || "",
        eventId: row.id,
        path:
          row.kind === "rider_anomaly" || row.kind === "compensation" ? "/dashboard" : "/driver",
      },
    });
    if (delivered === false) {
      const devices = required(
        await db.from("push_tokens").select("token").eq("user_id", row.user_id).limit(1),
      );
      if (devices.length) throw new Error("Notification à réessayer");
    }
    required(
      await db
        .from("cancellation_notifications")
        .update({ status: "sent", sent_at: new Date().toISOString(), lease_until: null })
        .eq("id", row.id)
        .eq("lease_token", token),
    );
    sent++;
  }
  return { sent };
}
export async function fraudAdmin(db, uid, method, body, query) {
  if (method === "PUT") {
    const keys = [
      "finance_enabled",
      "approach_enabled",
      "compensation_enabled",
      "commission_monitor_enabled",
      "cash_monitor_enabled",
      "debt_enabled",
    ];
    if (!keys.includes(body.key) || typeof body.value !== "boolean")
      throw new Error("Réglage invalide");
    const settings = await cancellationSettings(db);
    if (body.key === "finance_enabled" && body.value && !settings.live_authorized)
      throw new Error(
        "Activation financière en attente de votre autorisation explicite et de validation juridique.",
      );
    required(
      await db
        .from("cancellation_settings")
        .update({ [body.key]: body.value, updated_at: new Date().toISOString() })
        .eq("id", 1),
    );
    settingsCache = null;
  } else if (method === "POST") {
    if (body.action === "reactivate") {
      const { driverCompliance } = await import("./vtc-documents");
      const docs = required(
        await db
          .from("driver_documents")
          .select("doc_type,status,valid_until")
          .eq("user_id", body.driverId),
      );
      if (!driverCompliance(docs).canBeApproved)
        throw new Error("Documents professionnels non conformes");
    }
    required(
      await db.rpc("fraud_admin_decision", {
        _admin: uid,
        _driver: body.driverId,
        _action: body.action,
        _reason: body.reason,
      }),
    );
    if (["temporary_suspension", "permanent_suspension", "reactivate"].includes(body.action)) {
      const { recordDriverAccess } = await import("./driver-warnings.server");
      await recordDriverAccess(db, body.driverId, body.action !== "reactivate");
    }
  } else if (method !== "GET") throw new Error("Méthode non autorisée");
  const page = Math.max(1, parseInt(query.get("page"), 10) || 1);
  const limit = 50;
  const offset = (page - 1) * limit;
  let lookup = db
    .from("driver_fraud_cases")
    .select("*", { count: "exact" })
    .order("updated_at", { ascending: false })
    .order("driver_id", { ascending: true })
    .range(offset, offset + limit - 1);
  if (query.get("status")) lookup = lookup.eq("status", query.get("status"));
  const result = await lookup;
  const rows = required(result);
  const total = result.count ?? 0;
  const ids = rows.map((r) => r.driver_id);
  const profiles = ids.length
    ? required(await db.from("profiles").select("id,name,created_at").in("id", ids))
    : [];
  const cases = [];
  for (const row of rows) {
    const summary = required(await db.rpc("fraud_driver_summary", { _driver: row.driver_id }));
    const isTargetDriver = query.get("facts_driver") === row.driver_id;
    const factsPage = isTargetDriver ? Math.max(1, parseInt(query.get("facts_page"), 10) || 1) : 1;
    const factsLimit = 100;
    const factsOffset = (factsPage - 1) * factsLimit;
    const factsQuery = db
      .from("driver_ride_facts")
      .select("*", { count: "exact" })
      .eq("driver_id", row.driver_id)
      .order("accepted_at", { ascending: false });
    const factsResult = isTargetDriver
      ? await factsQuery.range(factsOffset, factsOffset + factsLimit - 1)
      : await factsQuery.limit(100);
    const facts = required(factsResult);
    cases.push({
      ...row,
      profile: profiles.find((p) => p.id === row.driver_id),
      facts,
      factsPagination: isTargetDriver ? { page: factsPage, total: factsResult.count ?? 0, hasMore: factsOffset + factsLimit < (factsResult.count ?? 0) } : null,
      summary,
      totalRides: summary.total,
      cashRate: summary.cashArrived ? (summary.cashCancelled / summary.cashArrived) * 100 : 0,
      decisions: required(
        await db
          .from("driver_fraud_decisions")
          .select("*")
          .eq("driver_id", row.driver_id)
          .order("created_at", { ascending: false })
          .limit(100),
      ),
    });
  }
  return { settings: await cancellationSettings(db), cases, page, hasMore: offset + limit < total, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function captureCompensatedCompletion(ride, { allowAdvance = false } = {}) {
  if (!ride.payment?.intent_id) return {};
  const env = (await paymentEnvironment());
  if (!["sandbox", "live"].includes(env)) throw new Error("Environnement bancaire indisponible");
  const stripe = createStripeClient(env);
  const pi = await stripe.paymentIntents.retrieve(ride.payment.intent_id);
  const amount = Math.round(ride.fare.total * 100);
  if (
    pi.currency !== "eur" ||
    pi.metadata?.user_id !== ride.rider_id ||
    pi.livemode !== (env === "live")
  )
    throw new Error("Autorisation non conforme");
  const capture = Math.min(amount, pi.amount);
  if (pi.status === "requires_capture") {
    if (capture > pi.amount_capturable) throw new Error("Montant supérieur à l’autorisation");
    const result = await stripe.paymentIntents.capture(
      pi.id,
      { amount_to_capture: capture },
      { idempotencyKey: `ride-capture-${pi.id}` },
    );
    if (result.status !== "succeeded" || result.amount_received !== capture)
      throw new Error("Capture non confirmée");
  } else if (pi.status !== "succeeded" || pi.amount_received !== capture)
    throw new Error("Paiement à réconcilier");
  if (amount > capture) {
    let extra, failure;
    try {
      extra = await stripe.paymentIntents.create(
      {
        amount: amount - capture,
        currency: "eur",
        customer: pi.customer,
        payment_method: pi.payment_method,
        off_session: true,
        confirm: true,
        metadata: { user_id: ride.rider_id, ride_id: ride.id },
      },
      { idempotencyKey: `ride-extra-${pi.id}` },
    );
    } catch (error) {
      failure = error;
    }
    const outcome = supplementOutcome(extra, failure);
    if (outcome !== "paid") {
      // An uncertain result is retried with the same key; only a definitive refusal is advanced.
      if (!allowAdvance || outcome !== "declined") throw new Error("Complément bancaire non confirmé");
      if (extra?.id && extra.status !== "canceled")
        await stripe.paymentIntents.cancel(extra.id, {}, { idempotencyKey: `ride-extra-cancel-${extra.id}` }).catch(() => {});
      return { status: "partial", capturedCents: capture, finalCents: amount, intentId: pi.id, extraIntentId: extra?.id || null, extraStatus: extra?.status || failure?.code || "card_error", environment: env };
    }
  }
  return { status: "succeeded", amountCents: amount, intentId: pi.id };
}

async function rideBank(ride) {
  const env = await paymentEnvironment();
  if (!["sandbox", "live"].includes(env)) throw new Error("Environnement bancaire indisponible");
  const stripe = createStripeClient(env);
  const pi = await stripe.paymentIntents.retrieve(ride.payment.intent_id);
  if (pi.currency !== "eur" || pi.metadata?.user_id !== ride.rider_id || pi.livemode !== (env === "live")) throw new Error("Autorisation non conforme");
  return { stripe, pi };
}

/** L'empreinte couvre toute la course : le débit peut attendre le pourboire. Sinon (attente en plus), il se fait tout de suite. */
export async function holdCoversRide(ride) {
  const amount = Math.round(Number(ride.fare?.total) * 100);
  const { pi } = await rideBank(ride);
  return pi.status === "requires_capture" && amount > 0 && amount <= pi.amount_capturable ? { status: "succeeded", amountCents: amount, intentId: pi.id, deferred: true } : null;
}

/**
 * Débit de fin de course, en un seul paiement. Avec un pourboire : un nouveau paiement du total, puis l'empreinte est libérée.
 * Si la banque refuse ce total, l'empreinte paie la course seule. Les clés sont fixes : une reprise ne débite jamais deux fois.
 */
export async function chargeCompletedRide(ride, tip = 0) {
  const { stripe, pi } = await rideBank(ride);
  const amount = Math.round(Number(ride.fare.total) * 100);
  let refused = false;
  // Empreinte libérée alors que rien n'est inscrit : le paiement du total est déjà passé, ou l'empreinte a expiré.
  if (pi.status === "canceled" || (tip > 0 && pi.status === "requires_capture")) {
    let paid, failure;
    try {
      paid = await stripe.paymentIntents.create(
        {
          amount: amount + tip * 100, currency: "eur", customer: pi.customer, payment_method: pi.payment_method,
          off_session: true, confirm: true, description: `StrasDrive — Course ${ride.id}`,
          metadata: { user_id: ride.rider_id, ride_id: ride.id, type: "ride_total", tip_cents: String(tip * 100) },
        },
        { idempotencyKey: `ride-total-${pi.id}` },
      );
    } catch (error) {
      failure = error;
    }
    const outcome = supplementOutcome(paid, failure);
    if (outcome === "paid") {
      if (pi.status === "requires_capture")
        await stripe.paymentIntents.cancel(pi.id, {}, { idempotencyKey: `ride-cancel-${pi.id}` }).catch((error) => console.error("Empreinte à libérer", pi.id, error?.message || error));
      return { tip, intentId: paid.id, holdId: pi.id };
    }
    if (outcome !== "declined" || pi.status === "canceled") throw new Error("Paiement de la course non confirmé");
    if (paid?.id && paid.status !== "canceled")
      await stripe.paymentIntents.cancel(paid.id, {}, { idempotencyKey: `ride-total-cancel-${paid.id}` }).catch(() => {});
    refused = true;
  }
  await captureCompensatedCompletion(ride);
  return { tip: 0, intentId: pi.id, refused };
}

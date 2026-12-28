import { publishLive } from "./live-push.server";
import { pushUsers } from "./vtc-push.server";
import { MAX_STOPS, addToFare, currentStop, detourCents, leaveStop, nextStop, oneStop, rideStops, visibleStopRequest } from "./ride-stops";
import { bookingPaymentProblem, formatEuro, paymentMethodOf } from "./vtc-pricing";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const ACTIVE = ["accepted", "arrived", "in_progress"];
const short = (address) => String(address || "").split(",")[0].trim();

/** Écrit seulement si rien n'a changé entre-temps : la même demande n'est jamais comptée deux fois. */
async function save(admin, ride, fare, more = {}) {
  return required(await admin.from("rides").update({ fare, ...more }).eq("id", ride.id).eq("status", ride.status)
    .eq("driver_id", ride.driver_id).eq("fare", JSON.stringify(ride.fare)).select("*"))[0] || null;
}

async function tell(admin, ride, to, title, body, path) {
  await Promise.all([
    publishLive([ride.rider_id, ride.driver_id], "ride", { rideId: ride.id, status: ride.status }),
    to && pushUsers(admin, [to], {
      notification: { title, body },
      data: { type: "ride_stop", rideId: String(ride.id), path },
      android: { priority: "high", notification: { channel_id: "ride_offers", tag: `ride_stop_${ride.id}` } },
    }),
  ]).catch((error) => console.error("Arrêt, annonce", error?.message || error));
}

function assertCanAdd(ride) {
  if (!ACTIVE.includes(ride.status) || !ride.driver_id) throw new Error("Un arrêt s’ajoute une fois le chauffeur trouvé.");
  if (rideStops(ride).length >= MAX_STOPS) throw new Error("Deux arrêts au maximum");
  if (ride.compensation_id) throw new Error("Cette course a un prix réduit : impossible d’y ajouter un arrêt.");
  if (visibleStopRequest(ride, ride.rider_id)) throw new Error("Une demande est déjà en cours.");
}

/** Détour et nouveau prix : la route qui reste avec l'arrêt, comparée à la même route sans lui. */
async function priceStop(admin, ride, stop, { routeBetween, ruleOf }) {
  const planned = rideStops(ride);
  let from = ride.pickup;
  if (ride.status === "in_progress") {
    const fix = required(await admin.from("drivers").select("location").eq("user_id", ride.driver_id).maybeSingle())?.location;
    if (Number.isFinite(fix?.lat) && Number.isFinite(fix?.lng) && Date.now() - Date.parse(fix.observedAt || "") < 180000) from = { lat: fix.lat, lng: fix.lng };
    else from = [...planned].reverse().find((s) => s.arrivedAt) || ride.pickup;
  }
  const left = planned.filter((s) => !s.arrivedAt);
  const [before, after] = await Promise.all([
    routeBetween(from, ride.dropoff, { via: left }),
    routeBetween(from, ride.dropoff, { via: [...left, stop] }),
  ]);
  if (before.approximate || after.approximate) throw new Error("Itinéraire indisponible, réessayez dans un instant.");
  const meters = Math.max(0, after.distanceMeters - before.distanceMeters), seconds = Math.max(0, after.durationSeconds - before.durationSeconds);
  const extraCents = detourCents(await ruleOf(ride.vehicle_type), ride.route, meters, seconds);
  const fare = addToFare(ride.fare, extraCents);
  return {
    extra: extraCents / 100, total: fare.total, gain: Math.max(0, Math.round((fare.driverEarnings - ride.fare.driverEarnings) * 100) / 100),
    minutes: Math.max(1, Math.round(seconds / 60)), meters, seconds,
  };
}

/** Carte : la nouvelle empreinte couvre le nouveau prix avant que l'ancienne soit libérée. */
async function coverNewPrice(admin, ride, total) {
  const payment = ride.payment || {};
  if (ride.is_test || paymentMethodOf(payment.method) === "cash") return null;
  if (!payment.intent_id) {
    const { balance } = required(await admin.from("profiles").select("balance").eq("id", ride.rider_id).single());
    // Course carte payée d'avance : son montant est déjà sur le portefeuille.
    if (bookingPaymentProblem("wallet", balance, total)) throw new Error("Solde du client insuffisant pour cet arrêt.");
    return null;
  }
  const { replaceRideHold } = await import("./vtc-card-hold.server.js");
  return replaceRideHold(admin, { userId: ride.rider_id, paymentIntentId: payment.intent_id, fareEuros: total });
}

export async function stopAction(admin, { ride, uid, body, tools }) {
  const rider = uid === ride.rider_id, driver = uid === ride.driver_id;
  const action = String(body?.action || "");
  if (["quote", "request", "cancel"].includes(action) ? !rider : !driver) throw new Error("Action non autorisée");

  if (action === "quote" || action === "request") {
    assertCanAdd(ride);
    const stop = oneStop(body.stop);
    const price = await priceStop(admin, ride, stop, tools);
    if (action === "quote") return { quote: { extra: price.extra, total: price.total, minutes: price.minutes } };
    // Le client a dit oui à un prix : s'il a bougé, on lui montre le nouveau avant de demander au chauffeur.
    if (Math.abs(Number(body.total) - price.total) > 0.5) return { quote: { extra: price.extra, total: price.total, minutes: price.minutes }, changed: true };
    const request = { id: crypto.randomUUID(), at: new Date().toISOString(), stop, ...price };
    const saved = await save(admin, ride, { ...ride.fare, stopRequest: request, stopAnswer: null });
    if (!saved) throw new Error("La course vient de changer. Réessayez.");
    await tell(admin, ride, ride.driver_id, "Le client demande un arrêt", `${short(stop.address)} · +${formatEuro(price.gain)} pour vous`, "/driver/dashboard");
    return { ride: saved };
  }

  if (action === "cancel") {
    if (!ride.fare?.stopRequest) return { ride };
    const saved = await save(admin, ride, { ...ride.fare, stopRequest: null });
    if (saved) await tell(admin, ride);
    return { ride: saved || ride };
  }

  if (action === "accept" || action === "decline") {
    const request = ride.fare?.stopRequest;
    if (!request || request.id !== body.id || !visibleStopRequest(ride, uid)) throw new Error("Cette demande d’arrêt n’est plus disponible.");
    const answer = (state) => ({ id: request.id, state, address: request.stop.address });
    if (action === "decline") {
      const saved = await save(admin, ride, { ...ride.fare, stopRequest: null, stopAnswer: answer("declined") });
      if (saved) await tell(admin, ride, ride.rider_id, "Arrêt non ajouté", "Votre chauffeur ne peut pas faire cet arrêt. Le prix ne change pas.", "/dashboard");
      return { ride: saved || ride };
    }
    if (rideStops(ride).length >= MAX_STOPS) throw new Error("Deux arrêts au maximum");
    const extraCents = Math.round(request.extra * 100);
    const fare = { ...addToFare(ride.fare, extraCents), stopExtra: (Math.round((ride.fare.stopExtra || 0) * 100) + extraCents) / 100, stopRequest: null, stopAnswer: answer("accepted"), stopTimes: [...(ride.fare.stopTimes || [])] };
    let hold = null;
    try { hold = await coverNewPrice(admin, ride, fare.total); }
    catch (error) {
      console.error("Arrêt, paiement refusé", ride.id, error?.message || error);
      await save(admin, ride, { ...ride.fare, stopRequest: null, stopAnswer: answer("payment") });
      await tell(admin, ride, ride.rider_id, "Arrêt non ajouté", "Le paiement du nouveau prix a été refusé. Le prix ne change pas.", "/dashboard");
      throw new Error("Le paiement du client a été refusé : l’arrêt n’est pas ajouté.");
    }
    const stops = [...(ride.route.stops || []), request.stop];
    const line = await tools.routeBetween(ride.pickup, ride.dropoff, { via: stops }).catch(() => null);
    const route = {
      ...ride.route, stops,
      distanceMeters: ride.route.distanceMeters + request.meters,
      durationSeconds: ride.route.durationSeconds + request.seconds,
      ...(line?.geometry ? { geometry: line.geometry } : {}),
    };
    let saved = null, failure = null;
    try { saved = await save(admin, ride, fare, { route, live_route: null, ...(hold ? { payment: { ...ride.payment, intent_id: hold.intentId } } : {}) }); }
    catch (error) { failure = error; }
    if (hold) {
      const { cancelRideHold } = await import("./vtc-card-hold.server.js");
      // Une seule empreinte reste : la nouvelle si l'arrêt est inscrit, l'ancienne sinon.
      const known = saved || !failure ? saved : required(await admin.from("rides").select("payment").eq("id", ride.id).maybeSingle());
      const keepNew = known?.payment?.intent_id === hold.intentId;
      await cancelRideHold(admin, { paymentIntentId: keepNew ? ride.payment.intent_id : hold.intentId }).catch((error) => console.error("Empreinte à libérer", error?.message || error));
    }
    if (failure) throw failure;
    if (!saved) throw new Error("La course vient de changer. Réessayez.");
    await tell(admin, saved, ride.rider_id, "Arrêt ajouté", `${short(request.stop.address)} · nouveau prix ${formatEuro(fare.total)}`, "/dashboard");
    return { ride: saved };
  }

  if (action === "arrive" || action === "leave") {
    if (ride.status !== "in_progress") throw new Error("La course n’a pas commencé.");
    const at = action === "arrive" ? nextStop(ride) : currentStop(ride);
    // Appuyé deux fois : c'est déjà fait.
    if (!at || at.index !== Number(body.index)) return { ride };
    if (action === "arrive" && currentStop(ride)) throw new Error("Repartez d’abord de l’arrêt en cours.");
    const now = new Date().toISOString();
    let fare;
    if (action === "arrive") {
      const stopTimes = Array.from({ length: at.index + 1 }, (_, i) => ride.fare.stopTimes?.[i] || {});
      stopTimes[at.index] = { arrivedAt: now };
      fare = { ...ride.fare, stopTimes };
    } else fare = leaveStop(ride.fare, at.index, now);
    const saved = await save(admin, ride, fare, { live_route: null });
    if (!saved) throw new Error("La course vient de changer. Réessayez.");
    await tell(admin, saved);
    return { ride: saved };
  }
  throw new Error("Action inconnue");
}

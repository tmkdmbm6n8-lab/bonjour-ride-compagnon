// Arrêts en route : adresses dans `route.stops`, heures de passage dans `fare.stopTimes`, demande en cours dans `fare.stopRequest`.
import { calculateFare } from "./vtc-pricing";
import { MAX_PAID_WAIT_SECONDS } from "./ride-waiting";

export const MAX_STOPS = 2;
/** Attente offerte à chaque arrêt ; ensuite, même prix à la minute qu'au départ. */
export const STOP_FREE_SECONDS = 180;
/** Le chauffeur conduit : il a deux minutes pour répondre. */
export const STOP_REQUEST_MS = 120000;
const ACTIVE = ["accepted", "arrived", "in_progress"];

const cents = (value) => Math.round(Number(value) * 100) || 0;

function cleanStop(value) {
  const lat = Number(value?.lat), lng = Number(value?.lng);
  const address = String(value?.address || "").trim().slice(0, 300);
  if (value?.lat == null || value?.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    throw new Error("Adresse de l’arrêt invalide");
  return { address: address || "Arrêt", lat, lng };
}

/** Arrêts reçus d'un téléphone : adresses vérifiées, deux au maximum. */
export function cleanStops(list) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new Error("Adresse de l’arrêt invalide");
  if (list.length > MAX_STOPS) throw new Error("Deux arrêts au maximum");
  return list.map(cleanStop);
}
export const oneStop = (value) => cleanStop(value);

/** Arrêts d'une course avec leur état : à venir, sur place (`arrivedAt`), passé (`leftAt`). */
export function rideStops(ride) {
  const times = ride?.fare?.stopTimes || [];
  return (Array.isArray(ride?.route?.stops) ? ride.route.stops : []).map((stop, index) => ({ ...stop, index, ...times[index] }));
}
/** Arrêt où la voiture attend en ce moment. */
export const currentStop = (ride) => rideStops(ride).find((stop) => stop.arrivedAt && !stop.leftAt) || null;
/** Prochain arrêt où aller, ou null s'il ne reste que la destination. */
export const nextStop = (ride) => rideStops(ride).find((stop) => !stop.arrivedAt) || null;

/** Demande encore valable, vue par chacun : le nouveau prix pour le client, son gain en plus pour le chauffeur. */
export function visibleStopRequest(ride, actor, now = Date.now()) {
  const request = ride?.fare?.stopRequest;
  if (!request || !ACTIVE.includes(ride.status) || now - Date.parse(request.at) >= STOP_REQUEST_MS) return undefined;
  const base = { id: request.id, address: request.stop.address, lat: request.stop.lat, lng: request.stop.lng, expiresAt: new Date(Date.parse(request.at) + STOP_REQUEST_MS).toISOString() };
  if (actor === ride.rider_id) return { ...base, total: request.total, extra: request.extra };
  if (actor === ride.driver_id) return { ...base, gain: request.gain, minutes: request.minutes };
  return undefined;
}

/** Montant ajouté à une course : le prix, la commission et le gain du chauffeur suivent. */
export function addToFare(fare, extraCents) {
  if (!(extraCents > 0)) return fare;
  const base = cents(fare.driverEarnings) + cents(fare.platformFee) + extraCents;
  const fee = Math.round((base * (Number(fare.platformCommission) || 0)) / 100);
  const gold = fare.goldOriginalCommission;
  const goldFee = gold ? Math.round((base * (Number(gold.platformCommission) || 0)) / 100) : 0;
  return {
    ...fare,
    total: (cents(fare.total) + extraCents) / 100,
    platformFee: fee / 100,
    driverEarnings: (base - fee) / 100,
    ...(gold ? { goldOriginalCommission: { ...gold, platformFee: goldFee / 100, driverEarnings: (base - goldFee) / 100 } } : {}),
  };
}

/** Prix d'un détour : le tarif du trajet allongé, moins celui du trajet prévu. Jamais négatif. */
export function detourCents(rule, route, extraMeters, extraSeconds) {
  const meters = Number(route.distanceMeters) || 0, seconds = Number(route.durationSeconds) || 0;
  const more = calculateFare(rule, meters + Math.max(0, extraMeters), seconds + Math.max(0, extraSeconds));
  return Math.max(0, cents(more.total) - cents(calculateFare(rule, meters, seconds).total));
}

/** Attente à un arrêt, au-delà des minutes offertes, au prix à la minute de la course (centimes par minute). */
export function stopWaiting(arrivedAt, leftAt, rate) {
  const seconds = Math.max(0, Math.floor((Date.parse(leftAt) - Date.parse(arrivedAt)) / 1000)) || 0;
  const billable = Math.min(MAX_PAID_WAIT_SECONDS, Math.max(0, seconds - STOP_FREE_SECONDS));
  return { seconds, cents: Math.floor((billable * (Number(rate) || 0)) / 60) };
}

/** La voiture repart d'un arrêt : heure notée et attente éventuelle ajoutée. */
export function leaveStop(fare, index, now) {
  const times = [...(fare.stopTimes || [])];
  const waiting = stopWaiting(times[index]?.arrivedAt, now, fare.pickupWaitingRate);
  times[index] = { ...times[index], leftAt: now, ...(waiting.cents ? { waiting: waiting.cents / 100 } : {}) };
  const paid = waiting.cents ? { stopWaiting: (cents(fare.stopWaiting) + waiting.cents) / 100 } : {};
  return { ...addToFare(fare, waiting.cents), ...paid, stopTimes: times };
}

import { haversineDistance } from "./utils/geo";

/** Course en cours, voiture presque immobile depuis 5 minutes : on demande au client et au chauffeur si tout va bien. */
export const STOP_MS = 5 * 60 * 1000;
/** Le GPS bouge un peu tout seul : en dessous de cette distance, la voiture est considérée à l'arrêt. */
export const STOP_RADIUS_METERS = 60;
/** Arrêt normal près de l'arrivée prévue (dépose, stationnement). */
export const STOP_ARRIVAL_METERS = 300;
const RETRY_MS = 60000;
/** Un seul point loin de là est un saut du GPS : la voiture est repartie après trois positions de suite, sur 10 secondes au moins. */
const LEAVE_FIXES = 3, LEAVE_MS = 10000;
/** Un départ commencé puis plus rien : c'était un saut du GPS. */
const LEAVE_FORGET_MS = 60000;

const meters = (a, b) => haversineDistance(a.lat, a.lng, b.lat, b.lng) * 1000;
const point = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** Point d'arrêt gardé avec la position du chauffeur : le même tant qu'il n'a pas vraiment bougé, un nouveau sinon. */
export function nextStill(previous, fix, rideId, now = Date.now()) {
  if (previous?.ride === rideId && point(previous) && Number.isFinite(previous.since)) {
    const { away, ...same } = previous;
    if (meters(previous, fix) <= STOP_RADIUS_METERS) return same;
    const leaving = away && now - away.last < LEAVE_FORGET_MS ? { ...away, count: away.count + 1, last: now } : { count: 1, first: now, last: now };
    if (leaving.count < LEAVE_FIXES || now - leaving.first < LEAVE_MS) return { ...same, away: leaving };
  }
  return { ride: rideId, lat: fix.lat, lng: fix.lng, since: now };
}

/** Faut-il relire la course maintenant ? (une seule question par arrêt, un essai par minute) */
export function stopDue(still, now = Date.now()) {
  if (still.away && now - still.away.last < LEAVE_FORGET_MS) return false; // elle est peut-être en train de repartir
  return !still.asked && now - still.since >= STOP_MS && now - (still.tried || 0) >= RETRY_MS;
}

/** La question de cet arrêt a déjà été posée. */
export function askedFor(check, still) {
  return Boolean(check && Number.isFinite(still?.since) && check.since === new Date(still.since).toISOString());
}

/** Décision finale avec la course sous les yeux. */
export function shouldAsk(ride, still, now = Date.now()) {
  if (ride?.status !== "in_progress" || ride.is_test) return false;
  // Arrêt demandé par le client : la voiture attend, c'est normal.
  if (ride.fare?.stopTimes?.some((stop) => stop?.arrivedAt && !stop.leftAt)) return false;
  const since = Math.max(still.since, Date.parse(ride.fare?.startedAt || "") || 0);
  if (point(ride.dropoff) && meters(still, ride.dropoff) <= STOP_ARRIVAL_METERS) return false;
  return now - since >= STOP_MS;
}

/** Ce que voit un participant : la question en cours et s'il y a déjà répondu. */
export function visibleStopCheck(ride, actor) {
  const check = ride.fare?.stopCheck;
  if (!check || check.ended || ride.status !== "in_progress") return undefined;
  const role = actor === ride.rider_id ? "rider" : actor === ride.driver_id ? "driver" : null;
  return role ? { id: check.id, answered: Boolean(check[role]) } : undefined;
}

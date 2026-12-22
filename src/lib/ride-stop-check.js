import { haversineDistance } from "./utils/geo";

/** Course en cours, voiture presque immobile depuis 5 minutes : on demande au client et au chauffeur si tout va bien. */
export const STOP_MS = 5 * 60 * 1000;
/** Le GPS bouge un peu tout seul : en dessous de cette distance, la voiture est considérée à l'arrêt. */
export const STOP_RADIUS_METERS = 60;
/** Arrêt normal près de l'arrivée prévue (dépose, stationnement). */
export const STOP_ARRIVAL_METERS = 300;
/** Une pause demandée dans l'app (2 minutes) repousse la question d'autant. */
export const PAUSE_MS = 2 * 60 * 1000;
const RETRY_MS = 60000;

const meters = (a, b) => haversineDistance(a.lat, a.lng, b.lat, b.lng) * 1000;
const point = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** Point d'arrêt gardé avec la position du chauffeur : le même tant qu'il n'a pas bougé, un nouveau sinon. */
export function nextStill(previous, fix, rideId, now = Date.now()) {
  if (previous?.ride === rideId && point(previous) && Number.isFinite(previous.since) && meters(previous, fix) <= STOP_RADIUS_METERS) return previous;
  return { ride: rideId, lat: fix.lat, lng: fix.lng, since: now };
}

/** Faut-il relire la course maintenant ? (une seule question par arrêt, un essai par minute) */
export function stopDue(still, now = Date.now()) {
  return !still.asked && now - still.since >= STOP_MS && now - (still.tried || 0) >= RETRY_MS;
}

/** Décision finale avec la course sous les yeux. */
export function shouldAsk(ride, still, now = Date.now()) {
  if (ride?.status !== "in_progress" || ride.is_test) return false;
  const since = Math.max(still.since, Date.parse(ride.fare?.startedAt || "") || 0);
  if (point(ride.dropoff) && meters(still, ride.dropoff) <= STOP_ARRIVAL_METERS) return false;
  const paused = (ride.messages || []).some(
    (m) => m?.from === "driver" && /mis la course en pause/.test(m.text || "") && Date.parse(m.at || m.createdAt || "") >= since - 60000,
  );
  return now - since >= STOP_MS + (paused ? PAUSE_MS : 0);
}

/** Ce que voit un participant : la question en cours et s'il y a déjà répondu. */
export function visibleStopCheck(ride, actor) {
  const check = ride.fare?.stopCheck;
  if (!check || check.ended || ride.status !== "in_progress") return undefined;
  const role = actor === ride.rider_id ? "rider" : actor === ride.driver_id ? "driver" : null;
  return role ? { id: check.id, answered: Boolean(check[role]) } : undefined;
}

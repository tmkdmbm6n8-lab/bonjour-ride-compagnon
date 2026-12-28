import { individualDeadline } from "./dispatch-windows";
// Contrat APNs du widget GenericAttributes de capacitor-live-activity.
// Destinataires déjà autorisés par le dispatch ; aucun nouvel accès aux courses.
export const LIVE_ACTIVITY_ATTRIBUTES_TYPE = "GenericAttributes";

/** Match a classic APNs token to its Live Activity device without storing another secret. */
export async function pushDeviceId(token) {
  const value = String(token || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64,200}$/.test(value)) return null;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function validLiveActivityToken(token) {
  const value = String(token || "").trim();
  return /^(?:[0-9a-f]{2}){16,256}$/i.test(value) ? value : null;
}

export function validLiveActivityDeviceId(value) {
  const id = String(value || "").trim();
  return /^[a-z0-9_-]{16,80}$/i.test(id) ? id : null;
}

export function validLiveActivityReference(value) {
  const id = String(value || "").trim();
  return /^[a-z0-9_-]{1,128}$/i.test(id) ? id : null;
}

const short = (address) => String(address || "").split(",")[0].trim().slice(0, 60);
const minutes = (seconds) => Math.max(1, Math.round(Number(seconds) / 60));
const km = (value) => `${Number(value).toFixed(1).replace(".", ",")} km`;

/**
 * Carte de la course pour l’iPhone. `ride` : la course telle que ce chauffeur la voit (son gain, son approche, son délai).
 * Toutes les valeurs sont des chaînes : c’est le dictionnaire Swift [String: String].
 */
export function buildLiveActivityStart(ride, alert, now = Date.now()) {
  const timestamp = Math.floor(now / 1000);
  const expiresAt = Math.floor(Date.parse(ride?.offer_expires_at || "") / 1000);
  if (!ride?.id || !Number.isFinite(expiresAt) || expiresAt <= timestamp) return null;
  const earnings = Number(ride?.fare?.driverEarnings);
  const values = { type: "driver_offer", startedAt: String(timestamp), expiresAt: String(expiresAt), price: "Nouvelle course" };
  if (Number.isFinite(earnings)) values.price = `${earnings.toFixed(2).replace(".", ",")} €`;
  if (ride.chained) values.approach = `Client dans ${minutes(ride.chained.estimatedPickupWaitSeconds)} min, après votre course`;
  else if (ride.approach_min != null && ride.approach_km != null) values.approach = `Client à ${ride.approach_min} min · ${km(ride.approach_km)}`;
  if (short(ride.pickup?.address)) values.pickup = short(ride.pickup.address);
  if (short(ride.dropoff?.address)) values.dropoff = short(ride.dropoff.address);
  if (Number(ride.route?.durationSeconds) > 0) values.trip = `${minutes(ride.route.durationSeconds)} min`;
  return {
    expiresAt,
    collapseId: `ride-${ride.id}`,
    payload: {
      aps: {
        timestamp,
        event: "start",
        "input-push-token": 1,
        "attributes-type": LIVE_ACTIVITY_ATTRIBUTES_TYPE,
        attributes: { id: String(ride.id), staticValues: { type: "driver_offer" } },
        "content-state": { values },
        "stale-date": expiresAt,
        alert: { title: alert?.title || `Nouvelle course — ${values.price}`, body: values.approach || "Touchez pour voir la course", sound: "default" },
      },
    },
  };
}

export function buildLiveActivityEnd(now = Date.now()) {
  const timestamp = Math.floor(now / 1000);
  return {
    expiresAt: timestamp + 300,
    payload: {
      aps: {
        timestamp,
        event: "end",
        "content-state": { values: { title: "Course", status: "Offre terminée", message: "Offre terminée" } },
        "dismissal-date": timestamp,
      },
    },
  };
}

/** Île du client : ouverture à distance (iOS 17.2 et plus), ou mise à jour d'une île déjà affichée. */
export function buildRiderIsland(rideId, values, { start = false, alert = null, now = Date.now() } = {}) {
  const timestamp = Math.floor(now / 1000);
  return {
    expiresAt: timestamp + (start || alert ? 600 : 120),
    payload: {
      aps: {
        timestamp,
        event: start ? "start" : "update",
        ...(start ? { "input-push-token": 1, "attributes-type": LIVE_ACTIVITY_ATTRIBUTES_TYPE, attributes: { id: String(rideId), staticValues: { type: "rider_ride" } } } : {}),
        "content-state": { values },
        ...(alert ? { alert } : {}),
      },
    },
  };
}

export function shouldCloseLiveActivityOffer(ride, userId, now = Date.now()) {
  // Île du client : elle reste jusqu'à la fin de sa course.
  if (ride?.rider_id && ride.rider_id === userId && ride.status !== "searching") return !["accepted", "arrived", "in_progress"].includes(ride.status);
  if (!ride || ride.status !== "searching") return true;
  if (Array.isArray(ride.declined) && ride.declined.includes(userId)) return true;
  // Chaque chauffeur a son propre délai.
  const deadline = Date.parse(individualDeadline(ride, userId) || ride.offer_expires_at || "");
  return !Number.isFinite(deadline) || deadline <= now;
}

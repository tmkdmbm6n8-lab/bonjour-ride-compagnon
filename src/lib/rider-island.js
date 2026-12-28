// Dynamic Island du client pendant sa course : mêmes textes que le téléphone les reçoive en direct ou par notification.
import { currentStop, nextStop } from "./ride-stops";
import { FREE_WAIT_SECONDS } from "./ride-waiting";
import { liveRouteFresh, liveTarget, approximateRoute } from "./vtc-routing";
import { haversineDistance } from "./utils/geo";

export const RIDER_ISLAND_STATUSES = ["accepted", "arrived", "in_progress"];

const short = (address) => String(address || "").split(",")[0].trim().slice(0, 40);
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "Votre chauffeur";
const clock = (ms) => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

/** Secondes avant le prochain point : dites par le GPS du chauffeur, sinon le dernier trajet calculé, sinon une estimation. */
export function etaSeconds(ride, location, told, now = Date.now()) {
  const target = liveTarget(ride);
  if (!target) return null;
  if (Number.isFinite(told) && told > 0 && told < 36000) return told;
  if (liveRouteFresh(ride.live_route, ride.status, now, target.leg) && Number.isFinite(ride.live_route.durationSeconds))
    return Math.max(30, ride.live_route.durationSeconds - (now - Date.parse(ride.live_route.at)) / 1000);
  if (!Number.isFinite(location?.lat) || !Number.isFinite(location?.lng) || !Number.isFinite(target.lat)) return null;
  return approximateRoute(haversineDistance(location.lat, location.lng, target.lat, target.lng)).durationSeconds;
}

/** Contenu de l'île : uniquement des textes ([String: String] côté iPhone). null : rien à montrer. */
export function riderIslandValues(ride, driver, eta, now = Date.now()) {
  if (!RIDER_ISLAND_STATUSES.includes(ride?.status)) return null;
  const name = firstName(driver?.name), vehicle = driver?.vehicle || {};
  const values = { type: "rider_ride", state: ride.status, plate: String(vehicle.plate || "") };
  const car = [vehicle.make, vehicle.model].filter(Boolean).join(" ");
  if (ride.status === "accepted") {
    const minutes = eta == null ? "" : String(Math.max(1, Math.round(eta / 60)));
    return { ...values, title: `${name} arrive`, sub: car, big: minutes, unit: minutes ? "min" : "", short: minutes ? `${minutes} min` : "En route" };
  }
  if (ride.status === "arrived") {
    const until = Date.parse(ride.arrived_at || "") + FREE_WAIT_SECONDS * 1000;
    return { ...values, title: `${name} est là`, sub: car, big: String(ride.pin || ""), unit: "code", short: String(ride.pin || "Arrivé"),
      ...(ride.fare?.pickupWaitingRate && until > now ? { freeUntil: String(Math.floor(until / 1000)) } : {}) };
  }
  const waiting = currentStop(ride), stop = nextStop(ride);
  if (waiting) return { ...values, title: "Arrêt en cours", sub: short(waiting.address), big: "", unit: "", short: "Arrêt" };
  const at = eta == null ? "" : clock(now + eta * 1000);
  return { ...values, title: stop ? "Vers l’arrêt" : "En route", sub: short(stop ? stop.address : ride.dropoff?.address), big: at, unit: at ? "arrivée" : "", short: at || "En route" };
}

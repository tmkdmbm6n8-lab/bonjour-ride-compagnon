import { haversineDistance } from "./utils/geo";

/** Au-delà, la course n'a pas été terminée à l'arrivée prévue : on demande au client si c'est normal. */
export const END_ZONE_METERS = 500;
const FRESH_FIX_MS = 120000;

export const DISPUTE_REASONS = [
  ["wrong_end", "Course terminée au mauvais endroit ou trop tôt"],
  ["driver_behavior", "Comportement du chauffeur"],
  ["wrong_driver", "Chauffeur ou véhicule différent de celui annoncé"],
  ["vehicle", "État du véhicule"],
  ["route", "Détour ou trajet anormal"],
  ["price", "Prix ou paiement incorrect"],
  ["not_done", "La course n’a pas eu lieu"],
  ["other", "Autre"],
];

const point = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/** Distance entre le chauffeur et l'arrivée prévue, ou null (assez près, ou position trop ancienne pour l'affirmer). */
export function endedAway(location, dropoff, now = Date.now()) {
  if (!point(location) || !point(dropoff)) return null;
  const age = now - Date.parse(location.observedAt || "");
  if (!(age <= FRESH_FIX_MS)) return null;
  const meters = Math.round(haversineDistance(location.lat, location.lng, dropoff.lat, dropoff.lng) * 1000);
  return meters > END_ZONE_METERS ? { meters, lat: location.lat, lng: location.lng } : null;
}

export const awayLabel = (meters) =>
  meters >= 1000 ? `${(meters / 1000).toFixed(1).replace(".", ",")} km` : `${Math.round(meters / 10) * 10} m`;

/** Contrôle la demande du client et renvoie l'objet et le texte du litige. */
export function disputeText(ride, uid, body) {
  if (ride.rider_id !== uid || !ride.driver_id) throw new Error("Litige réservé au client de cette course");
  if (ride.status !== "completed") throw new Error("Un litige s’ouvre une fois la course terminée");
  const reason = DISPUTE_REASONS.find(([id]) => id === body?.reason);
  if (!reason) throw new Error("Choisissez une raison");
  const details = typeof body.details === "string" ? body.details.trim() : "";
  if (details.length > 2000) throw new Error("Le texte est limité à 2 000 caractères");
  if (reason[0] === "other" && details.length < 10) throw new Error("Expliquez le problème en au moins 10 caractères");
  const away = ride.fare?.endCheck?.meters;
  return {
    subject: `Litige — ${reason[1]}`,
    details,
    text: [
      `Raison : ${reason[1]}`,
      `Explication : ${details || "Non précisée"}`,
      `Course : ${ride.id}`,
      `Départ : ${ride.pickup?.address || "Non renseigné"}`,
      `Arrivée prévue : ${ride.dropoff?.address || "Non renseignée"}`,
      away ? `Terminée à ${awayLabel(away)} de l’arrivée prévue (position GPS du chauffeur).` : "",
      `Prix : ${Number(ride.fare?.total || 0).toFixed(2).replace(".", ",")} € (${ride.payment?.method === "cash" ? "espèces" : "carte"})`,
    ].filter(Boolean).join("\n"),
  };
}

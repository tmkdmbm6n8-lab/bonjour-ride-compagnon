import { tipOf } from "./ride-tips";

// « Mes courses » : ce que le chauffeur revoit d'une course finie, sans jamais redonner les adresses exactes.

/** Forme du trajet dans un carré de 100, sans coordonnées : assez pour reconnaître la course, pas pour retrouver l'adresse. */
export function routeShape(geometry, points = 28) {
  if (!Array.isArray(geometry) || geometry.length < 2) return null;
  const step = Math.max(1, (geometry.length - 1) / (points - 1));
  const picked = Array.from({ length: Math.min(points, geometry.length) }, (_, i) => geometry[Math.min(geometry.length - 1, Math.round(i * step))]);
  const k = Math.cos((picked[0][1] * Math.PI) / 180);
  const xs = picked.map((p) => p[0] * k), ys = picked.map((p) => -p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const width = Math.max(...xs) - minX, height = Math.max(...ys) - minY, size = Math.max(width, height);
  if (!(size > 0)) return null;
  return picked.map((_, i) => [Math.round(((xs[i] - minX + (size - width) / 2) / size) * 100), Math.round(((ys[i] - minY + (size - height) / 2) / size) * 100)]);
}

/** De la prise en charge à la dépose ; à défaut, la durée prévue du trajet. */
export function rideMinutes(ride) {
  if (ride.arrived_at && ride.completed_at) return Math.max(1, Math.round((Date.parse(ride.completed_at) - Date.parse(ride.arrived_at)) / 60000));
  return Math.round((Number(ride.route?.durationSeconds) || 0) / 60);
}

export function driverTrip(ride, cityOf) {
  const fare = ride.fare || {};
  const done = ride.status === "completed";
  const price = Number(fare.total) || 0, earnings = Number(fare.driverEarnings) || 0;
  const commission = Number(fare.commission ?? fare.platformFee ?? price - earnings) || 0;
  const start = ride.arrived_at || ride.accepted_at || ride.created_at, end = done ? ride.completed_at : ride.created_at;
  return {
    id: ride.id,
    status: done ? "completed" : "cancelled",
    at: end || start,
    startAt: start,
    from: cityOf(ride.pickup?.address) || "Strasbourg",
    to: cityOf(ride.dropoff?.address) || "Strasbourg",
    minutes: done ? rideMinutes(ride) : 0,
    km: Math.round((Number(ride.route?.distanceMeters) || 0) / 100) / 10,
    cash: ride.payment?.method === "cash",
    price,
    earnings,
    tip: tipOf(ride),
    thanked: Boolean(ride.payment?.tip_thanked_at),
    commission: commission > 0.004 ? Math.round(commission * 100) / 100 : 0,
    commissionRate: commission > 0.004 && price > 0 ? Math.round((commission / price) * 100) : 0,
    shape: routeShape(ride.route?.geometry),
  };
}

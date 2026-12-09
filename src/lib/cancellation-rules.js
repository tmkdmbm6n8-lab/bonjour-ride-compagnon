import { haversineDistance } from "./utils/geo";

export const FREE_CANCELLATION_MS = 180000;
export const CANCELLATION_CENTS = 727;
export const NO_SHOW_MS = 420000;
export const IMMOBILE_MS = 300000;
export const FRESH_FIX_MS = 30000;
export const VALIDATED_DEVIATION_METERS = 500;
export const VALIDATED_DEVIATION_MS = 180000;
export const CANCELLATION_MESSAGES = {
  driver_anomaly: {
    title: "Anomalie de déplacement détectée",
    body: "Une anomalie a été détectée dans votre déplacement. Votre passager peut désormais annuler sa réservation sans frais.",
  },
  rider_anomaly: {
    title: "Vous pouvez annuler sans frais",
    body: "Une anomalie a été détectée dans le déplacement de votre chauffeur. Vous pouvez désormais annuler votre réservation sans frais. Nous vous présentons nos excuses pour ce désagrément.",
  },
  compensation: {
    title: "Votre compensation StrasDrive",
    body: "À titre exceptionnel, nous vous offrons 10 % de réduction sur votre prochain trajet en guise de compensation. Cette réduction est cumulable avec vos autres réductions. Nous vous présentons nos excuses pour ce désagrément.",
  },
  commission_warning: {
    title: "Avertissement — Activité suspecte",
    body: "Nous avons constaté un nombre important d’annulations associées à votre compte. Ces annulations soulèvent des soupçons concernant la réalisation de courses en dehors de la plateforme StrasDrive. Votre activité fait désormais l’objet d’une surveillance renforcée. Si cette situation se reproduit, votre compte pourra faire l’objet d’une suspension définitive après examen par notre équipe.",
  },
  cash_warning: {
    title: "Taux d’annulation anormal",
    body: "Nous avons constaté un taux inhabituellement élevé d’annulations de courses en espèces après votre arrivée au point de prise en charge. Votre activité fait désormais l’objet d’une surveillance renforcée. En cas de persistance de cette situation, votre compte pourra faire l’objet d’un examen par notre équipe.",
  },
};
export const ADVANCE_REFUSAL = "Le client refuse de payer la course à l’avance.";
const cents = (value) => Math.round(Number(value || 0) * 100);
export function advanceCashAllowed(ride) {
  return (
    !ride?.is_test &&
    ride?.payment?.method === "cash" &&
    Number(ride?.route?.distanceMeters) >= 10000 &&
    ride?.status === "arrived" &&
    Boolean(ride?.arrived_at)
  );
}
export function cancellationDecision(
  ride,
  { now, anomaly = false, actor = "rider", reason = "cancel" },
) {
  if (!Number.isFinite(now)) throw new Error("Horodatage serveur requis");
  if (!["searching", "accepted", "arrived", "queued"].includes(ride?.status))
    throw new Error("Annulation impossible");
  let amount = 0;
  if (reason === "advance_refused") {
    if (actor !== "driver" || !advanceCashAllowed(ride)) throw new Error("Motif indisponible");
  } else if (reason === "no_show") {
    const at = Date.parse(ride.arrived_at);
    if (
      actor !== "driver" ||
      ride.status !== "arrived" ||
      !Number.isFinite(at) ||
      now - at < NO_SHOW_MS
    )
      throw new Error("Attente de sept minutes requise");
    amount =
      Number(ride.route?.distanceMeters) >= 10000
        ? Math.round(cents(ride.fare?.total) / 2)
        : CANCELLATION_CENTS;
  } else if (actor === "rider" && !["searching", "queued"].includes(ride.status) && !anomaly) {
    const accepted = Date.parse(ride.accepted_at);
    if (!Number.isFinite(accepted)) throw new Error("Acceptation non horodatée");
    if (now - accepted >= FREE_CANCELLATION_MS) amount = CANCELLATION_CENTS;
  }
  if (ride.is_test) amount = 0;
  const commission = Math.round((amount * Number(ride.fare?.platformCommission ?? 10)) / 100);
  return {
    amountCents: amount,
    commissionCents: commission,
    driverCents: amount - commission,
    free: amount === 0,
    compensationEligible:
      !ride.is_test &&
      actor === "rider" &&
      anomaly &&
      ["accepted", "arrived"].includes(ride.status),
    platformCostCents: ride.payment?.method === "cash" ? amount - commission : 0,
  };
}
export function compensationFare(fare, compensation) {
  if (!compensation) return fare;
  const amount = Math.round(cents(fare.total) * 0.1);
  return {
    ...fare,
    total: (cents(fare.total) - amount) / 100,
    estimatedTotal: (cents(fare.total) - amount) / 100,
    compensation: {
      id: compensation.id,
      originalTotal: fare.total,
      amount: amount / 100,
      rate: 0.1,
      excludedDriverId: compensation.excluded_driver_id,
    },
  };
}
export function compensationDriverAllowed(ride, driverId) {
  return ride?.fare?.compensation?.excludedDriverId !== driverId;
}
export function commissionEventEligible(fact) {
  return (
    !fact.is_test &&
    Boolean(fact.accepted_at && fact.arrived_at && fact.cancelled_at) &&
    fact.cancellation_actor === "rider" &&
    fact.potential_commission_cents >= 500
  );
}
export function cashWarningEligible(total, arrivedCash, cancelledCash) {
  return total >= 100 && arrivedCash > 0 && cancelledCash * 100 > arrivedCash * 10;
}
export function cashCancellationEligible(fact) {
  return (
    !fact.is_test && fact.payment_method === "cash" && Boolean(fact.arrived_at && fact.cancelled_at)
  );
}
const valid = (p) =>
  Number.isFinite(p?.lat) &&
  Number.isFinite(p?.lng) &&
  Math.abs(p.lat) <= 90 &&
  Math.abs(p.lng) <= 180 &&
  Number.isFinite(p.at);
const distance = (a, b) => haversineDistance(a.lat, a.lng, b.lat, b.lng) * 1000;
export function roadDeviationMeters(point, geometry) {
  const coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const scale = Math.cos((point.lat * Math.PI) / 180);
  let nearest = Infinity;
  for (let i = 1; i < coordinates.length; i++) {
    const a = coordinates[i - 1],
      b = coordinates[i];
    if (!Array.isArray(a) || !Array.isArray(b) || ![a[0], a[1], b[0], b[1]].every(Number.isFinite))
      continue;
    const ax = (a[0] - point.lng) * scale,
      ay = a[1] - point.lat,
      bx = (b[0] - point.lng) * scale,
      by = b[1] - point.lat;
    const dx = bx - ax,
      dy = by - ay,
      length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length)) : 0;
    nearest = Math.min(nearest, Math.hypot(ax + t * dx, ay + t * dy) * 111195);
  }
  return Number.isFinite(nearest) ? Math.round(nearest) : null;
}
/** Only a continuous series of server-observed, fresh positions proves immobilisation. */
export function approachAnomaly(
  ride,
  samples,
  now,
  thresholds = { validated: true, directionSeconds: 420, awayMeters: 200 },
) {
  if (ride?.status !== "accepted" || ride.is_test || !Number.isFinite(now)) return null;
  const accepted = Date.parse(ride.accepted_at);
  const points = samples
    .filter((p) => valid(p) && p.at >= accepted && p.at <= now)
    .sort((a, b) => a.at - b.at);
  const last = points.at(-1);
  if (!last || now - last.at > FRESH_FIX_MS) return null;
  // Break the evidence chain on a GPS gap; no inference across missing fixes.
  let start = points.length - 1;
  while (start > 0 && points[start].at - points[start - 1].at <= FRESH_FIX_MS) start--;
  const chain = points.slice(start);
  const first = chain[0];
  if (!first) return null;
  const origin = ride.pickup?.loc || ride.pickup;
  if (!Number.isFinite(origin?.lat) || !Number.isFinite(origin?.lng)) return null;
  if (distance(last, origin) <= 150) return null;
  // Find a stationary suffix, rather than measuring only the initial and final position.
  let stationaryStart = last;
  for (let i = chain.length - 2; i >= 0; i--) {
    const point = chain[i];
    if (!point || distance(point, last) > 60) break;
    stationaryStart = point;
  }
  if (last.at - stationaryStart.at > IMMOBILE_MS)
    return { reason: "driver_immobile", durationMs: last.at - stationaryStart.at };
  // The validated route threshold is consecutive, not merely elapsed since acceptance.
  let deviationStart = chain.length - 1;
  while (
    deviationStart >= 0 &&
    Number.isFinite(chain[deviationStart]?.routeDeviationMeters) &&
    chain[deviationStart].routeDeviationMeters > VALIDATED_DEVIATION_METERS
  )
    deviationStart--;
  const deviationFirst = chain[deviationStart + 1];
  if (deviationFirst && last.at - deviationFirst.at >= VALIDATED_DEVIATION_MS)
    return {
      reason: "driver_route_deviation",
      meters: last.routeDeviationMeters,
      durationMs: last.at - deviationFirst.at,
    };
  const direction = thresholds || { validated: true, directionSeconds: 420, awayMeters: 200 };
  if (!direction.validated) return null;
  const duration = last.at - first.at;
  if (
    duration >= direction.directionSeconds * 1000 &&
    distance(last, origin) - distance(first, origin) > direction.awayMeters
  )
    return { reason: "driver_away", durationMs: duration };
  // A road deviation needs the road route, not a straight pickup-to-driver line.
  return null;
}

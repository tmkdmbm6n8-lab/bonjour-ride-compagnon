import { haversineDistance } from "./utils/geo";
import { canServe } from "./vtc-classes";
import { tripPrefsAllow } from "./vtc-trip-prefs";
import { individualOffer, planIndividualWindows, ANSWER_GRACE_SECONDS } from "./dispatch-windows";
import { compensationDriverAllowed } from "./cancellation-rules";

// Ride dispatch, in three steps:
// 1. "priority": every available priority driver sees the ride at once, whatever the distance; first to accept wins.
// 2. "nearest": the closest other driver sees it alone for a short head start.
// 3. "broadcast": every available driver sees it; first to accept wins. When this window ends, the ride has no driver.
export const PRIORITY_WINDOW_SECONDS = 45;
export const NEAREST_WINDOW_SECONDS = 45;
export const BROADCAST_WINDOW_SECONDS = 45;
export const TEST_OFFER_SECONDS = BROADCAST_WINDOW_SECONDS;
// 0. "private": when the rider explicitly chose her favorite driver, only he sees the ride for this long.
//    If he declines, lets it expire, goes offline or cannot serve it, the ordinary dispatch starts (he stays in it).
export const PRIVATE_OFFER_SECONDS = 45;
export const DESTINATION_OFFER_SECONDS = 45;
export const DESTINATION_ARRIVAL_METERS = 300;

const iso = (ms) => new Date(ms).toISOString();

export function distanceToPickupKm(ride, driver) {
  if (!ride?.pickup) return Infinity;
  // Chained candidates compete on their real cumulative ETA, never as if they were already free.
  if (driver?.nextRide) return driver.nextRide.estimatedPickupWaitSeconds / 3600 * 25;
  if (!driver?.location) return Infinity;
  return haversineDistance(driver.location.lat, driver.location.lng, ride.pickup.lat, ride.pickup.lng);
}

// Fair share, per hour online: a non-priority driver who earns more than 30 % above the average
// hourly rate of the other available non-priority drivers today skips rides while others can take them.
// Hourly, so a driver who has worked 8 h is not held back for having earned more than one who just started.
// A driver is judged only after 1 h online today (one lucky airport ride says nothing), and drivers who
// refuse many offers do not count in the average (their low rate would hold back everyone else).
// Small amounts are never throttled. Priority drivers are never throttled.
export const FAIR_SHARE_RATIO = 1.3;
export const FAIR_SHARE_MIN_EUR = 20;
export const FAIR_SHARE_MIN_HOURS = 1;
export const FAIR_SHARE_MAX_DECLINES_PER_HOUR = 2;

/** Euros per hour online today, or null while the driver has been online less than an hour. */
export function hourlyRate(driver) {
  const hours = (Number(driver?.online_seconds_today) || 0) / 3600;
  if (hours < FAIR_SHARE_MIN_HOURS) return null;
  return (Number(driver.earned_today) || 0) / hours;
}

/** Many refusals per hour online: this driver's low rate is his own choice. */
export function refusesOften(driver) {
  const hours = Math.max(FAIR_SHARE_MIN_HOURS, (Number(driver?.online_seconds_today) || 0) / 3600);
  return (Number(driver?.declines_today) || 0) / hours > FAIR_SHARE_MAX_DECLINES_PER_HOUR;
}

export function isThrottled(driver, pool) {
  if (!driver || driver.is_priority) return false;
  if ((Number(driver.earned_today) || 0) < FAIR_SHARE_MIN_EUR) return false;
  const mine = hourlyRate(driver);
  if (mine == null) return false;
  const rates = pool
    .filter((d) => !d.is_priority && d.user_id !== driver.user_id && !refusesOften(d))
    .map(hourlyRate)
    .filter((rate) => rate != null);
  if (!rates.length) return false;
  const avg = rates.reduce((s, r) => s + r, 0) / rates.length;
  return mine > avg * FAIR_SHARE_RATIO;
}

/** Drivers (already online, approved and free) who can still receive this ride: its class, or a higher class that opted into it, minus drivers whose trip preferences (cash, rider rating, pay per km) refuse it and fair-share throttled drivers when someone else can take it. */
function allowsGoldRide(ride, driver) {
  return !ride.route?.goldReturn || driver?.is_priority === true || driver?.gold_active === true;
}

export function availableFor(ride, drivers) {
  const declined = ride.declined || [];
  // A "return potential" (airport) ride is dispatched to everyone, like any ride; the return hint is an
  // information shown only to Gold drivers, it never reserves the ride to them (owner's choice, Dec 2026).
  const pool = drivers.filter(
    (d) => compensationDriverAllowed(ride, d.user_id) && d.user_id !== ride.rider_id && canServe(d, ride.vehicle_type) && !declined.includes(d.user_id) && tripPrefsAllow(d, ride),
  );
  const fair = pool.filter((d) => !isThrottled(d, pool));
  return fair.length ? fair : pool;
}

/** Whether the favorite driver (online, approved, free) can take this ride himself: class, not declined, trip preferences. Fair share never applies to a ride the rider addressed to him. */
export function favoriteCanTake(ride, driver) {
  return Boolean(
    driver &&
      compensationDriverAllowed(ride, driver.user_id) &&
      (driver.is_priority === true || driver.gold_active === true || ride.route?.reservedDriverId === driver.user_id) &&
      driver.user_id !== ride.rider_id &&
      canServe(driver, ride.vehicle_type) &&
      !(ride.declined || []).includes(driver.user_id) &&
      // Réservation que le chauffeur a acceptée puis démarrée lui-même : ses filtres ne la lui retirent pas.
      (ride.route?.startedBy === driver.user_id || tripPrefsAllow(driver, ride)),
  );
}

function hasDestinationOffer(ride, driver) {
  return driver.destination_mode?.active === true &&
    Boolean(ride.destination_activation_id) && driver.destination_mode.activationId === ride.destination_activation_id;
}

/** Returns the update to apply to a searching ride, or null when its current step is still running.
 * @returns {{ status?: string, dispatch_phase?: string | null, offer_driver_id?: string | null, offer_expires_at?: string | null, dispatch_windows?: any, destination_driver_id?: string, destination_activation_id?: string } | null}
 */
export function planDispatch(ride, drivers, now = Date.now(), destinationMatches = null) {
  if (ride.status !== "searching") return null;
  const pool = availableFor(ride, drivers);
  const until = ride.offer_expires_at ? new Date(ride.offer_expires_at).getTime() : 0;
  const running = now < until;
  const phase = ride.dispatch_phase || null;

  if (phase === "private") {
    const target = drivers.find((d) => d.user_id === ride.offer_driver_id);
    if (running && favoriteCanTake(ride, target)) return null;
    // Ordinary dispatch from the start; the favorite competes like any other driver.
    return planDispatch(
      { ...ride, dispatch_phase: null, offer_driver_id: null, offer_expires_at: null, favorite_driver_id: null },
      drivers,
      now,
      new Map(),
    );
  }
  if (!phase && ride.favorite_driver_id) {
    const favorite = drivers.find((d) => d.user_id === ride.favorite_driver_id);
    if (favoriteCanTake(ride, favorite)) {
      return {
        dispatch_phase: "private",
        offer_driver_id: favorite.user_id,
        offer_expires_at: iso(now + (PRIVATE_OFFER_SECONDS + ANSWER_GRACE_SECONDS) * 1000),
      };
    }
  }
  if (phase === "destination" && running && pool.some(
    (driver) => driver.user_id === ride.offer_driver_id && hasDestinationOffer(ride, driver),
  )) return null;
  if (!phase && !ride.destination_activation_id && !ride.favorite_driver_id && !ride.is_test && !ride.route?.goldReturn) {
    const best = pool
      .map((driver) => ({
        driver,
        match: destinationMatches ? destinationMatches.get(driver.user_id) : destinationMatch(ride, driver),
      }))
      .filter(({ match }) => match)
      .sort((a, b) => a.match.score - b.match.score || a.driver.user_id.localeCompare(b.driver.user_id))[0];
    if (best) {
      return {
        dispatch_phase: "destination",
        offer_driver_id: best.driver.user_id,
        destination_driver_id: best.driver.user_id,
        destination_activation_id: best.driver.destination_mode.activationId,
        offer_expires_at: iso(now + (DESTINATION_OFFER_SECONDS + ANSWER_GRACE_SECONDS) * 1000),
      };
    }
  }
  if (ride.dispatch_windows?.version === 2) {
    // One driver at a time, best first (see dispatch-windows.js and dispatchOrder).
    const { ordered, priority, waiting } = dispatchOrder(ride, pool, now);
    return planIndividualWindows(ride, pool, ordered, now, priority, waiting);
  }
  if (phase === "priority" && running && pool.some((d) => d.is_priority)) return null;
  if (phase === "nearest" && running && pool.some((d) => d.user_id === ride.offer_driver_id)) return null;
  if (phase === "broadcast") {
    return running
      ? null
      : { status: "no_drivers", dispatch_phase: null, offer_driver_id: null, offer_expires_at: null };
  }

  if ((!phase || phase === "destination") && pool.some((d) => d.is_priority)) {
    return {
      dispatch_phase: "priority",
      offer_driver_id: null,
      offer_expires_at: iso(now + PRIORITY_WINDOW_SECONDS * 1000),
    };
  }
  if (phase !== "nearest") {
    const nearest = pool
      .filter((d) => !d.is_priority && d.location)
      .sort((a, b) => distanceToPickupKm(ride, a) - distanceToPickupKm(ride, b))[0];
    if (nearest) {
      return {
        dispatch_phase: "nearest",
        offer_driver_id: nearest.user_id,
        offer_expires_at: iso(now + NEAREST_WINDOW_SECONDS * 1000),
      };
    }
  }
  return {
    dispatch_phase: "broadcast",
    offer_driver_id: null,
    offer_expires_at: iso(now + BROADCAST_WINDOW_SECONDS * 1000),
  };
}
// A phone that sent no position for this long (app closed, no network) goes after every driver whose
// position is fresh: it would most likely let its turn expire.
export const STALE_FIX_MS = 3 * 60 * 1000;
// A priority driver's head start applies only this close to the pickup: a priority driver 20 km
// away must not make the rider wait while a driver 300 m away is free.
export const PRIORITY_RADIUS_KM = 5;

/** What this ride would pay this driver per hour, approach included (trip + drive to the pickup). */
export function offerProfit(ride, driver) {
  const km = distanceToPickupKm(ride, driver);
  if (!Number.isFinite(km)) return null;
  const approachSeconds = approachSecondsFor(Math.round(km * 1350));
  return profitability(Number(ride?.fare?.driverEarnings) || 0, approachSeconds, Number(ride?.route?.durationSeconds) || 0);
}

/** Order in which the dispatch offers turns (pure, unit-tested):
 * - a driver already holding a live turn on another ride is skipped (one offer at a time per driver);
 * - drivers with a fresh position come first, nearest first; stale ones follow, nearest first;
 * - priority drivers get the head start within PRIORITY_RADIUS_KM, or farther when the ride stays very
 *   profitable for them approach included; the best paid per hour first;
 * - a priority driver alone on another ride's turn (his 10 s) is offered this one instead when it pays him
 *   more per hour approach included (owner's choice): `swaps` names the ride he leaves. */
export function dispatchOrder(ride, pool, now = Date.now()) {
  const fresh = (d) => Date.parse(d.location?.observedAt || "") > now - STALE_FIX_MS;
  const candidates = pool.filter(
    (d) => Number.isFinite(distanceToPickupKm(ride, d)) && !(d.offerHeldOn && d.offerHeldOn !== ride.id),
  );
  candidates.sort(
    (a, b) =>
      Number(fresh(b)) - Number(fresh(a)) ||
      distanceToPickupKm(ride, a) - distanceToPickupKm(ride, b) ||
      a.user_id.localeCompare(b.user_id),
  );
  const priorityReach = (d) => {
    if (!d.is_priority || !fresh(d)) return null;
    const profit = offerProfit(ride, d);
    if (!profit) return null;
    return distanceToPickupKm(ride, d) <= PRIORITY_RADIUS_KM || profit.level === "very_profitable" ? profit : null;
  };
  const swaps = {};
  const priorityCandidates = [];
  for (const d of candidates) {
    const profit = priorityReach(d);
    if (profit) priorityCandidates.push({ id: d.user_id, perHour: profit.perHour });
  }
  for (const d of pool) {
    if (!d.offerHeldOn || d.offerHeldOn === ride.id || !d.heldSolo || !Number.isFinite(d.heldPerHour)) continue;
    const profit = priorityReach(d);
    if (profit && profit.perHour > d.heldPerHour) {
      priorityCandidates.push({ id: d.user_id, perHour: profit.perHour });
      swaps[d.user_id] = d.offerHeldOn;
    }
  }
  priorityCandidates.sort((a, b) => b.perHour - a.perHour || a.id.localeCompare(b.id));
  return {
    ordered: candidates.map((d) => d.user_id),
    // Drivers skipped only because they hold another ride's turn: worth waiting for.
    waiting: pool.filter((d) => d.offerHeldOn && d.offerHeldOn !== ride.id && Number.isFinite(distanceToPickupKm(ride, d))).map((d) => d.user_id),
    priority: priorityCandidates.map((c) => c.id),
    swaps,
  };
}

/** Whether this driver (online, approved, free) may see and accept the ride right now. */
/** Vérifie si un chauffeur est dans la zone proche (≤ 3 km ou ≤ 5 minutes d'approche) */
export function isDriverInCloseZone(ride, driver) {
  const km = distanceToPickupKm(ride, driver);
  if (!Number.isFinite(km)) return false;
  const meters = Math.round(km * 1350);
  const seconds = approachSecondsFor(meters);
  return km <= 3.0 || seconds <= 300;
}

/** Whether this driver (online, approved, free) may see and accept the ride right now. */
/** @param {any} ride @param {any} driver @param {number} [now] @param {any[] | null} [pool] */
export function canSeeOffer(ride, driver, now = Date.now(), pool = null) {
  if (!driver || !compensationDriverAllowed(ride, driver.user_id) || !allowsGoldRide(ride, driver) || ride.status !== "searching" || !ride.dispatch_phase) return false;
  const waves = ride.dispatch_windows?.version === 2 && ["priority", "nearest"].includes(ride.dispatch_phase);
  // In a wave, each driver's own deadline counts (the ride's date is only its next planning step).
  if (!waves && (!ride.offer_expires_at || new Date(ride.offer_expires_at).getTime() <= now)) return false;
  if (ride.dispatch_phase === "private") return ride.offer_driver_id === driver.user_id && favoriteCanTake(ride, driver);
  const all = pool && pool.some((d) => d.user_id === driver.user_id) ? pool : [driver];
  if (!availableFor(ride, all).some((d) => d.user_id === driver.user_id)) return false;

  if (ride.dispatch_phase === "destination") return ride.offer_driver_id === driver.user_id && hasDestinationOffer(ride, driver);
  if (ride.dispatch_windows?.version === 2) {
    const offer = individualOffer(ride, driver.user_id);
    return Boolean(offer && Date.parse(offer.issuedAt) <= now && Date.parse(offer.expiresAt) > now);
  }

  // Phase prioritaires (chauffeurs VIP)
  if (ride.dispatch_phase === "priority") return Boolean(driver.is_priority);

  // Phase zone proche (10 secondes) : seuls les chauffeurs à ≤ 3 km ou ≤ 5 min la reçoivent
  if (ride.dispatch_phase === "nearest") {
    const candidates = pool?.filter((candidate) => allowsGoldRide(ride, candidate)) || [driver];
    const hasCloseDrivers = candidates.some((d) => isDriverInCloseZone(ride, d));
    if (hasCloseDrivers) {
      return isDriverInCloseZone(ride, driver);
    }
    // Si aucun chauffeur n'est dans les 3 km / 5 min, seul le plus proche de la ville la reçoit
    return ride.offer_driver_id === driver.user_id;
  }

  // Phase générale ("broadcast") : tous les chauffeurs disponibles la reçoivent normalement
  return true;
}

// Profitability shown to priority drivers: expected net gain per hour, counting the drive to the passenger.
export const VERY_PROFITABLE_PER_HOUR = 45;
export const PROFITABLE_PER_HOUR = 30;
export const APPROACH_SPEED_KMH = 25;

export function approachSecondsFor(meters) {
  return Math.max(60, ((Number(meters) || 0) / 1000 / APPROACH_SPEED_KMH) * 3600);
}

export function profitability(netEarnings, approachSeconds, tripSeconds) {
  const hours = Math.max(1, (Number(approachSeconds) || 0) + (Number(tripSeconds) || 0)) / 3600;
  const perHour = Math.round(((Number(netEarnings) || 0) / hours) * 100) / 100;
  const level =
    perHour >= VERY_PROFITABLE_PER_HOUR
      ? "very_profitable"
      : perHour >= PROFITABLE_PER_HOUR
        ? "profitable"
        : "not_profitable";
  return { perHour, level };
}
// Zone de prise en charge : le chauffeur doit être à moins de PICKUP_ZONE_METERS
// du point de prise en charge pour signaler son arrivée et démarrer la course.
export const PICKUP_ZONE_METERS = 150;
export const ARRIVAL_ZONE_METERS = 150;

/** Renvoie null si le chauffeur est dans la zone, sinon le message à afficher. */
export function pickupZoneProblem(driverLocation, pickup, radius = PICKUP_ZONE_METERS) {
  if (!driverLocation || !Number.isFinite(driverLocation.lat) || !Number.isFinite(driverLocation.lng)) {
    return "Position GPS introuvable — activez la localisation";
  }
  if (!pickup || !Number.isFinite(pickup.lat) || !Number.isFinite(pickup.lng)) return "Position du point de prise en charge indisponible";
  const meters = haversineDistance(driverLocation.lat, driverLocation.lng, pickup.lat, pickup.lng) * 1000;
  if (meters <= radius) return null;
  return `Rapprochez-vous du point de prise en charge (encore ${Math.ceil(meters - radius)} m)`;
}

/** A geographic screening pass avoids road queries for clearly incompatible trips.
 * @param {any} ride
 * @param {any} driver
 * @param {{ directKm: number, approachKm: number, tripKm: number, remainingKm: number } | null} [road]
 */
export function destinationMatch(ride, driver, road = null) {
  const mode = driver?.destination_mode;
  const target = mode?.target;
  const valid = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
    && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;
  if (!mode?.active || ![target, driver.location, ride.pickup, ride.dropoff].every(valid)) return null;

  const km = (a, b) => haversineDistance(a.lat, a.lng, b.lat, b.lng);
  const direct = road?.directKm ?? km(driver.location, target);
  const approach = road?.approachKm ?? km(driver.location, ride.pickup);
  const trip = road?.tripKm ?? km(ride.pickup, ride.dropoff);
  const remaining = road?.remainingKm ?? km(ride.dropoff, target);
  const detour = Math.max(0, approach + trip + remaining - direct);
  const progress = direct - remaining;
  const pickupRemaining = km(ride.pickup, target);
  const geographicRemaining = km(ride.dropoff, target);

  if (direct <= DESTINATION_ARRIVAL_METERS / 1000 || approach > 5 ||
      remaining > Math.min(5, Math.max(1, direct * 0.25)) ||
      progress < Math.min(2, direct * 0.5) ||
      pickupRemaining <= geographicRemaining ||
      detour > Math.min(4, Math.max(1, direct * 0.25))) return null;

  return { remainingKm: remaining, approachKm: approach, detourKm: detour,
    score: remaining + detour + approach * 0.5 };
}

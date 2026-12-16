import { isTrafficSource } from "./vtc-mapbox.js";
import { canReceiveNextRide, nextRideEligibility } from "./vtc-next-ride";
import {
  DEFAULT_CHAINED_RIDE_SETTINGS,
  chainedDriverAllowed,
  chainedRideSettingsRow,
  publicChainingInfo,
  sanitizeChainedRideSettings,
} from "./chained-rides";
import { individualDeadline, individualOffer } from "./dispatch-windows";
import { compensationDriverAllowed } from "./cancellation-rules";

function required(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
function trafficRoute(ride) {
  return ride?.live_route?.trafficRoute || ride?.live_route;
}
function fresh(row, now, maxAgeSeconds) {
  const at = Date.parse(row?.route_at || "");
  return Number.isFinite(at) && at <= now && now - at <= maxAgeSeconds * 1000;
}

// Read by every dispatch decision: shared 15 s per server copy; a save here clears it at once.
let chainedCache = null;
export async function getChainedRideSettings(db) {
  if (chainedCache && Date.now() - chainedCache.at < 15000) return chainedCache.value;
  const row = required(await db.from("chained_ride_settings").select("*").eq("id", 1).maybeSingle());
  const value = row ? sanitizeChainedRideSettings(row) : { ...DEFAULT_CHAINED_RIDE_SETTINGS };
  chainedCache = { at: Date.now(), value };
  return value;
}

/** Drivers still transporting somebody stay separate from free drivers and queued drivers. */
export function preliminaryChainedCandidate(driver, currentRide, settings, now = Date.now()) {
  const liveRoute = trafficRoute(currentRide);
  if (!chainedDriverAllowed(settings, driver.user_id, driver.is_priority)) return null;
  if (!canReceiveNextRide({ driver, currentRide, liveRoute, hasQueuedRide: false, now, settings })) return null;
  return { ...driver, chainCandidate: { currentRide, liveRoute, settings } };
}

/**
 * Computes each approach from the CURRENT DROPOFF, never from the driver's GPS.
 * One row per next ride/driver caches Mapbox for at most 45 s, including failures.
 */
export async function prepareChainedDrivers(db, nextRide, drivers, googleRoute, now = Date.now()) {
  drivers = drivers.filter(driver => compensationDriverAllowed(nextRide, driver.user_id));
  const candidates = drivers.filter((driver) => driver.chainCandidate);
  if (!candidates.length) return drivers;
  const settings = candidates[0]?.chainCandidate.settings || await getChainedRideSettings(db);
  const existing = required(await db.from("chained_ride_offers").select("*")
    .eq("ride_id", nextRide.id).in("driver_id", candidates.map((driver) => driver.user_id)));
  const cached = new Map(existing.map((row) => [row.driver_id, row]));
  const replacements = new Map();

  for (let offset = 0; offset < candidates.length; offset += 4) {
    await Promise.all(candidates.slice(offset, offset + 4).map(async (driver) => {
      const { currentRide, liveRoute } = driver.chainCandidate;
      const previous = cached.get(driver.user_id);
      let approachRoute = null;
      if (previous && fresh(previous, now, settings.routeMaxAgeSeconds) && !previous.release_reason?.startsWith("route_")) {
        approachRoute = {
          source: "mapbox", traffic: true, approximate: false,
          durationSeconds: previous.approach_seconds,
          distanceMeters: previous.approach_distance_meters,
          at: previous.route_at,
          fromRideId: currentRide.id,
          toRideId: nextRide.id,
          origin: currentRide.dropoff,
          destination: nextRide.pickup,
        };
      } else if (!previous || !fresh(previous, now, settings.routeMaxAgeSeconds)) {
        const route = await googleRoute(currentRide.dropoff, nextRide.pickup);
        if (route) {
          approachRoute = {
            ...route,
            at: new Date(now).toISOString(),
            fromRideId: currentRide.id,
            toRideId: nextRide.id,
            origin: currentRide.dropoff,
            destination: nextRide.pickup,
          };
        }
      }

      const eligibility = approachRoute ? nextRideEligibility({
        driver,
        currentRide,
        liveRoute,
        nextRide,
        approachRoute,
        hasQueuedRide: false,
        now,
        settings,
      }) : null;
      const routeAt = approachRoute?.at || previous?.route_at || new Date(now).toISOString();
      const row = {
        ride_id: nextRide.id,
        driver_id: driver.user_id,
        current_ride_id: currentRide.id,
        remaining_seconds: Math.max(0, Math.round(liveRoute.durationSeconds || 0)),
        approach_seconds: Math.max(0, Math.round(approachRoute?.durationSeconds ?? previous?.approach_seconds ?? 0)),
        approach_distance_meters: Math.max(0, Math.round(approachRoute?.distanceMeters ?? previous?.approach_distance_meters ?? 0)),
        eta_seconds: Math.max(0, Math.round((liveRoute.durationSeconds || 0) + (approachRoute?.durationSeconds ?? previous?.approach_seconds ?? 0))),
        route_at: routeAt,
        release_reason: eligibility ? null : "route_unavailable_or_ineligible",
        updated_at: new Date(now).toISOString(),
      };
      // Upsert writes only evaluation fields: offered/reserved/promoted timestamps remain immutable here.
      required(await db.from("chained_ride_offers").upsert(row, { onConflict: "ride_id,driver_id" }));
      if (eligibility) {
        replacements.set(driver.user_id, {
          ...driver,
          nextRide: {
            ...eligibility,
            approachDistanceMeters: row.approach_distance_meters,
            routeAt,
          },
        });
      } else {
        replacements.set(driver.user_id, null);
      }
    }));
  }
  return drivers.map((driver) => driver.chainCandidate ? replacements.get(driver.user_id) : driver).filter(Boolean);
}

export async function chainedOfferFor(db, rideId, driverId) {
  return required(await db.from("chained_ride_offers").select("*")
    .eq("ride_id", rideId).eq("driver_id", driverId).maybeSingle());
}

export async function markChainedOffers(db, before, after, drivers, now = Date.now()) {
  if (after.status !== "searching") return;
  for (const driver of drivers.filter((item) => item.nextRide)) {
    const id = driver.user_id;
    const isNew = before?.dispatch_windows?.version === "2"
      ? !individualOffer(before, id) && Boolean(individualOffer(after, id))
      : !before.dispatch_phase && Boolean(after.dispatch_phase);
    if (!isNew) continue;
    const expiresAt = after.dispatch_windows?.version === "2" ? individualDeadline(after, id) : after.offer_expires_at;
    if (!expiresAt) continue;
    required(await db.from("chained_ride_offers").update({
      offered_at: new Date(now).toISOString(), offer_expires_at: expiresAt,
      release_reason: null, updated_at: new Date(now).toISOString(),
    }).eq("ride_id", after.id).eq("driver_id", id).is("offered_at", null).is("reserved_at", null).is("released_at", null));
  }
}

export async function reserveChainedRide(db, rideId, driverId, currentRideId) {
  const result = await db.rpc("reserve_chained_ride", { _ride: rideId, _driver: driverId, _current: currentRideId });
  if (result.error) throw new Error(result.error.message || "Cette offre enchaînée n’est plus disponible");
  return result.data;
}

export async function promoteChainedRide(db, driverId) {
  const result = required(await db.rpc("promote_chained_ride", { _driver: driverId }));
  return result?.promoted ? result.ride : null;
}

export async function releaseChainedRide(db, rideId, driverId, reason, cancel = false) {
  return required(await db.rpc("release_chained_ride", {
    _ride: rideId, _driver: driverId, _reason: String(reason || "released").slice(0, 120), _cancel: cancel,
  }));
}

export async function queuedRideForDriver(db, driverId) {
  return required(await db.from("rides").select("*").eq("driver_id", driverId).eq("status", "queued").maybeSingle());
}

export async function releaseQueuedForDriver(db, driverId, reason) {
  const queued = await queuedRideForDriver(db, driverId);
  return queued ? releaseChainedRide(db, queued.id, driverId, reason) : null;
}

export async function releaseAllQueuedRides(db, reason) {
  const rows = required(await db.from("rides").select("id,driver_id").eq("status", "queued").limit(500));
  const released = [];
  for (const row of rows) {
    const ride = await releaseChainedRide(db, row.id, row.driver_id, reason);
    if (ride) released.push(ride);
  }
  return released;
}

export async function chainingForSerialization(db, ride, refreshCurrent, googleRoute) {
  if (ride.status !== "queued" || !ride.driver_id) return null;
  let offer = await chainedOfferFor(db, ride.id, ride.driver_id);
  if (offer && refreshCurrent && googleRoute && Date.now() - Date.parse(offer.route_at) >= 45000) {
    const claimed = required(await db.rpc("claim_chained_eta_refresh", { _ride: ride.id, _driver: ride.driver_id }));
    if (claimed?.ride_id) {
      try {
        const current = required(await db.from("rides").select("*").eq("id", offer.current_ride_id).eq("driver_id", ride.driver_id).eq("status", "in_progress").maybeSingle());
        if (current) {
          const [live, approach] = await Promise.all([refreshCurrent(current), googleRoute(current.dropoff, ride.pickup)]);
          const remaining = live?.trafficRoute || live;
          if (isTrafficSource(remaining?.source) && isTrafficSource(approach?.source)) {
            const at = new Date().toISOString();
            const updated = required(await db.from("chained_ride_offers").update({remaining_seconds: Math.round(remaining.durationSeconds), approach_seconds: Math.round(approach.durationSeconds), approach_distance_meters: Math.round(approach.distanceMeters), eta_seconds: Math.round(remaining.durationSeconds + approach.durationSeconds), route_at: at, updated_at: at})
              .eq("ride_id", ride.id).eq("driver_id", ride.driver_id).is("released_at", null).is("promoted_at", null).select("*").maybeSingle());
            if (updated) offer = updated;
          }
        }
      } catch(error) { console.error("Actualisation attente enchaînée", error?.message); }
    }
  }
  return publicChainingInfo(offer);
}

export async function chainedRideAdmin(db, method, body) {
  if (method === "GET") {
    const [settings, offers, drivers] = await Promise.all([
      getChainedRideSettings(db),
      db.from("chained_ride_offers").select("ride_id,driver_id,offered_at,reserved_at,promoted_at,released_at,release_reason").order("created_at", { ascending: false }).limit(5000),
      db.from("drivers").select("user_id,is_online,is_approved").order("updated_at", { ascending: false }).limit(500),
    ]);
    const rows = required(offers);
    const driverRows = required(drivers);
    const ids = rows.filter((row) => row.promoted_at).map((row) => row.ride_id);
    const completed = ids.length ? required(await db.from("rides").select("id").in("id", ids).eq("status", "completed")) : [];
    const profiles = driverRows.length ? required(await db.from("profiles").select("id,name").in("id", driverRows.map((driver) => driver.user_id))) : [];
    const names = new Map(profiles.map((profile) => [profile.id, profile.name]));
    const failures = {};
    for (const row of rows) if (row.release_reason) failures[row.release_reason] = (failures[row.release_reason] || 0) + 1;
    return {
      settings,
      stats: {
        offered: rows.filter((row) => row.offered_at).length,
        accepted: rows.filter((row) => row.reserved_at).length,
        completed: completed.length,
        released: rows.filter((row) => row.released_at).length,
        failures,
      },
      drivers: driverRows.map((driver) => ({ id: driver.user_id, name: names.get(driver.user_id) || "Chauffeur", online: driver.is_online, approved: driver.is_approved })),
    };
  }
  if (method !== "PUT") throw new Error("Méthode non autorisée");
  const settings = sanitizeChainedRideSettings(body);
  required(await db.from("chained_ride_settings").update(chainedRideSettingsRow(settings)).eq("id", 1));
  chainedCache = null;
  const released = settings.enabled ? [] : await releaseAllQueuedRides(db, "feature_disabled");
  return { settings, released };
}

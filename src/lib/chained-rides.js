import {
  NEXT_RIDE_MAX_REMAINING_SECONDS,
  NEXT_RIDE_MAX_APPROACH_SECONDS,
  NEXT_RIDE_ROUTE_MAX_AGE_MS,
} from "./vtc-next-ride";

export const DEFAULT_CHAINED_RIDE_SETTINGS = Object.freeze({
  enabled: false,
  testOnly: true,
  allowedDriverIds: [],
  maxRemainingSeconds: NEXT_RIDE_MAX_REMAINING_SECONDS,
  maxApproachSeconds: NEXT_RIDE_MAX_APPROACH_SECONDS,
  routeMaxAgeSeconds: NEXT_RIDE_ROUTE_MAX_AGE_MS / 1000,
  delayReleaseSeconds: 900,
  delayGraceSeconds: 180,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function integer(value, fallback, min, max) {
  const number = Number(value);
  return Number.isInteger(number) && number >= min && number <= max ? number : fallback;
}

/** Server-validated admin settings. Route freshness can never exceed the required 45 seconds. */
export function sanitizeChainedRideSettings(value = {}) {
  const allowed = Array.isArray(value.allowedDriverIds ?? value.allowed_driver_ids)
    ? (value.allowedDriverIds ?? value.allowed_driver_ids)
    : [];
  return {
    enabled: value.enabled === true,
    testOnly: (value.testOnly ?? value.test_only) !== false,
    allowedDriverIds: [...new Set(allowed.filter((id) => typeof id === "string" && UUID.test(id)))].slice(0, 500),
    maxRemainingSeconds: integer(value.maxRemainingSeconds ?? value.max_remaining_seconds, 180, 30, 600),
    maxApproachSeconds: integer(value.maxApproachSeconds ?? value.max_approach_seconds, 300, 60, 900),
    routeMaxAgeSeconds: integer(value.routeMaxAgeSeconds ?? value.route_max_age_seconds, 45, 15, 45),
    delayReleaseSeconds: integer(value.delayReleaseSeconds ?? value.delay_release_seconds, 900, 300, 3600),
    delayGraceSeconds: integer(value.delayGraceSeconds ?? value.delay_grace_seconds, 180, 30, 900),
  };
}

/** Once the feature is on, priority drivers always chain rides, even when it is limited to test drivers. */
export function chainedDriverAllowed(settings, driverId, isPriority = false) {
  return Boolean(settings?.enabled && typeof driverId === "string" &&
    (isPriority === true || !settings.testOnly || settings.allowedDriverIds.includes(driverId)));
}

export function chainedRideSettingsRow(settings) {
  return {
    id: 1,
    enabled: settings.enabled,
    test_only: settings.testOnly,
    allowed_driver_ids: settings.allowedDriverIds,
    max_remaining_seconds: settings.maxRemainingSeconds,
    max_approach_seconds: settings.maxApproachSeconds,
    route_max_age_seconds: settings.routeMaxAgeSeconds,
    delay_release_seconds: settings.delayReleaseSeconds,
    delay_grace_seconds: settings.delayGraceSeconds,
    updated_at: new Date().toISOString(),
  };
}

/** Only the next ride's timing is exposed: never the previous rider, addresses or route. */
export function publicChainingInfo(offer) {
  if (!offer) return null;
  return {
    remainingSeconds: Number(offer.remaining_seconds) || 0,
    approachAfterDropoffSeconds: Number(offer.approach_seconds) || 0,
    approachDistanceMeters: Number(offer.approach_distance_meters) || 0,
    estimatedPickupWaitSeconds: Number(offer.eta_seconds) || 0,
    routeAt: offer.route_at,
    reservedAt: offer.reserved_at || null,
  };
}

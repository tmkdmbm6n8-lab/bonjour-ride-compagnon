import { describe, expect, it } from "vitest";
import {
  chainedDriverAllowed,
  publicChainingInfo,
  sanitizeChainedRideSettings,
} from "@/lib/chained-rides";
import { prepareChainedDrivers, preliminaryChainedCandidate } from "@/lib/chained-rides.server";
import { distanceToPickupKm } from "@/lib/vtc-dispatch";

const driverId = "10000000-0000-4000-8000-000000000001";
const otherDriverId = "10000000-0000-4000-8000-000000000002";
const now = Date.parse("2026-12-08T12:00:00Z");
const settings = { ...sanitizeChainedRideSettings({ enabled: true, testOnly: true, allowedDriverIds: [driverId] }) };
const driver = {
  id: "row-1", user_id: driverId, is_online: true, is_approved: true,
  vehicle_class: "economy", accepts_classes: ["economy"], location: { lat: 48.1, lng: 7.1 },
};
const currentRide = {
  id: "20000000-0000-4000-8000-000000000001", driver_id: driverId, rider_id: "rider-1",
  status: "in_progress", is_test: false, dropoff: { lat: 48.57, lng: 7.75 },
  live_route: { trafficRoute: {
    source: "google", traffic: true, approximate: false, durationSeconds: 180,
    at: new Date(now).toISOString(), status: "in_progress", target: "dropoff",
  } },
};
const nextRide = {
  id: "20000000-0000-4000-8000-000000000002", rider_id: "rider-2", status: "searching",
  is_test: false, driver_id: null, vehicle_type: "economy", pickup: { lat: 48.58, lng: 7.76 },
  payment: { method: "card" }, rider_rating: 5, fare: { driverEarnings: 20 }, route: { distanceMeters: 5000 }, declined: [],
};

function database(initialRows: any[] = []) {
  const rows = [...initialRows];
  const upserts: any[] = [];
  const db = {
    from(table: string) {
      if (table === "chained_ride_settings") return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: {
          enabled: true, test_only: true, allowed_driver_ids: [driverId],
          max_remaining_seconds: 180, max_approach_seconds: 300, route_max_age_seconds: 45,
          delay_release_seconds: 900, delay_grace_seconds: 180,
        }, error: null }) }) }),
      };
      if (table === "chained_ride_offers") return {
        select: () => ({ eq: () => ({ in: async () => ({ data: rows, error: null }) }) }),
        upsert: async (row: any) => {
          upserts.push(row);
          const index = rows.findIndex((item) => item.ride_id === row.ride_id && item.driver_id === row.driver_id);
          if (index >= 0) rows[index] = { ...rows[index], ...row };
          else rows.push(row);
          return { data: row, error: null };
        },
      };
      throw new Error(`Unexpected table ${table}`);
    },
  };
  return { db, rows, upserts };
}

describe("réglages des courses enchaînées", () => {
  it("reste désactivé par défaut et limite les essais aux chauffeurs autorisés", () => {
    const defaults = sanitizeChainedRideSettings();
    expect(defaults.enabled).toBe(false);
    expect(defaults.testOnly).toBe(true);
    expect(chainedDriverAllowed(defaults, driverId)).toBe(false);
    expect(chainedDriverAllowed(settings, driverId)).toBe(true);
    expect(chainedDriverAllowed(settings, otherDriverId)).toBe(false);
  });
  it("valide les seuils critiques sans autoriser plus de 45 secondes de fraîcheur", () => {
    const value = sanitizeChainedRideSettings({ routeMaxAgeSeconds: 120, maxRemainingSeconds: 180, maxApproachSeconds: 300 });
    expect(value.routeMaxAgeSeconds).toBe(45);
    expect(value.maxRemainingSeconds).toBe(180);
    expect(value.maxApproachSeconds).toBe(300);
    expect(sanitizeChainedRideSettings({ routeMaxAgeSeconds: 30 }).routeMaxAgeSeconds).toBe(30);
  });
  it("ne transmet que les temps de la réservation, jamais la course précédente", () => {
    expect(publicChainingInfo({
      remaining_seconds: 120, approach_seconds: 240, approach_distance_meters: 1800,
      eta_seconds: 360, route_at: "2026-12-08T12:00:00Z", current_ride_id: "private-id",
    })).toEqual({
      remainingSeconds: 120, approachAfterDropoffSeconds: 240, approachDistanceMeters: 1800,
      estimatedPickupWaitSeconds: 360, routeAt: "2026-12-08T12:00:00Z", reservedAt: null,
    });
  });
});

describe("approche Google et cache de 45 secondes", () => {
  it("calcule depuis la dépose actuelle et réutilise la réponse sans appel par ping", async () => {
    const { db, rows } = database();
    const candidate = preliminaryChainedCandidate(driver, currentRide, settings, now);
    expect(candidate).not.toBeNull();
    let calls = 0;
    const origins: any[] = [];
    const googleRoute = async (origin: any, destination: any) => {
      calls += 1; origins.push([origin, destination]);
      return { source: "google", traffic: true, approximate: false, durationSeconds: 240, distanceMeters: 1800, geometry: [[7.75, 48.57], [7.76, 48.58]] };
    };
    const first = await prepareChainedDrivers(db as any, nextRide, [candidate], googleRoute, now);
    const second = await prepareChainedDrivers(db as any, nextRide, [candidate], googleRoute, now + 1000);
    expect(calls).toBe(1);
    expect(origins[0]).toEqual([currentRide.dropoff, nextRide.pickup]);
    expect(origins[0][0]).not.toEqual(driver.location);
    expect(first[0].nextRide.estimatedPickupWaitSeconds).toBe(420);
    expect(second[0].nextRide.approachAfterDropoffSeconds).toBe(240);
    expect(rows).toHaveLength(1);
  });
  it("retire seulement le chauffeur occupé si Google échoue et conserve le chauffeur libre", async () => {
    const { db } = database();
    const candidate = preliminaryChainedCandidate(driver, currentRide, settings, now);
    const free = { ...driver, user_id: otherDriverId };
    const result = await prepareChainedDrivers(db as any, nextRide, [candidate, free], async () => null, now);
    expect(result).toEqual([free]);
  });
  it("classe un enchaînement selon son ETA cumulé", () => {
    expect(distanceToPickupKm(nextRide, { nextRide: { estimatedPickupWaitSeconds: 360 } })).toBe(2.5);
  });
});

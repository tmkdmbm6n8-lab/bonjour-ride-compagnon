import { describe, expect, it } from "vitest";
import {
  wheelSegments, uniformIndex, spinAvailability, matchesSpin, fareWithinSpin,
  spinEligibility, settingsFromRow, settingsPatch,
} from "../lib/lucky-wheel";

describe("Roue de la chance StrasDrive — Règles pures", () => {
  describe("Nombre de cases (1 case par euro TTC arrondi)", () => {
    it("applique le nombre de cases exact selon les exemples du cahier des charges", () => {
      expect(wheelSegments(9)).toBe(9);
      expect(wheelSegments(11.95)).toBe(12);
      expect(wheelSegments(25)).toBe(25);
      expect(wheelSegments(50)).toBe(50);
    });
    it("garantit au minimum 2 cases pour éviter tout gain garanti à 100 %", () => {
      expect(wheelSegments(0)).toBe(2);
      expect(wheelSegments(1)).toBe(2);
      expect(wheelSegments(1.49)).toBe(2);
    });
  });
  describe("Tirage aléatoire uniforme sans biais modulo", () => {
    it("sélectionne un index strictement inférieur au nombre de cases", () => {
      const index = uniformIndex(10, () => 42);
      expect(index).toBe(2);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(10);
    });
    it("rejette les valeurs dans la zone de biais pour garantir une probabilité équitable", () => {
      let callCount = 0;
      const generator = () => {
        callCount++;
        return callCount === 1 ? 0xFFFFFFFF : 6;
      };
      expect(uniformIndex(3, generator)).toBe(0);
      expect(callCount).toBe(2);
    });
  });
  describe("Disponibilité et blocage 24h", () => {
    const settings = settingsFromRow({ block_hours: 24, after_win_mode: "cooldown", after_win_hours: 168 });
    const now = Date.parse("2026-12-01T12:00:00Z");
    it("est disponible si le client n'a jamais joué", () => {
      const res = spinAvailability(null, null, settings, now);
      expect(res.state).toBe("available");
      expect(res.nextAt).toBeNull();
    });
    it("bloque le client si un tirage précédent a été abandonné (sans course liée)", () => {
      const last = { won: false, ride_id: null, next_available_at: new Date(now + 12 * 3600000).toISOString() };
      const res = spinAvailability(last, null, settings, now);
      expect(res.state).toBe("lost_pending");
      expect(res.nextAt).toBe(last.next_available_at);
    });
    it("bloque 24h si la course liée a été annulée", () => {
      const last = { won: false, ride_id: "ride-123", next_available_at: new Date(now + 6 * 3600000).toISOString() };
      const res = spinAvailability(last, { status: "cancelled" }, settings, now);
      expect(res.state).toBe("blocked");
      expect(res.nextAt).toBe(last.next_available_at);
    });
    it("redevient IMMÉDIATEMENT disponible si le client perd et termine sa course", () => {
      const last = { won: false, ride_id: "ride-123", next_available_at: new Date(now + 20 * 3600000).toISOString() };
      const res = spinAvailability(last, { status: "completed", completed_at: new Date(now).toISOString() }, settings, now);
      expect(res.state).toBe("available");
      expect(res.nextAt).toBeNull();
    });
    it("applique le délai après gain configuré (cooldown)", () => {
      const last = { won: true, ride_id: "ride-456", created_at: new Date(now - 24 * 3600000).toISOString(), next_available_at: new Date(now + 10 * 3600000).toISOString() };
      const ride = { status: "completed", completed_at: new Date(now - 24 * 3600000).toISOString() };
      const res = spinAvailability(last, ride, settings, now);
      expect(res.state).toBe("blocked");
      expect(Date.parse(res.nextAt!)).toBe(Date.parse(ride.completed_at) + 168 * 3600000);
    });
    it("autorise le rejeu immédiat après un gain si le mode 'immediate' est sélectionné", () => {
      expect(spinAvailability({ won: true, ride_id: "ride-456" }, { status: "completed" }, settingsFromRow({ after_win_mode: "immediate" }), now).state).toBe("available");
    });
    it("interdit définitivement de rejouer après un gain si le mode 'never' est sélectionné", () => {
      expect(spinAvailability({ won: true, ride_id: "ride-456" }, { status: "completed" }, settingsFromRow({ after_win_mode: "never" }), now).state).toBe("never");
    });
  });
  describe("Non-transférabilité du gain", () => {
    const originalSpin = { vehicle_type: "economy", pickup: { lat: 48.58392, lng: 7.74553 }, dropoff: { lat: 48.54221, lng: 7.62812 }, fare_total: 25.0 };
    it("valide la réservation si le trajet et la gamme sont identiques", () => {
      expect(matchesSpin(originalSpin, { vehicleType: "economy", pickup: originalSpin.pickup, dropoff: originalSpin.dropoff })).toBe(true);
      expect(fareWithinSpin(originalSpin, 25.0)).toBe(true);
    });
    it("refuse le gain si le client change de gamme", () => {
      expect(matchesSpin(originalSpin, { vehicleType: "berline", pickup: originalSpin.pickup, dropoff: originalSpin.dropoff })).toBe(false);
    });
    it("refuse le gain si l'adresse de destination change de plus de 75 mètres", () => {
      expect(matchesSpin(originalSpin, { vehicleType: "economy", pickup: originalSpin.pickup, dropoff: { lat: 48.5734, lng: 7.7521 } })).toBe(false);
    });
    it("refuse un tarif final nettement supérieur au tarif tiré", () => {
      expect(fareWithinSpin(originalSpin, 27.5)).toBe(true);
      expect(fareWithinSpin(originalSpin, 35.0)).toBe(false);
    });
  });
  describe("Éligibilité et garde-fous de participation", () => {
    const baseSettings = settingsFromRow({ enabled: true, max_fare: 30, min_completed_rides: 1 });
    it("refuse la participation si la roue est désactivée globalement", () => {
      expect(spinEligibility({ settings: { ...baseSettings, enabled: false }, fareTotal: 20, completedRides: 2, availability: { state: "available" } })).toBe("La roue de la chance est indisponible.");
    });
    it("refuse si le client n'a pas encore terminé sa première course", () => {
      expect(spinEligibility({ settings: baseSettings, fareTotal: 20, completedRides: 0, availability: { state: "available" } })).toBe("La roue s’ouvre après votre première course terminée.");
    });
    it("refuse si le montant de la course dépasse le plafond éligible", () => {
      expect(spinEligibility({ settings: baseSettings, fareTotal: 45, completedRides: 3, availability: { state: "available" } })).toBe("Cette course n’est pas éligible à la roue.");
    });
    it("autorise la participation lorsque tous les critères sont réunis", () => {
      expect(spinEligibility({ settings: baseSettings, fareTotal: 22, completedRides: 2, availability: { state: "available" } })).toBeNull();
    });
  });
  describe("Validation des réglages administrateur", () => {
    it("assainit et borne les valeurs saisies par l'admin", () => {
      const patch = settingsPatch({ enabled: true, dailyBudget: -10, monthlyBudget: 2000000, maxFare: 50, blockHours: 48, minCompletedRides: 2, afterWinMode: "cooldown", afterWinHours: 72 });
      expect(patch.enabled).toBe(true);
      expect(patch.daily_budget).toBe(0);
      expect(patch.monthly_budget).toBe(1000000);
      expect(patch.max_fare).toBe(50);
      expect(patch.block_hours).toBe(48);
      expect(patch.min_completed_rides).toBe(2);
    });
  });
});

import { describe, it, expect } from "vitest";
import {
  advanceCashAllowed,
  approachAnomaly,
  cancellationDecision,
  compensationFare,
  compensationDriverAllowed,
  commissionEventEligible,
  cashWarningEligible,
  cashCancellationEligible,
  roadDeviationMeters,
} from "@/lib/cancellation-rules";
import { pickupWaiting, waitingRate, addPickupWaiting } from "@/lib/ride-waiting";
import { waiveGoldCommission } from "@/lib/driver-gold-fare";
import { availableFor, canSeeOffer } from "@/lib/vtc-dispatch";

const accepted = Date.parse("2026-12-09T12:00:00Z");
const ride = (extra: Record<string, unknown> = {}) => ({
  id: "ride",
  rider_id: "rider",
  driver_id: "driver",
  status: "accepted",
  accepted_at: new Date(accepted).toISOString(),
  arrived_at: new Date(accepted).toISOString(),
  fare: { total: 40, platformCommission: 10, driverEarnings: 36 },
  route: { distanceMeters: 12000 },
  payment: { method: "card" },
  pickup: { lat: 48.58, lng: 7.75 },
  ...extra,
});
const fee = (ms: number, extra: Record<string, unknown> = {}) =>
  cancellationDecision(ride(extra), { now: accepted + ms });
describe("Annulations — règles nouvelles désactivées par défaut en production", () => {
  it("A1 recherche gratuite sans limite", () =>
    expect(fee(3600000, { status: "searching" }).amountCents).toBe(0));
  it("A2 2 min 59 s gratuites", () => expect(fee(179000).amountCents).toBe(0));
  it("A3 exactement 3 minutes = 7,27 €", () => expect(fee(180000).amountCents).toBe(727));
  it("A4 après trois minutes = 7,27 €", () => expect(fee(181000).amountCents).toBe(727));
  it("A5 relecture du même horodatage ne réinitialise rien", () =>
    expect(fee(180001, { accepted_at: new Date(accepted).toISOString() }).amountCents).toBe(727));
  it("A6 ignore un champ horloge téléphone", () =>
    expect(fee(180001, { phoneTime: 0 }).amountCents).toBe(727));
  it.each([10, 15, 30, 45])("A7/A8 retard normal de %i minutes ne rend pas gratuit", (minutes) =>
    expect(fee(minutes * 60000).amountCents).toBe(727),
  );
  it("A16 anomalie confirmée donne gratuité et éligibilité après annulation", () =>
    expect(cancellationDecision(ride(), { now: accepted + 600000, anomaly: true })).toMatchObject({
      amountCents: 0,
      compensationEligible: true,
    }));
  it("réservation enchaînée encore en attente gratuite", () =>
    expect(fee(3600000, { status: "queued" }).amountCents).toBe(0));
  it("course test ne facture rien", () =>
    expect(fee(3600000, { is_test: true }).amountCents).toBe(0));
  it("acceptation sans horodatage échoue fermée", () =>
    expect(() => fee(3600000, { accepted_at: null })).toThrow());
  it("course démarrée ne peut pas être annulée par ce circuit", () =>
    expect(() => fee(3600000, { status: "in_progress" })).toThrow());
});
const samples = (duration: number, deviation: number | null = null) =>
  Array.from({ length: Math.floor(duration / 10000) + 1 }, (_, i) => ({
    lat: 48.59 + i * 0.000005,
    lng: 7.75,
    at: accepted + i * 10000,
    routeDeviationMeters: deviation,
  }));
describe("Approche — preuve GPS continue", () => {
  it("A12 sous cinq minutes pas d’immobilité", () =>
    expect(approachAnomaly(ride(), samples(290000), accepted + 290000)).toBeNull());
  it("exactement cinq minutes pas supérieur à cinq", () =>
    expect(approachAnomaly(ride(), samples(300000), accepted + 300000)).toBeNull());
  it("A13 plus de cinq minutes prouve l’immobilité", () =>
    expect(approachAnomaly(ride(), samples(310000), accepted + 310000)?.reason).toBe(
      "driver_immobile",
    ));
  it("A14 perte GPS ne prouve rien", () =>
    expect(approachAnomaly(ride(), samples(100000), accepted + 400000)).toBeNull());
  it("trou de GPS rompt les cinq minutes", () =>
    expect(
      approachAnomaly(
        ride(),
        [...samples(100000), ...samples(310000).filter((p) => p.at >= accepted + 200000)],
        accepted + 310000,
      ),
    ).toBeNull());
  it("A15 attente après arrivée n’est pas anomalie", () =>
    expect(
      approachAnomaly(ride({ status: "arrived" }), samples(310000), accepted + 310000),
    ).toBeNull());
  it("seuil choisi 500 m exactement pas dépassement", () =>
    expect(approachAnomaly(ride(), samples(180000, 500), accepted + 180000)).toBeNull());
  it("500 m dépassés pendant trois minutes détectés", () =>
    expect(approachAnomaly(ride(), samples(180000, 501), accepted + 180000)?.reason).toBe(
      "driver_route_deviation",
    ));
  it("écart à 2 min 50 s pas assez durable", () =>
    expect(approachAnomaly(ride(), samples(170000, 501), accepted + 170000)).toBeNull());
  it("retour à l’itinéraire rompt la preuve de détour", () =>
    expect(
      approachAnomaly(
        ride(),
        samples(180000, 501).map((p, i) => ({ ...p, routeDeviationMeters: i === 8 ? 0 : 501 })),
        accepted + 180000,
      ),
    ).toBeNull());
  it("A10/A11 éloignement de plus de 200 m après sept minutes détecté sans annuler", () => {
    const points = samples(420000).map((p, i) => ({ ...p, lat: 48.59 + i * 0.0001 }));
    expect(approachAnomaly(ride(), points, accepted + 420000)?.reason).toBe("driver_away");
  });
  it("distance à la route n’est pas une distance au point de départ", () =>
    expect(
      roadDeviationMeters(
        { lat: 48.58, lng: 7.75 },
        {
          coordinates: [
            [7.74, 48.58],
            [7.76, 48.58],
          ],
        },
      ),
    ).toBe(0));
});
describe("Attente, absence et paiement préalable", () => {
  it("C30 deux minutes gratuites", () =>
    expect(pickupWaiting(new Date(accepted).toISOString(), accepted + 120000, 72).cents).toBe(0));
  it("C31 cinq minutes Go = 3,60 €", () =>
    expect(pickupWaiting(new Date(accepted).toISOString(), accepted + 420000, 72).cents).toBe(360));
  it.each(["comfort", "xl"])("%s cinq minutes = 4,90 €", (category) =>
    expect(
      pickupWaiting(
        new Date(accepted).toISOString(),
        accepted + 420000,
        waitingRate(category, category),
      ).cents,
    ).toBe(490),
  );
  it("Pet suit la gamme du véhicule", () => expect(waitingRate("pet", "comfort")).toBe(98));
  it("C32 absence à 6:59 interdite", () =>
    expect(() =>
      cancellationDecision(ride({ status: "arrived" }), {
        now: accepted + 419000,
        actor: "driver",
        reason: "no_show",
      }),
    ).toThrow());
  it("C33 absence à 7:00 autorisée", () =>
    expect(
      cancellationDecision(ride({ status: "arrived" }), {
        now: accepted + 420000,
        actor: "driver",
        reason: "no_show",
      }).amountCents,
    ).toBe(2000));
  it("C34 9,99 km conserve 7,27 €", () =>
    expect(
      cancellationDecision(ride({ status: "arrived", route: { distanceMeters: 9990 } }), {
        now: accepted + 420000,
        actor: "driver",
        reason: "no_show",
      }).amountCents,
    ).toBe(727));
  it("C35 10 km exactement = 50 %", () =>
    expect(
      cancellationDecision(ride({ status: "arrived", route: { distanceMeters: 10000 } }), {
        now: accepted + 420000,
        actor: "driver",
        reason: "no_show",
      }).amountCents,
    ).toBe(2000));
  it("C38 100 € = 50 € sans plafond", () =>
    expect(
      cancellationDecision(
        ride({ status: "arrived", fare: { total: 100, platformCommission: 10 } }),
        { now: accepted + 420000, actor: "driver", reason: "no_show" },
      ).amountCents,
    ).toBe(5000));
  it("C39 commission Gold 5 % conservée", () =>
    expect(
      cancellationDecision(
        ride({ status: "arrived", fare: { total: 40, platformCommission: 5 } }),
        { now: accepted + 420000, actor: "driver", reason: "no_show" },
      ).driverCents,
    ).toBe(1900));
  it("C41 espèces coût plateforme = gain chauffeur, pas faux encaissement", () =>
    expect(
      cancellationDecision(ride({ status: "arrived", payment: { method: "cash" } }), {
        now: accepted + 420000,
        actor: "driver",
        reason: "no_show",
      }).platformCostCents,
    ).toBe(1800));
  it.each([9990, 0])("D45 espèces %i m n’autorise pas paiement préalable", (meters) =>
    expect(
      advanceCashAllowed(
        ride({ status: "arrived", payment: { method: "cash" }, route: { distanceMeters: meters } }),
      ),
    ).toBe(false),
  );
  it("D46 espèces 10 km arrivé autorisé", () =>
    expect(
      advanceCashAllowed(
        ride({ status: "arrived", payment: { method: "cash" }, route: { distanceMeters: 10000 } }),
      ),
    ).toBe(true));
  it("D48 carte exclue", () => expect(advanceCashAllowed(ride({ status: "arrived" }))).toBe(false));
  it("D49 pas encore arrivé exclu", () =>
    expect(advanceCashAllowed(ride({ payment: { method: "cash" } }))).toBe(false));
  it("D52 déjà démarré exclu", () =>
    expect(advanceCashAllowed(ride({ status: "in_progress", payment: { method: "cash" } }))).toBe(
      false,
    ));
  it("D54 tentative directe avec faux motif refusée", () =>
    expect(() =>
      cancellationDecision(ride(), { now: accepted, actor: "driver", reason: "advance_refused" }),
    ).toThrow());
});
describe("Compensation et deux statistiques indépendantes", () => {
  const comp = { id: "comp", excluded_driver_id: "driver" };
  it("B23 10 % cumulés avec prix déjà réduit 39 € = 35,10 €", () =>
    expect(compensationFare({ total: 39, driverEarnings: 36, platformFee: 4 }, comp).total).toBe(
      35.1,
    ));
  it("remise ne réduit pas le gain chauffeur existant", () =>
    expect(compensationFare({ total: 40, driverEarnings: 36 }, comp).driverEarnings).toBe(36));
  it("Gold calcule 5 % sur base originale pas prix remisé", () =>
    expect(
      waiveGoldCommission(compensationFare({ total: 40, driverEarnings: 36 }, comp)).driverEarnings,
    ).toBe(38));
  it("B27 exclusion temporaire disparaît sur course sans compensation", () =>
    expect(compensationDriverAllowed(ride(), "driver")).toBe(true));
  it("B25 chauffeur responsable exclu", () =>
    expect(
      compensationDriverAllowed({ fare: compensationFare({ total: 40 }, comp) }, "driver"),
    ).toBe(false));
  const fact = {
    accepted_at: "a",
    arrived_at: "b",
    cancelled_at: "c",
    cancellation_actor: "rider",
    potential_commission_cents: 500,
  };
  it("E55 4,99 € ne compte pas", () =>
    expect(commissionEventEligible({ ...fact, potential_commission_cents: 499 })).toBe(false));
  it("E56 5 € compte", () => expect(commissionEventEligible(fact)).toBe(true));
  it("E58 avant arrivée ne compte pas", () =>
    expect(commissionEventEligible({ ...fact, arrived_at: null })).toBe(false));
  it("E60 annulation chauffeur ne compte pas dans commissions", () =>
    expect(commissionEventEligible({ ...fact, cancellation_actor: "driver" })).toBe(false));
  it("F74 annulation chauffeur compte dans espèces", () =>
    expect(
      cashCancellationEligible({ ...fact, payment_method: "cash", cancellation_actor: "driver" }),
    ).toBe(true));
  it("F77 carte exclue du ratio espèces", () =>
    expect(cashCancellationEligible({ ...fact, payment_method: "card" })).toBe(false));
  it("F78 99 courses ne suffit pas", () => expect(cashWarningEligible(99, 50, 6)).toBe(false));
  it("F79/F80 100 mixtes et 12 % espèces avertit", () =>
    expect(cashWarningEligible(100, 50, 6)).toBe(true));
  it("F81 9 % n’avertit pas", () => expect(cashWarningEligible(100, 100, 9)).toBe(false));
  it("F82 exactement 10 % n’avertit pas", () =>
    expect(cashWarningEligible(100, 100, 10)).toBe(false));
  it("F83 plus de 10 % avertit", () => expect(cashWarningEligible(100, 100, 11)).toBe(true));
  it("F84 cumul de 300 courses et 30 annulations reste 10 %", () =>
    expect(cashWarningEligible(300, 300, 30)).toBe(false));
  it("F86 nouveaux trajets baissent le taux", () =>
    expect(cashWarningEligible(120, 120, 11)).toBe(false));
  it("F87 zéro dénominateur pas de division", () =>
    expect(cashWarningEligible(100, 0, 0)).toBe(false));
  it("F89 tests exclus", () =>
    expect(cashCancellationEligible({ ...fact, payment_method: "cash", is_test: true })).toBe(
      false,
    ));
  it.each(["priority", "nearest", "broadcast", "private", "destination"])(
    "B25/G102 exclusion effective en phase %s",
    (phase) => {
      const driver = {
        user_id: "driver",
        vehicle_class: "economy",
        accepts_classes: [],
        location: { lat: 48.58, lng: 7.75 },
        is_priority: true,
        gold_active: true,
      };
      const current = {
        ...ride(),
        status: "searching",
        vehicle_type: "economy",
        declined: [],
        fare: compensationFare({ total: 40, driverEarnings: 36 }, comp),
        dispatch_phase: phase,
        offer_driver_id: "driver",
        offer_expires_at: new Date(accepted + 45000).toISOString(),
      };
      expect(availableFor(current, [driver])).toHaveLength(0);
      expect(canSeeOffer(current, driver, accepted, [driver])).toBe(false);
    },
  );
});

it("attente sur course compensée conserve la commission sur la base non remisée", () => {
  const fare = addPickupWaiting(
    {
      total: 36,
      platformCommission: 10,
      pickupWaitingRate: 72,
      compensation: { originalTotal: 40, amount: 4 },
    },
    new Date(accepted).toISOString(),
    new Date(accepted + 420000).toISOString(),
  );
  expect(fare.total).toBe(39.6);
  expect(fare.platformFee).toBe(4.36);
  expect(fare.driverEarnings).toBe(39.24);
});

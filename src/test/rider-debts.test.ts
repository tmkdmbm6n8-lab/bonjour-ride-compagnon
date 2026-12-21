import { describe, it, expect } from "vitest";
import { debtDueCents, debtSummary, repaymentProblem, supplementOutcome } from "@/lib/rider-debts";
import { pickupWaiting, waitingRate } from "@/lib/ride-waiting";

const t0 = Date.parse("2026-12-10T12:00:00Z");
const iso = new Date(t0).toISOString();
const debt = (o = {}) => ({ id: "d1", status: "open", advanced_cents: 300, regularization_fee_cents: null, repaid_cents: 0, ...o });

describe("Frais d’attente plafonnés", () => {
  it("Go plafonné à 3,60 € après cinq minutes payantes", () => expect(pickupWaiting(iso, t0 + 20 * 60000, 72).cents).toBe(360));
  it("Comfort et XL plafonnés à 4,90 €", () => {
    expect(pickupWaiting(iso, t0 + 20 * 60000, waitingRate("comfort", "comfort")).cents).toBe(490);
    expect(pickupWaiting(iso, t0 + 20 * 60000, waitingRate("xl", "xl")).cents).toBe(490);
  });
  it("le compteur continue au-delà du plafond", () => expect(pickupWaiting(iso, t0 + 20 * 60000, 72).seconds).toBe(1200));
  it("calcul à la seconde : 2 min 30 s Go = 0,36 €", () => expect(pickupWaiting(iso, t0 + 150000, 72).cents).toBe(36));
});

describe("Dette passager", () => {
  it("3 € avancés + 0,30 € de frais réels = 3,30 €", () => {
    const s = debtSummary([debt({ regularization_fee_cents: 30 })]);
    expect(s).toMatchObject({ blocked: true, waitingCents: 300, feeCents: 30, totalCents: 330 });
  });
  it("des frais inconnus ne bloquent pas le remboursement du principal", () => expect(debtDueCents(debt())).toBe(300));
  it("une absence en espèces est comptée à part et bloque aussi", () => {
    const s = debtSummary([debt({}), debt({ id: "n", kind: "no_show", advanced_cents: 727 })]);
    expect(s).toMatchObject({ blocked: true, waitingCents: 300, noShowCents: 727, totalCents: 1027 });
  });
  it("un remboursement partiel maintient le blocage", () => expect(debtSummary([debt({ repaid_cents: 100 })]).blocked).toBe(true));
  it("dette soldée : réservation à nouveau possible", () => expect(debtSummary([debt({ repaid_cents: 300 })]).blocked).toBe(false));
  it("une dette contestée n’est pas exigible", () => expect(debtDueCents(debt({ status: "disputed" }))).toBe(0));
  it("paiement Stripe minimum 0,50 €", () => {
    expect(repaymentProblem(30)).toMatch(/minimum/);
    expect(repaymentProblem(300)).toBeNull();
    expect(repaymentProblem(0)).toMatch(/Aucun/);
  });
});

describe("Issue du supplément bancaire", () => {
  it("payé", () => expect(supplementOutcome({ status: "succeeded" })).toBe("paid"));
  it("refus de carte = avance possible", () => expect(supplementOutcome(undefined, { type: "StripeCardError" })).toBe("declined"));
  it("authentification requise hors session = refus", () => expect(supplementOutcome({ status: "requires_action" })).toBe("declined"));
  it("panne réseau = résultat incertain, jamais d’avance", () => expect(supplementOutcome(undefined, { type: "StripeConnectionError" })).toBe("unknown"));
  it("traitement en cours = incertain", () => expect(supplementOutcome({ status: "processing" })).toBe("unknown"));
});

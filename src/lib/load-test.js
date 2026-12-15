// Load-test accounts live in a world of their own: their rides are test rides (no money, no stats,
// no archive) dispatched only among load-test drivers, and real rides never reach those drivers.
// Pure rules, unit-tested; the account list itself is the service-role table load_test_accounts.
export const LOAD_TEST_DOMAIN = "@test.strasdrive.fr";

/** Cheap first filter on the verified session e-mail; the account table confirms it. */
export function isLoadTestEmail(email) {
  return typeof email === "string" && email.trim().toLowerCase().endsWith(LOAD_TEST_DOMAIN);
}

export function isLoadTestRide(ride) {
  return ride?.load_test === true;
}

/** Drivers of the same world as the ride or caller: load-test with load-test, real with real. */
export function sameWorld(loadTest, drivers) {
  const wanted = loadTest === true;
  return (drivers || []).filter((driver) => (driver?.load_test === true) === wanted);
}

/** Card shown to load-test riders instead of a real saved card. */
export const LOAD_TEST_CARD = {
  id: "load-test-card",
  brand: "visa",
  last4: "4242",
  exp_month: 12,
  exp_year: 2099,
  is_default: true,
  simulated: true,
};

/** Simulated card payment: no bank reference, so no later capture, release or refund is ever attempted. */
export const LOAD_TEST_CARD_PAYMENT = { method: "card", status: "simulated", brand: "visa", last4: "4242" };

/** Message when a load-test account reaches something that would touch real money or real users, else null. */
export function loadTestBlocked(path, method = "GET") {
  const p = String(path || "");
  if (p.startsWith("/api/rider/cards") && !(p === "/api/rider/cards" && method === "GET"))
    return "Compte de test : le paiement par carte est simulé, aucune carte à enregistrer.";
  if (["/api/wallet/checkout", "/api/rides/card-checkout", "/api/rides/card-confirm", "/api/riders/me/debts/checkout"].includes(p))
    return "Compte de test : le paiement par carte est simulé, commandez directement.";
  if (p === "/api/riders/me/scheduled-requests" && method !== "GET")
    return "Compte de test : les réservations à l’avance sont réservées aux vrais comptes.";
  if (p === "/api/drivers/me/advance-reservations/accept")
    return "Compte de test : les réservations à l’avance sont réservées aux vrais comptes.";
  return null;
}

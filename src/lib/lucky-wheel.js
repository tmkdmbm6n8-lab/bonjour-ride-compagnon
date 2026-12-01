// Roue de la chance : règles pures (sans base de données), testées dans src/test/lucky-wheel.test.ts.
export const LUCKY_DEFAULTS = Object.freeze({
  enabled: false, dailyBudget: 50, monthlyBudget: 500, maxFare: 30, blockHours: 24,
  afterWinMode: "cooldown", afterWinHours: 168, minCompletedRides: 0,
});
export const AFTER_WIN_MODES = ["immediate", "cooldown", "never"];
const HOUR = 3600000;
const ENDED_BAD = ["cancelled", "no_drivers"];

const num = (v, d, min, max) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };

export function settingsFromRow(row = {}) {
  return {
    enabled: row?.enabled === true,
    testForceWin: row?.test_force_win === true,
    testResetAt: row?.test_reset_at || null,
    dailyBudget: num(row?.daily_budget, LUCKY_DEFAULTS.dailyBudget, 0, 100000),
    monthlyBudget: num(row?.monthly_budget, LUCKY_DEFAULTS.monthlyBudget, 0, 1000000),
    maxFare: num(row?.max_fare, LUCKY_DEFAULTS.maxFare, 0, 10000),
    blockHours: Math.round(num(row?.block_hours, LUCKY_DEFAULTS.blockHours, 0, 720)),
    afterWinMode: AFTER_WIN_MODES.includes(row?.after_win_mode) ? row.after_win_mode : LUCKY_DEFAULTS.afterWinMode,
    afterWinHours: Math.round(num(row?.after_win_hours, LUCKY_DEFAULTS.afterWinHours, 0, 8760)),
    minCompletedRides: Math.round(num(row?.min_completed_rides, LUCKY_DEFAULTS.minCompletedRides, 0, 1000)),
  };
}

/** Admin input → database columns (unknown keys ignored, values clamped). */
export function settingsPatch(input = {}) {
  const s = settingsFromRow({
    enabled: input.enabled, daily_budget: input.dailyBudget, monthly_budget: input.monthlyBudget,
    max_fare: input.maxFare, block_hours: input.blockHours, after_win_mode: input.afterWinMode,
    after_win_hours: input.afterWinHours, min_completed_rides: input.minCompletedRides,
  });
  return {
    enabled: s.enabled, daily_budget: s.dailyBudget, monthly_budget: s.monthlyBudget, max_fare: s.maxFare,
    block_hours: s.blockHours, after_win_mode: s.afterWinMode, after_win_hours: s.afterWinHours,
    min_completed_rides: s.minCompletedRides,
  };
}

/** Une case par euro TTC, arrondi à l'euro le plus proche (au moins 2 cases : jamais de gain garanti). */
export function wheelSegments(total) {
  return Math.max(2, Math.round(Number(total) || 0));
}

/** Tirage uniforme dans [0, n) à partir d'un générateur d'entiers 32 bits sûr (rejet pour éviter le biais modulo). */
export function uniformIndex(n, nextUint32) {
  const limit = Math.floor(0x100000000 / n) * n;
  for (let i = 0; i < 64; i += 1) {
    const x = nextUint32();
    if (x < limit) return x % n;
  }
  throw new Error("Générateur aléatoire indisponible");
}

export function secureUint32() {
  return globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
}

/**
 * Disponibilité du client :
 * - Jamais joué (compte vierge) : "available" immédiatement.
 * - Tirage lancé sans course (ou course annulée) : "blocked" pendant 24h.
 * - En cours de trajet : "in_ride".
 * - Course terminée : "available" immédiatement (ou délai post-gain).
 */
export function spinAvailability(last, ride, settings, now = Date.now()) {
  if (!last) return { state: "available", nextAt: null };
  const next = Date.parse(last.next_available_at);
  if (!last.ride_id) {
    if (now < next) return { state: last.won ? "won_pending" : "lost_pending", nextAt: last.next_available_at };
    return { state: "available", nextAt: null };
  }
  const status = ride?.status;
  if (status === "completed") {
    if (!last.won) return { state: "available", nextAt: null };
    if (settings.afterWinMode === "immediate") return { state: "available", nextAt: null };
    if (settings.afterWinMode === "never") return { state: "never", nextAt: null };
    const until = Date.parse(ride.completed_at || last.created_at) + settings.afterWinHours * HOUR;
    return now < until ? { state: "blocked", nextAt: new Date(until).toISOString() } : { state: "available", nextAt: null };
  }
  if (status && !ENDED_BAD.includes(status)) return { state: "in_ride", nextAt: null };
  // Course annulée ou abandonnée : blocage 24 h.
  return now < next ? { state: "blocked", nextAt: last.next_available_at } : { state: "available", nextAt: null };
}

const R = 6371000;
export function metersBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Le gain reste attaché au trajet et à la gamme tirés : pas de transfert vers une autre course. */
export function matchesSpin(spin, { vehicleType, pickup, dropoff }) {
  const ok = (p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng));
  if (!spin || !ok(pickup) || !ok(dropoff) || !ok(spin.pickup) || !ok(spin.dropoff)) return false;
  return spin.vehicle_type === vehicleType &&
    metersBetween(spin.pickup, pickup) <= 75 && metersBetween(spin.dropoff, dropoff) <= 75;
}

/** Le prix recalculé à la réservation ne peut pas dépasser le prix tiré. */
export function fareWithinSpin(spin, total) {
  return Number(total) <= Number(spin.fare_total) * 1.1 + 0.5;
}

export function spinEligibility({ settings, fareTotal, completedRides, availability }) {
  if (!settings.enabled) return "La roue de la chance est indisponible.";
  if (availability.state !== "available") return "Vous avez déjà participé.";
  if (settings.minCompletedRides > 0 && completedRides < settings.minCompletedRides) {
    return "La roue s’ouvre après votre première course terminée.";
  }
  if (!(Number(fareTotal) > 0) || Number(fareTotal) > settings.maxFare) return "Cette course n’est pas éligible à la roue.";
  return null;
}

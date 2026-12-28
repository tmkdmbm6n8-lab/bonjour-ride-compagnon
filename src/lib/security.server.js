import { newSupportThread } from "./vtc-support.js";
import { haversineDistance } from "./utils/geo.js";
import { sanitizeSecuritySettings } from "./security-config.js";

export async function getSecuritySettings(admin) {
  const { data, error } = await admin
    .from("pricing_rules")
    .select("rule")
    .eq("vehicle_type", "security_settings")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return sanitizeSecuritySettings(data?.rule);
}

export function plausibleDriverLocation(previous, next, now = Date.now()) {
  const observedAt = Date.parse(previous?.observedAt);
  if (
    !Number.isFinite(observedAt) ||
    !Number.isFinite(previous?.lat) ||
    !Number.isFinite(previous?.lng)
  )
    return true;
  const distance = haversineDistance(previous.lat, previous.lng, next.lat, next.lng);
  // 500 m toujours admis : après une coupure de réseau, plusieurs positions arrivent d'un coup au serveur.
  return distance <= Math.max(0.5, (Math.max(0, now - observedAt) / 3600000) * 200);
}

/**
 * Nouvelle position d'un chauffeur : acceptée, ou refusée comme saut GPS. La position donnée au passage en ligne peut
 * être ancienne (téléphone) : la première vraie position la remplace sans contrôle. Un refus n'enferme jamais un
 * chauffeur honnête : trois positions cohérentes entre elles pendant 20 s font foi.
 */
export function checkDriverFix(previous, next, now = Date.now()) {
  if (previous?.unconfirmed || plausibleDriverLocation(previous, next, now)) return { ok: true };
  const old = previous.suspect;
  const coherent = old && now - old.last <= 180000
    && plausibleDriverLocation({ lat: old.lat, lng: old.lng, observedAt: new Date(old.last).toISOString() }, next, now);
  const suspect = { lat: next.lat, lng: next.lng, since: coherent ? old.since : now, last: now, count: coherent ? old.count + 1 : 1 };
  return suspect.count >= 3 && now - suspect.since >= 20000 ? { ok: true, recovered: true } : { ok: false, suspect };
}

const SHOWN_FIX_MS = 2 * 60 * 1000;
/** Position assez récente et confirmée pour être montrée au client ou servir à calculer une arrivée. */
export function currentFix(location, now = Date.now()) {
  return Boolean(location && !location.unconfirmed && now - Date.parse(location.observedAt || "") <= SHOWN_FIX_MS);
}

export function cashRideAllowed(ride, balance, settings, exempt = false) {
  if (ride.payment?.method !== "cash" || !settings.enabled) return true;
  if (!settings.cashDebtLimit) return true;
  // Exception admin (drivers.cash_debt_exempt) : la limite de dette espèces ne s'applique pas.
  if (exempt === true) return true;

  if (balance == null || !Number.isFinite(Number(balance))) return false;
  const balanceCents = Math.round(Number(balance) * 100);
  // La commission de cette course ne bloque jamais son attribution par anticipation.
  return balanceCents > -2000;
}

const DISPOSABLE_DOMAINS = new Set([
  "yopmail.com",
  "tempmail.com",
  "guerrillamail.com",
  "10minutemail.com",
  "mailinator.com",
  "throwawaymail.com",
  "dispostable.com",
  "trashmail.com",
]);

export function hasDisposableEmail(email) {
  const domain = String(email || "")
    .trim()
    .toLowerCase()
    .split("@")
    .at(-1);
  return DISPOSABLE_DOMAINS.has(domain);
}

export async function warnCashDebt(admin, ride, profile, email) {
  if (!email || Number(profile.balance) <= -10) return;
  const { financialSafety } = await getSecuritySettings(admin);
  if (!financialSafety.enabled || !financialSafety.preventiveCashAlert) return;

  const { data: updated, error: readError } = await admin
    .from("profiles")
    .select("balance")
    .eq("id", ride.driver_id)
    .single();
  if (readError) throw new Error(readError.message);
  if (Number(updated.balance) > -10) return;

  const message = newSupportThread(
    ride.driver_id,
    "Redevance des courses en espèces",
    "Votre redevance a atteint 10 €. Vous pouvez régulariser votre solde depuis votre portefeuille.",
  );
  message.messages[0].from = "admin";
  const { error } = await admin.from("contact_messages").upsert(
    {
      id: ride.id,
      name: profile.name || "Chauffeur",
      email: email.toLowerCase(),
      topic: "driver_conversation",
      message: JSON.stringify(message),
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw new Error(error.message);
}

export function stationaryBeforePickup(ride, current, now = Date.now()) {
  const start = ride.fare?.securityPickupOrigin;
  const accepted = Date.parse(ride.accepted_at);
  const lastFix = Date.parse(current?.observedAt);
  if (!start || !Number.isFinite(accepted) || !Number.isFinite(lastFix) || now - accepted < 180000)
    return false;
  const observed = ride.fare?.approachTracking;
  if (!observed || now - observed.at > 30000 || lastFix < accepted) return false;
  return (
    observed.meters < 60 && haversineDistance(start.lat, start.lng, current.lat, current.lng) < 0.06
  );
}

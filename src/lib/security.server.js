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
  return distance <= Math.max(0.05, (Math.max(0, now - observedAt) / 3600000) * 200);
}

export function cashRideAllowed(ride, balance, settings) {
  if (ride.payment?.method !== "cash" || !settings.enabled) return true;
  const total = Number(ride.fare?.total);
  if (settings.cashFareCap && (!Number.isFinite(total) || Math.round(total * 100) > 3000))
    return false;
  if (!settings.cashDebtLimit) return true;

  const fee = Number(ride.fare?.platformFee);
  if (balance == null || !Number.isFinite(Number(balance)) || !Number.isFinite(fee)) return false;
  const balanceCents = Math.round(Number(balance) * 100);
  return balanceCents > -2000 && balanceCents - Math.round(fee * 100) >= -2000;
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

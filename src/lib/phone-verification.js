/** French mobile SMS verification, shared by signup and profile changes. */
export function normalizePhone(value) {
  let phone = String(value || '').replace(/[\s().-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (/^0[67]\d{8}$/.test(phone)) phone = '+33' + phone.slice(1);
  if (!/^\+33[67]\d{8}$/.test(phone)) throw new Error('Indiquez un numéro mobile français valide (06 ou 07).');
  return phone;
}
/** Codes SMS en pause (décidé le 30/12/2026) : remettre true pour les redemander partout, app et site. */
export const PHONE_SMS_ENABLED = false;
/** Numéro gardé sans code SMS : un mobile français, ou un numéro étranger complet avec son indicatif. */
export function contactPhone(value) {
  const phone = String(value || '').replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (/^\+(?!33)[1-9]\d{7,14}$/.test(phone)) return phone;
  return normalizePhone(value);
}
export function phoneNeedsProof(previous, next) {
  if (String(previous || '') === String(next || '')) return false;
  try { return normalizePhone(previous) !== normalizePhone(next); } catch { return true; }
}
export function phoneAccessAllowed(profile, path, sms = PHONE_SMS_ENABLED) {
  if (!sms || !profile?.phone_verification_required) return true;
  return /^\/api\/users\/me(?:\?|$|\/live$|\/phone(?:\/|$)|\/deletion-request$)/.test(path) || path === '/api/app-logs' || path.startsWith('/api/support');
}

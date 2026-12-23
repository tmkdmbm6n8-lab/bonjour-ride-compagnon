/** French mobile SMS verification, shared by signup and profile changes. */
export function normalizePhone(value) {
  let phone = String(value || '').replace(/[\s().-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (/^0[67]\d{8}$/.test(phone)) phone = '+33' + phone.slice(1);
  if (!/^\+33[67]\d{8}$/.test(phone)) throw new Error('Indiquez un numéro mobile français valide (06 ou 07).');
  return phone;
}
export function phoneNeedsProof(previous, next) {
  if (String(previous || '') === String(next || '')) return false;
  try { return normalizePhone(previous) !== normalizePhone(next); } catch { return true; }
}
export function phoneAccessAllowed(profile, path) {
  if (!profile?.phone_verification_required) return true;
  return /^\/api\/users\/me(?:\?|$|\/live$|\/phone(?:\/|$)|\/deletion-request$)/.test(path) || path === '/api/app-logs' || path.startsWith('/api/support');
}

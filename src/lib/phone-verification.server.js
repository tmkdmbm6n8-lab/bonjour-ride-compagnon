import { PHONE_SMS_ENABLED, contactPhone, normalizePhone } from './phone-verification';
import { createHmac } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function smsHash(text) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
}
function result(response) { if (response.error) throw new Error('La vérification est momentanément indisponible.'); return response.data; }
function identity(scope, email, uid) {
  if (scope === 'change') { if (!uid) throw new Error('Reconnectez-vous.'); return uid; }
  const address = String(email || '').trim().toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(address) || address.length > 254) throw new Error('Indiquez une adresse e-mail valide.');
  return address;
}
export async function sendPhoneCode(admin, { scope, email, phone, uid = null, requester }) {
  const subject = identity(scope, email, uid), normalized = normalizePhone(phone);
  const key = process.env['GATEWAYAPI_API_KEY'], lovable = process.env['LOVABLE_API_KEY'];
  if (!key || !lovable) throw new Error('Le service SMS n’est pas encore disponible.');
  const id = crypto.randomUUID();
  // Rejection sampling avoids modulo bias in six-digit codes.
  let random;
  do { random = crypto.getRandomValues(new Uint32Array(1))[0]; } while (random >= 4294000000);
  const code = String(random % 1000000).padStart(6, '0');
  const requesterHash = createHmac('sha256', key).update(String(requester || 'unknown')).digest('hex');
  const reserved = result(await admin.rpc('reserve_phone_sms', { p_id: id, p_scope: scope, p_subject: subject, p_phone: normalized, p_code_hash: await smsHash(id + ':' + code), p_requester: requesterHash }));
  if (reserved.error) throw new Error(reserved.error);
  let delivered = false;
  try {
    const response = await fetch('https://connector-gateway.lovable.dev/gatewayapi/mobile/single', {
      method: 'POST', headers: { Authorization: `Bearer ${lovable}`, 'X-Connection-Api-Key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: 'StrasDrive', recipient: Number(normalized.slice(1)), message: `StrasDrive - Code de confirmation : ${code}`, reference: id, expiration: 'PT10M' }),
    });
    const text = await response.text();
    if (!response.ok) { console.error('GatewayAPI SMS failure', response.status); throw new Error('Le SMS n’a pas pu être envoyé. Réessayez dans une minute.'); }
    const body = text ? JSON.parse(text) : {};
    if (body.error || body.errors || body.success === false) throw new Error('Le SMS n’a pas pu être envoyé.');
    delivered = true;
    result(await admin.from('phone_verifications').update({ sent: true }).eq('id', id).is('consumed_at', null));
    return { id, phone: normalized, expiresIn: 600, retryAfter: 60 };
  } catch (error) {
    if (!delivered) await admin.from('phone_verifications').update({ consumed_at: new Date().toISOString() }).eq('id', id);
    throw error instanceof Error && error.message.startsWith('Le SMS') ? error : new Error('Le service SMS est momentanément indisponible. Réessayez dans une minute.');
  }
}
export async function verifyPhoneCode(admin, { scope, email, uid = null, id, code }) {
  if (!uuid.test(String(id)) || !/^\d{6}$/.test(String(code))) throw new Error('Saisissez les six chiffres du code SMS.');
  const checked = result(await admin.rpc('check_phone_sms', { p_id: id, p_scope: scope, p_subject: identity(scope, email, uid), p_code_hash: await smsHash(id + ':' + code) }));
  if (checked.error) throw new Error(checked.error);
  return { ok: true, id, phone: checked.phone };
}
/** Un numéro vérifié ne sert qu’à un seul compte. Contrôlé après le code : on ne révèle rien à quelqu’un qui n’a pas ce téléphone. */
async function assertPhoneFree(admin, phone, uid) {
  const local = '0' + phone.slice(3);
  let query = admin.from('profiles').select('id').in('phone', [phone, local]).not('phone_verified_at', 'is', null);
  if (uid) query = query.neq('id', uid);
  if (result(await query.limit(1)).length) throw new Error('Ce numéro est déjà utilisé par un autre compte. Connectez-vous à ce compte ou écrivez à l’assistance.');
}
export async function signupPhoneProof(admin, { phoneVerificationId, phone, email }, sms = PHONE_SMS_ENABLED) {
  if (!sms) return { phone: contactPhone(phone) };
  if (!uuid.test(String(phoneVerificationId))) throw new Error('Validez votre numéro de téléphone par SMS.');
  const normalized = normalizePhone(phone);
  const proof = result(await admin.from('phone_verifications').select('phone,verified_at,expires_at,consumed_at').eq('id', phoneVerificationId).eq('scope', 'signup').eq('subject', identity('signup', email)).maybeSingle());
  if (!proof?.verified_at || proof.consumed_at || Date.parse(proof.expires_at) <= Date.now() || proof.phone !== normalized) throw new Error('Validez votre numéro de téléphone par SMS.');
  await assertPhoneFree(admin, normalized);
  return { phoneVerificationId, verifiedPhone: normalized };
}
export async function applyPhoneProof(admin, uid, id, phone) {
  if (!uuid.test(String(id))) throw new Error('Vérifiez le nouveau numéro par SMS avant de l’enregistrer.');
  await assertPhoneFree(admin, normalizePhone(phone), uid);
  const applied = await admin.rpc('apply_verified_phone', { p_user: uid, p_id: id, p_phone: normalizePhone(phone) });
  if (applied.error) throw new Error('Vérifiez le nouveau numéro par SMS avant de l’enregistrer.');
  return applied.data;
}

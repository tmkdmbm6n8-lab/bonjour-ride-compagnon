import { createStripeClient } from './stripe.server';
import type { StripeEnv } from './stripe.server';
import { paymentPublicKeys } from './payment-public-keys';

export async function paymentEnvironment(): Promise<StripeEnv> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const { data, error } = await supabaseAdmin.from('payment_environment_settings').select('environment').eq('id', 1).single();
  if (error || (data.environment !== 'live' && data.environment !== 'sandbox')) throw new Error('Mode de paiement indisponible');
  return data.environment;
}
export async function paymentConfiguration() {
  const environment = await paymentEnvironment();
  return { environment, publicKey: paymentPublicKeys[environment] };
}
// Durable leases serialize switches with financial requests, including requests on other server instances.
// A crashed request leaves a lease: fail closed rather than switching under an uncertain bank operation.
export async function withPaymentLease<T>(run: () => Promise<T>): Promise<T> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const lease = await supabaseAdmin.rpc('acquire_payment_environment');
  if (lease.error || !lease.data) throw new Error('Paiement temporairement indisponible');
  try { return await run(); }
  finally {
    const released = await supabaseAdmin.from('payment_environment_leases').delete().eq('id', lease.data);
    if (released.error) console.error('Libération du verrou de paiement impossible');
  }
}
export async function changePaymentEnvironment(db: any, uid: string, body: any) {
  if (!['sandbox', 'live'].includes(body.environment) || !['sandbox', 'live'].includes(body.expected) || body.confirm !== true) throw new Error('Confirmez le changement de mode de paiement');
  // Read-only bank readiness check. No charge, refund or transfer is created by a switch.
  const stripe = createStripeClient(body.environment);
  const account = await stripe.accounts.retrieve(body.environment === 'live' ? 'acct_1Uc2d6EiYy6EjKGD' : 'acct_1Ubj5iEzFeTkKEZp');
  if (body.environment === 'live' && !account.charges_enabled) throw new Error('Stripe n’autorise pas encore les paiements réels');
  const result = await db.rpc('set_payment_environment', { _environment: body.environment, _admin: uid, _expected: body.expected });
  if (result.error) throw new Error(result.error.message);
  return paymentConfiguration();
}

export async function trackedCheckout(db: any, stripe: any, params: any) {
  const id = crypto.randomUUID();
  const environment = await paymentEnvironment();
  const saved = await db.from('payment_checkout_operations').insert({ id, user_id: params.client_reference_id, environment });
  if (saved.error) throw new Error('Le suivi du paiement est indisponible : aucun paiement lancé');
  const session = await stripe.checkout.sessions.create({ ...params, metadata: { ...params.metadata, paymentOperationId: id } }, { idempotencyKey: `checkout-operation:${id}` });
  const linked = await db.from('payment_checkout_operations').update({ session_id: session.id }).eq('id', id).select('id');
  if (linked.error || linked.data?.length !== 1) throw new Error('Page de paiement créée mais non enregistrée : examen requis');
  return session;
}
// Call only after an authenticated Stripe read or signed webhook, and successful wallet/debt credit.
export async function finishTrackedCheckout(db: any, session: any, status: 'completed' | 'expired') {
  const id = session.metadata?.paymentOperationId;
  if (!id) return; // Legacy sessions preserve their existing settlement path.
  if (status === 'expired' ? session.status !== 'expired' : session.payment_status !== 'paid') throw new Error('État bancaire non confirmé');
  const saved = await db.from('payment_checkout_operations').update({ status }).eq('id', id).eq('session_id', session.id).eq('environment', session.livemode ? 'live' : 'sandbox');
  if (saved.error) throw new Error('Suivi du paiement à réconcilier');
}

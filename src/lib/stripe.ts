import { loadStripe } from '@stripe/stripe-js';
import type { Stripe } from '@stripe/stripe-js';
import { getPaymentConfiguration } from './payment-mode.functions';

export async function getStripe(): Promise<Stripe | null> {
  const config = await getPaymentConfiguration();
  if ('error' in config) throw new Error(config.error);
  return loadStripe(config.publicKey);
}
export async function getStripeEnvironment() {
  const config = await getPaymentConfiguration();
  if ('error' in config) throw new Error(config.error);
  return config.environment;
}

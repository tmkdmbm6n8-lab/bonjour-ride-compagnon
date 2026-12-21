import { createServerFn } from '@tanstack/react-start';
export const getPaymentConfiguration = createServerFn({ method: 'GET' }).handler(async () => {
  try {
    const { paymentConfiguration } = await import('./payment-mode.server');
    return await paymentConfiguration();
  } catch { return { error: 'Mode de paiement indisponible' }; }
});

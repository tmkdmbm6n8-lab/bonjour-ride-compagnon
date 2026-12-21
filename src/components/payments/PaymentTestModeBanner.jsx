import { useEffect, useState } from 'react';
import { getStripeEnvironment } from '@/lib/stripe';
export default function PaymentTestModeBanner() {
  const [mode, setMode] = useState(null);
  useEffect(() => { getStripeEnvironment().then(setMode).catch(() => setMode('unavailable')); }, []);
  if (mode === 'sandbox') return <div className="pay-banner">Mode test : aucun argent réel n’est débité. Courses réservées aux comptes de test.</div>;
  if (mode === 'unavailable') return <div className="pay-banner pay-banner-danger">Le mode de paiement est temporairement indisponible.</div>;
  return null;
}

import { useState } from 'react';
import { useSession, signOut } from '@/lib/archive-auth';
import { apiFetch } from '@/lib/archive-fetch';
import PhoneVerification from './PhoneVerification';
export default function PhoneSetup({ children }) {
  const { data, update } = useSession();
  const [phone, setPhone] = useState(''), [error, setError] = useState('');
  if (!data?.user?.phone_verification_required) return children;
  async function finish(proof) {
    try {
      const response = await apiFetch('/api/users/me', { method: 'PATCH', body: JSON.stringify({ phone: proof.phone, phoneVerificationId: proof.id }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      await update();
    } catch (e) { setError(e.message || 'Réessayez.'); }
  }
  return <div className="auth-page brand-theme"><div className="auth-card"><h1>Vérifiez votre téléphone</h1><p className="muted mt-3">Pour terminer votre inscription, confirmez votre numéro par SMS.</p><label className="field mt-4">Téléphone<input className="input" type="tel" autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} /></label><PhoneVerification phone={phone} onVerified={finish} />{error && <p role="alert">{error}</p>}<button className="btn btn-ghost mt-4" onClick={() => signOut({ callbackUrl: '/login' })}>Se déconnecter</button></div></div>;
}

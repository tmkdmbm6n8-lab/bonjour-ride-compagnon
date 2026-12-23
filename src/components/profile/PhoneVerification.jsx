import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/archive-fetch';

/** Proof is bound to the number AND signup email; editing either discards it. */
export default function PhoneVerification({ phone, email = '', signup = false, onVerified, onReset }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const identity = useRef(''); identity.current = phone + '|' + email;
  const [challenge, setChallenge] = useState(null), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [verified, setVerified] = useState(false), [until, setUntil] = useState(0);
  const [now, setNow] = useState(0);
  useEffect(() => { setChallenge(null); setCode(''); setVerified(false); setError(''); onReset?.(); }, [phone, email]);
  useEffect(() => { if (!until) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [until]);
  async function action(check) {
    setBusy(true); setError('');
    const submittedPhone = phone, submittedEmail = email;
    try {
      const res = await apiFetch(signup ? `/api/auth/phone/${check ? 'verify' : 'send'}` : `/api/users/me/phone/${check ? 'verify' : 'send'}`, { method: 'POST', body: JSON.stringify(check ? { id: challenge.id, code, ...(signup ? { email } : {}) } : { phone, ...(signup ? { email } : {}) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'La vérification a échoué.');
      if (identity.current !== submittedPhone + '|' + submittedEmail) return;
      if (check) { setVerified(true); onVerified({ id: data.id, phone: data.phone, originalPhone: submittedPhone }); }
      else { setChallenge(data); setCode(''); const time = Date.now(); setNow(time); setUntil(time + data.retryAfter * 1000); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  const remaining = Math.max(0, Math.ceil((until - now) / 1000));
  return <div className="flex-col gap-3 mt-3" data-testid={ready ? "phone-verification-ready" : undefined}>
    {verified ? <p className="small" role="status">Numéro vérifié par SMS.</p> : <>
      <button type="button" className="btn btn-secondary btn-sm" disabled={!ready || busy || !phone || (signup && !email) || remaining > 0} onClick={() => action(false)}>{remaining > 0 ? `Renvoyer dans ${remaining} s` : challenge ? 'Renvoyer le code SMS' : 'Envoyer le code SMS'}</button>
      {challenge && <><p className="tiny muted" role="status">Code envoyé. Valable 10 minutes.</p><label className="small">Code de sécurité SMS<input className="input mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></label><button type="button" className="btn btn-primary btn-sm" disabled={busy || code.length !== 6} onClick={() => action(true)}>Valider le numéro</button></>}
    </>}
    {error && <p className="small" role="alert">{error}</p>}
  </div>;
}

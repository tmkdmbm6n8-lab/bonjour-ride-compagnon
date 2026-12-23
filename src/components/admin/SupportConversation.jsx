import { useState } from 'react';
import { apiFetch } from '@/lib/archive-fetch';
import { parseSupportThread } from '@/lib/vtc-support';
/** Réponses toutes prêtes, à relire avant d'envoyer ; la personne reçoit une notification. */
const first = (name) => String(name || '').trim().split(/\s+/)[0];
const hello = (name) => `Bonjour${first(name) ? ` ${first(name)}` : ''},`;
const bye = 'Bonne route,\nL’équipe StrasDrive';
const READY = [
  ['Corrigé, remercier', (name) => `${hello(name)}\nMerci pour votre signalement : le problème est corrigé. Votre message nous a aidés à améliorer StrasDrive.\n${bye}`],
  ['Corrigé, app à mettre à jour', (name) => `${hello(name)}\nMerci pour votre signalement : le problème est corrigé. Mettez l’app à jour pour en profiter. Votre message nous a aidés à améliorer StrasDrive.\n${bye}`],
  ['C’est normal, expliquer', (name) => `${hello(name)}\nMerci pour votre message. Nous avons vérifié : c’est le fonctionnement normal. [Expliquez ici]\n${bye}`],
];
export default function SupportConversation({ row, onSent }) {
  const [text, setText] = useState(''), [closing, setClosing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const thread = parseSupportThread(row);
  async function send(event) {
    event.preventDefault(); if (busy || !text.trim()) return; if (text.includes('[Expliquez ici]')) { setError('Remplacez « [Expliquez ici] » par votre explication.'); return; } setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/admin/support/reply', { method: 'POST', body: JSON.stringify({ id: row.id || row._id, text, closing }) });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error || 'Envoi impossible');
      setText(''); setClosing(false); onSent?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <div className="admin-support-conversation"><h3 className="small mb-3">{thread.subject}</h3>{thread.escalated && row.status !== 'resolved' && <div className="admin-support-message" style={{ border: '1px solid #f59e0b' }}><strong>À traiter par vous : {thread.escalated.reason}</strong>{thread.escalated.summary && <p>Résumé : {thread.escalated.summary}</p>}{thread.escalated.advice && <p>Avis du bot : {thread.escalated.advice}</p>}</div>}{thread.messages.map((message) => <div key={message.id} className="admin-support-message"><strong>{message.bot ? 'Bot' : message.from === 'admin' ? 'Vous' : row.name}</strong><MessageText text={message.text} /><small>{new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(new Date(message.createdAt))}</small></div>)}<form onSubmit={send} className="flex-col gap-2 mt-3"><div className="flex wrap gap-2">{READY.map(([label, write]) => <button key={label} type="button" className="btn btn-secondary btn-sm" onClick={() => { setText(write(row.name)); setClosing(true); setError(''); }}>{label}</button>)}</div><textarea className="input" aria-label={`Répondre à ${row.name}`} placeholder="Votre réponse…" maxLength={4000} rows={closing ? 6 : 3} required value={text} onChange={(e) => setText(e.target.value)} />{error && <p role="alert">{error}</p>}<button className="btn btn-primary" disabled={busy || !text.trim()}>{busy ? 'Envoi…' : closing ? 'Envoyer et prévenir' : 'Envoyer la réponse'}</button></form></div>;
}
/** Les décisions de sécurité automatiques contiennent un bloc technique signé : il est replié pour rester lisible. */
function MessageText({ text }) {
  const at = String(text || '').search(/\{\s*"payload"/);
  if (at < 0) return <p style={{ whiteSpace: 'pre-wrap' }}>{text}</p>;
  const intro = text.slice(0, at).trim();
  return <>
    <p style={{ whiteSpace: 'pre-wrap' }}>{intro || 'Décision de sécurité automatique'}</p>
    <details className="mt-1"><summary className="tiny muted" style={{ cursor: 'pointer' }}>Détails techniques</summary><pre className="tiny muted" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{text.slice(at)}</pre></details>
  </>;
}

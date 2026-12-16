import { useState } from 'react';
import { apiFetch } from '@/lib/archive-fetch';
import { parseSupportThread } from '@/lib/vtc-support';
export default function SupportConversation({ row, onSent }) {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const thread = parseSupportThread(row);
  async function send(event) {
    event.preventDefault(); if (busy || !text.trim()) return; setBusy(true); setError('');
    try {
      const response = await apiFetch('/api/admin/support/reply', { method: 'POST', body: JSON.stringify({ id: row.id || row._id, text }) });
      const payload = await response.json(); if (!response.ok) throw new Error(payload.error || 'Envoi impossible');
      setText(''); onSent?.();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <div className="admin-support-conversation"><h3 className="small mb-3">{thread.subject}</h3>{thread.messages.map((message) => <div key={message.id} className="admin-support-message"><strong>{message.from === 'admin' ? 'Administration' : row.name}</strong><MessageText text={message.text} /><small>{new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(new Date(message.createdAt))}</small></div>)}<form onSubmit={send} className="flex-col gap-2 mt-3"><textarea className="input" aria-label={`Répondre à ${row.name}`} placeholder="Votre réponse…" maxLength={4000} required value={text} onChange={(e) => setText(e.target.value)} />{error && <p role="alert">{error}</p>}<button className="btn btn-primary" disabled={busy || !text.trim()}>{busy ? 'Envoi…' : 'Envoyer la réponse'}</button></form></div>;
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

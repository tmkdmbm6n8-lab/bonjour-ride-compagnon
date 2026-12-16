import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import AdminLayout from '@/components/AdminLayout';
import { apiFetch } from '@/lib/archive-fetch';
import { ShieldAlert, RefreshCw, Image as ImageIcon, Mic, MessageSquareText, CheckCircle2 } from 'lucide-react';
import AdminPage, { num } from '@/components/admin/AdminPage';

function ContentReports() {
  const [reports, setReports] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  async function reload() {
    try {
      const res = await apiFetch('/api/admin/content-reports');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Chargement impossible');
      setReports(data.reports || []);
      setError('');
    } catch (e) { setError(e.message || 'Chargement impossible'); }
  }
  useEffect(() => { reload(); }, []);
  async function review(id) {
    setBusy(id);
    try {
      const res = await apiFetch('/api/admin/content-reports', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Action impossible');
      await reload();
    } catch (e) { setError(e.message || 'Action impossible'); }
    finally { setBusy(null); }
  }
  const open = reports.filter((r) => r.status !== 'reviewed');
  const TYPE = { audio: ['Message vocal', Mic], image: ['Image', ImageIcon] };
  return <AdminPage accent="#f43f5e" narrow eyebrow="SÉCURITÉ" icon={ShieldAlert} title="Modération des contenus."
    subtitle="Textes, images et vocaux signalés. Examinez les preuves archivées et le contexte avant de clôturer."
    actions={<button className="btn btn-secondary btn-sm" type="button" onClick={reload}><RefreshCw size={14} /> Actualiser</button>}
    kpis={[
      { label: 'À examiner', value: num(open.length), icon: ShieldAlert, tone: open.length ? 'red' : 'green', hint: open.length ? 'En attente d’une décision' : 'Rien en attente' },
      { label: 'Traités', value: num(reports.length - open.length), icon: CheckCircle2, tone: 'green', hint: 'Signalements clôturés' },
      { label: 'Images et vocaux', value: num(reports.filter((r) => r.messageType !== 'text').length), icon: ImageIcon, tone: 'violet', hint: 'Pièces jointes signalées' },
    ]}>
    {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
    {!reports.length && <div className="card card-pad"><p className="muted">Aucun signalement de contenu enregistré.</p></div>}
    {reports.map((r) => { const [label, Icon] = TYPE[r.messageType] || ['Message texte', MessageSquareText]; return <div key={r.id} className="card card-pad">
      <div className="flex items-center justify-between gap-3 wrap"><strong className="flex items-center gap-2"><Icon size={16} /> {label}</strong>
        <span className={`badge ${r.status === 'reviewed' ? 'badge-success' : 'badge-danger'}`}>{r.status === 'reviewed' ? 'Traité' : 'À examiner'}</span></div>
      <p className="small mt-3">Motif : {r.reason}</p>
      <p className="tiny muted mt-1" style={{ overflowWrap: 'anywhere' }}>Course {r.rideId} · message {r.messageId} · signalé le {new Date(r.createdAt).toLocaleString('fr-FR')}</p>
      <div className="flex gap-2 wrap mt-3"><a className="btn btn-secondary btn-sm" href="/admin/chat-evidence">Échanges archivés</a>
      {r.status !== 'reviewed' && <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.id} onClick={() => review(r.id)}>Marquer comme examiné</button>}</div>
    </div>; })}
  </AdminPage>;
}
export const Route = createFileRoute('/_authenticated/admin/content-reports')({head: () => ({ meta: [{"title": "Modération des contenus · StrasDrive"}, {"name": "description", "content": "Traitement administratif des contenus signalés dans les courses StrasDrive."}, {"property": "og:title", "content": "Modération des contenus · StrasDrive"}, {"property": "og:description", "content": "Traitement administratif des contenus signalés dans les courses StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),  component: () => <AdminLayout><ContentReports /></AdminLayout> });

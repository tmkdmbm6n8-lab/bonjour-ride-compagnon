import { useState } from 'react';
import { CalendarDays, Car, Heart, QrCode, Users } from 'lucide-react';
import { Avatar } from '@/components/ui/bits';
import Modal from '@/components/ui/Modal';
import '@/styles/rider-pages.css';
import '@/styles/driver-pages.css';

const ICONS = { ride: Car, favorite: Heart, booking: CalendarDays };
const day = (iso) => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date(iso));

/** Ronds des clients, puis ce qu’ils ont fait. Une note n’est jamais montrée. */
export default function PrivateClientsPanel({ clients, activity = [], goldActive, canInvite, onInvite, onRemove, onBlock }) {
  const [open, setOpen] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const client = clients?.find((item) => item.id === open);
  async function perform(action) {
    const label = action === 'remove' ? 'retirer de vos clients' : client.blocked ? 'débloquer' : 'bloquer';
    if (!window.confirm(`Voulez-vous ${label} ${client.name || 'ce client'} ?`)) return;
    setBusy(true);
    setError('');
    try {
      if (action === 'remove') { await onRemove(client.id); setOpen(null); }
      else await onBlock(client.id, !client.blocked);
    } catch (e) { setError(e.message || 'Action impossible'); }
    finally { setBusy(false); }
  }
  if (clients === null) return <p className="rp-note" role="status">Chargement…</p>;
  const groups = [['Aujourd’hui', activity.filter((item) => item.today)], ['Cette semaine', activity.filter((item) => !item.today)]];
  return <>
    <div className="cl-people">
      {goldActive && <button type="button" disabled={!canInvite} onClick={onInvite}><span className="cl-ring add"><QrCode size={22} /></span>Inviter</button>}
      {clients.map((item) => <button type="button" key={item.id} onClick={() => { setError(''); setOpen(item.id); }}>
        <span className={`cl-ring${item.blocked ? ' off' : ''}`}><Avatar name={item.name || ''} src={item.avatar || ''} size="md" /></span>{(item.name || 'Client').split(' ')[0]}
      </button>)}
    </div>
    {!clients.length && <div className="rp-hero"><span className="rp-ring"><Users size={32} /></span><h2>Aucun client pour le moment</h2><p>{goldActive ? 'Faites scanner votre QR code : le client vous retrouve en favori.' : 'Vos clients favoris arrivent ici.'}</p></div>}
    {groups.map(([title, items]) => items.length > 0 && <div key={title}>
      <h2 className="rp-title">{title}</h2>
      <div className="rp-box">{items.map((item) => {
        const Icon = ICONS[item.kind] || Car;
        return <button type="button" className="rp-row" key={item.id} onClick={() => setOpen(item.clientId)}>
          <span className="cl-face"><Avatar name={item.name} src={item.avatar} size="md" /><i><Icon size={12} /></i></span>
          <span className="rp-grow"><b>{item.name} {item.title}</b><small>{item.detail}</small></span>
          <small>{item.when}</small>
        </button>;
      })}</div>
    </div>)}
    {clients.length > 0 && !activity.length && <p className="rp-note">Rien de nouveau cette semaine.</p>}
    <Modal open={Boolean(client)} onClose={() => setOpen(null)} title={client?.name || 'Client'} portal>
      {client && <div className="rp-modal">
        <div className="cl-card"><Avatar name={client.name || ''} src={client.avatar || ''} size="lg" /><small>Client depuis le {client.since ? day(client.since) : '—'}{client.blocked ? ' · Bloqué' : ''}</small></div>
        <div className="rp-nums"><div><b>{client.completedTogether ?? 0}</b><small>course{client.completedTogether > 1 ? 's' : ''} ensemble</small></div><div><b>{client.lastRideAt ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'Europe/Paris' }).format(new Date(client.lastRideAt)) : '—'}</b><small>dernière course</small></div></div>
        {error && <p className="rp-bad" role="alert">{error}</p>}
        <button type="button" className="rp-btn" disabled={busy} onClick={() => perform('block')}>{client.blocked ? 'Débloquer' : 'Bloquer'}</button>
        <button type="button" className="rp-btn danger" disabled={busy} onClick={() => perform('remove')}>Retirer de mes clients</button>
      </div>}
    </Modal>
  </>;
}

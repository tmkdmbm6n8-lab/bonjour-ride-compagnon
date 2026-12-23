import ProfileIdentity from './ProfileIdentity';
import PersonalSupport from '@/components/profile/PersonalSupport';
import { downloadPersonalData } from '@/lib/personal-data-export';
import {apiFetch as fetch} from '@/lib/archive-fetch';
'use client';

import { useState } from 'react';
import { signOut } from '@/lib/archive-auth';
import { LogOut, Download, Trash2 } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';

/** Shared profile editor for riders and drivers. */
export default function ProfileCard({ children, mode = 'rider', only = false }) {
  return (
    <>
      <ProfileIdentity mode={mode} />
      {children}
      {!only && <PersonalDataCard />}
      {!only && <button
        className="btn btn-danger btn-full mt-4"
        onClick={() => signOut({ callbackUrl: '/' })}
      >
        <LogOut size={17} /> Se déconnecter </button>}
    </>
  );
}

/** Droits RGPD : accès / portabilité (export) et effacement (demande traitée sous un mois). */
export function PersonalDataCard({ support = true }) {
  const toast = useToast();
  const [exporting, setExporting] = useState(false);

  const [requesting, setRequesting] = useState(false);
  const [requested, setRequested] = useState(false);

  async function exportData() {
    setExporting(true);
    try {
      const data = await downloadPersonalData(fetch);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `strasdrive-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      toast('Vos données ont été téléchargées', 'success');
    } catch {
      toast('Le téléchargement a échoué — réessayez', 'error');
    } finally {
      setExporting(false);
    }
  }

  async function requestDeletion() {
    if (!window.confirm('Supprimer définitivement votre compte et vos données ? Cette action est irréversible. La suppression peut être bloquée si une course est en cours ou si des opérations financières doivent être conservées.')) return;
    setRequesting(true);
    try {
      const res = await fetch('/api/users/me/deletion-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur lors de la suppression');
      // Account deletion succeeded server-side; local logout errors must not imply the account still exists.
      try {
        await signOut();
      } catch (logoutError) {
        console.warn('Session cleanup after account deletion:', logoutError);
      }
      window.location.replace('/');
    } catch (err) {
      toast(err.message || 'La suppression du compte a échoué', 'error');
      setRequesting(false);
    }
  }

  return (
    <div className="card card-pad mt-4">
      {support && <PersonalSupport/>}
      <h3 className="small mb-1" style={{ fontWeight: 700 }}>Mes données personnelles</h3>
      <p className="tiny muted mb-4" style={{ lineHeight: 1.6 }}>
        Téléchargez une copie de vos données ou supprimez définitivement votre compte. Détails dans la{' '}
        <a href="/privacy" style={{ fontWeight: 600, color: 'var(--text)', textDecoration: 'underline' }}>politique de confidentialité</a>.
      </p>
      <div className="flex gap-2" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn-secondary btn-sm" onClick={exportData} disabled={exporting}>
          {exporting ? <span className="spinner" /> : <><Download size={14} /> Télécharger mes données</>}
        </button>
        <button className="btn btn-ghost btn-sm" onClick={requestDeletion} disabled={requesting || requested}>
          {requesting ? <span className="spinner" /> : <><Trash2 size={14} /> {requested ? 'Suppression demandée' : 'Supprimer mon compte'}</>}
        </button>
      </div>
    </div>
  );
}

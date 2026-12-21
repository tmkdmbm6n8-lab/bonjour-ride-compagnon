import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/archive-fetch';
import Modal from '@/components/ui/Modal';

async function request(options) {
  const response = await apiFetch('/api/admin/payment-mode', options);
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || 'Mode de paiement indisponible');
  return data;
}
export default function PaymentModeControl() {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const mode = useQuery({ queryKey: ['admin-payment-mode'], queryFn: () => request(), refetchOnWindowFocus: true });
  const change = useMutation({
    mutationFn: () => request({ method: 'POST', body: JSON.stringify({ environment: mode.data.environment === 'live' ? 'sandbox' : 'live', expected: mode.data.environment, confirm: true }) }),
    onSuccess: async () => { setConfirming(false); await queryClient.invalidateQueries({ queryKey: ['admin-payment-mode'] }); window.location.reload(); },
  });
  const live = mode.data?.environment === 'live';
  return <section className="card card-pad mb-4" aria-labelledby="payment-mode-title">
    <h2 id="payment-mode-title" className="font-semibold">Paiements Stripe</h2>
    {mode.isPending ? <p role="status">Chargement du mode…</p> : mode.isError ? <p role="alert">{mode.error.message}</p> : <>
      <p className="mt-2">Mode actif : <strong>{live ? 'Live — argent réel' : 'Test — argent fictif'}</strong></p>
      <p className="small muted mt-2">La bascule concerne tout le site et les applications. Mettez tous les chauffeurs hors ligne et terminez les courses, paiements et retraits avant de changer.</p>
      <button className="btn btn-secondary mt-3" type="button" onClick={() => { change.reset(); setConfirming(true); }}>Passer en {live ? 'Test' : 'Live'}</button>
      <Modal open={confirming} onClose={() => { if (!change.isPending) setConfirming(false); }} closable={!change.isPending} title={`Passer en ${live ? 'Test' : 'Live'} ?`}>
        <p>{live ? 'Aucun paiement réel ne sera possible. Seuls les comptes @sandbox.strasdrive.fr pourront effectuer les essais ; les autres comptes ne pourront pas réserver.' : 'Les cartes réelles pourront être débitées. Les comptes de test seront bloqués pour les courses et paiements réels.'}</p>
        <p className="small muted mt-3">Cette commande ne modifie ni les tarifs, ni les autorisations des règles financières et des virements.</p>
        {change.isError && <p role="alert" className="text-destructive mt-3">{change.error.message}</p>}
        <div className="flex gap-2 mt-4">
          <button type="button" className="btn btn-secondary" disabled={change.isPending} onClick={() => setConfirming(false)}>Annuler</button>
          <button type="button" className="btn btn-primary" disabled={change.isPending} onClick={() => change.mutate()}>{change.isPending ? 'Changement…' : `Confirmer le mode ${live ? 'Test' : 'Live'}`}</button>
        </div>
      </Modal>
    </>}
  </section>;
}

'use client';

import { useState } from 'react';
import { CalendarClock, MapPin, X } from 'lucide-react';
import { apiFetch } from '@/lib/archive-fetch';
import { publishRefresh } from '@/lib/live-refresh';
import { formatDuration } from '@/lib/utils/geo';
import { useToast } from '@/components/ui/Toast';

/** Compact reservation card: it never exposes the next PIN or ride controls prematurely. */
export default function DriverNextRideCard({ ride }) {
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!ride || ride.status !== 'queued') return null;

  async function cancelNext() {
    if (busy || !window.confirm('Annuler uniquement la prochaine course ? La course actuelle continuera normalement.')) return;
    setBusy(true);
    try {
      const response = await apiFetch(`/api/rides/${ride.id}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'driver_cancelled_next' }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Annulation impossible');
      publishRefresh();
      toast('Prochaine course annulée. La course actuelle continue.', 'success');
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const wait = ride.chaining?.estimatedPickupWaitSeconds;
  return <section className="drv-next-ride-card" aria-label="Prochaine course confirmée">
    <div className="drv-next-ride-heading">
      <CalendarClock size={18} aria-hidden="true" />
      <strong>Prochaine course confirmée</strong>
      <button type="button" onClick={cancelNext} disabled={busy} aria-label="Annuler la prochaine course">
        <X size={17} />
      </button>
    </div>
    <p><MapPin size={15} aria-hidden="true" />{ride.pickup?.address || 'Adresse de prise en charge'}</p>
    <small>
      {Number.isFinite(wait) ? `Prise en charge estimée dans ${formatDuration(wait)} · ` : ''}
      Départ après la dépose actuelle
    </small>
  </section>;
}

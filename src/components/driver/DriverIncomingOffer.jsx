'use client';
import { useEffect, useRef, useState } from 'react';
import { Banknote, CalendarClock, CreditCard, Flag, MapPin } from 'lucide-react';
import { useDriverActivity } from '@/context/DriverActivityProvider';
import { useSession } from '@/lib/archive-auth';
import { useRouter } from '@/lib/archive-navigation';
import { apiFetch } from '@/lib/archive-fetch';
import { publishRefresh, watchRefresh } from '@/lib/live-refresh';
import { money, VEHICLE_LABELS } from '@/components/ui/bits';
import { formatDistance, formatDuration } from '@/lib/utils/geo';
import Modal from '@/components/ui/Modal';
import CloseControl from '@/components/ui/CloseControl';
import { useToast } from '@/components/ui/Toast';
import { startRinging, playSound } from '@/lib/sounds';
import { driverOfferActivity } from '@/lib/live-activity';
import { syncLiveActivity, stopLiveActivity } from '@/lib/live-activity-native';

export const RESERVATION_RESPONSE_SECONDS = 45;
export default function DriverIncomingOffer() {
  const { enabled, online, profile, loading, offer, ride, accept, decline } = useDriverActivity();
  const { data: session } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [reservation, setReservation] = useState(null);
  const [busy, setBusy] = useState(false);
  const pendingAction = useRef(false);
  const previousOffer = useRef(null);
  const ringing = useRef(null);
  const handled = useRef(new Set());
  const [now, setNow] = useState(Date.now());
  const allowed = enabled && !loading && (!ride || (ride.status === 'in_progress' && offer?.isChained)) && !profile?.isReportSuspended;
  const incoming = allowed ? offer || (online ? reservation : null) : null;
  const isDestination = incoming?.phase === 'destination';
  const isReservation = Boolean(incoming && !incoming.rideId);
  const key = incoming ? `${incoming.rideId || incoming.id}:${incoming.offerIssuedAt || incoming.phase || 'reservation'}` : null;
  const deadline = incoming ? isReservation ? incoming.deadline : incoming.answerBy || incoming.expiresAt ? Date.parse(incoming.answerBy || incoming.expiresAt) : incoming.receivedAt + Math.max(0, incoming.expiresInSeconds ?? 0) * 1000 : 0;
  const seconds = Math.max(0, Math.ceil((deadline - now) / 1000));
  const duration = isReservation ? RESERVATION_RESPONSE_SECONDS : Math.max(1, incoming?.expiresInSeconds || 45);

  useEffect(() => {
    handled.current = new Set();
    if (!session?.user?.id) return;
    try { handled.current = new Set(JSON.parse(localStorage.getItem(`strasdrive:handled-reservations:${session.user.id}`) || '[]')); } catch { /* optional local memory */ }
  }, [session?.user?.id]);
  const remember = (id) => {
    handled.current.add(id);
    try { localStorage.setItem(`strasdrive:handled-reservations:${session.user.id}`, JSON.stringify([...handled.current].slice(-250))); } catch { /* still remembered in this session */ }
  };
  useEffect(() => {
    if (!allowed || !online || offer) { setReservation(null); return; }
    return watchRefresh(async (active, signal) => {
      const response = await apiFetch('/api/drivers/me/advance-reservations', { signal });
      if (!response.ok) return;
      const data = await response.json();
      if (!active()) return;
      setReservation(current => {
        if (current && data.reservations?.some(item => item.id === current.id)) return current;
        const next = (data.reservations || []).find(item => !handled.current.has(item.id));
        return next ? { ...next, deadline: Date.now() + RESERVATION_RESPONSE_SECONDS * 1000 } : null;
      });
    }, 30000);
  }, [allowed, online, offer?.rideId, session?.user?.id]);

  useEffect(() => {
    if (!key) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [key]);
  useEffect(() => {
    if (!key) return;
    const stop = startRinging(isReservation ? 'reservation-offer' : isDestination ? 'destination-offer' : 'offer');
    ringing.current = stop;
    return () => { stop(); if (ringing.current === stop) ringing.current = null; };
  }, [key, isDestination, isReservation]);
  useEffect(() => {
    if (!enabled || loading) return; // A loading screen is not proof that the server offer ended.
    const activity = enabled && !loading ? driverOfferActivity(offer) : null;
    if (activity) void syncLiveActivity(activity);
    else void stopLiveActivity('driver_offer');
  }, [enabled, loading, offer?.rideId, offer?.receivedAt, offer?.expiresInSeconds]);

  // Detect a visible offer disappearing, not unrelated socket events.
  useEffect(() => {
    const previous = previousOffer.current;
    previousOffer.current = key;
    if (previous && previous !== key && allowed && !pendingAction.current) {
      playSound('offer-dismissed');
    }
  }, [key, allowed]);
  const dismiss = async () => {
    if (!incoming || pendingAction.current) return;
    ringing.current?.();
    if (isReservation) { remember(incoming.id); setReservation(null); }
    else { await decline(); await stopLiveActivity('driver_offer', incoming.rideId); }
    // No navigation: the underlying page and its scroll position stay intact.
  };
  useEffect(() => {
    if (!incoming || seconds !== 0 || busy) return;
    if (isDestination) {
      ringing.current?.();
      publishRefresh();
    } else {
      void dismiss();
    }
  }, [key, seconds, busy]);
  const acceptIncoming = async () => {
    if (!incoming || pendingAction.current || seconds === 0) return;
    pendingAction.current = true; setBusy(true);
    try {
      if (isReservation) {
        const response = await apiFetch('/api/drivers/me/advance-reservations/accept', { method: 'POST', body: JSON.stringify({ id: incoming.id }) });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Réservation indisponible');
        remember(incoming.id); setReservation(null);
        router.push(`/driver/reservations?accepted=${encodeURIComponent(incoming.id)}`);
        ringing.current?.();
        previousOffer.current = null;
        playSound('offer-accepted');
        toast('Réservation acceptée', 'success', 5000);
      } else {
        const acceptedRide = await accept();
        if (!acceptedRide) return;
        await stopLiveActivity('driver_offer', incoming.rideId);
        router.push('/driver/dashboard');
        ringing.current?.();
        previousOffer.current = null;
        playSound('offer-accepted');
      }
    } catch (error) {
      ringing.current?.();
      if (isReservation) { remember(incoming.id); setReservation(null); }
      else { void stopLiveActivity('driver_offer', incoming.rideId).catch(() => {}); }
      if (previousOffer.current !== key) playSound('offer-dismissed');
      const reason = error.message || 'Cette course n’est plus disponible.';
      toast(/autre chauffeur/.test(reason) ? `Course déjà prise. ${reason}` : reason, /autre chauffeur|annulé la course/.test(reason) ? 'info' : 'error', 6000);
    }
    finally { pendingAction.current = false; setBusy(false); }
  };
  if (!incoming || (isDestination && seconds === 0)) return null;
  const price = isReservation ? incoming.estimated_price : incoming.profitability?.expectedEarnings ?? incoming.earnings;
  const payment = isReservation ? incoming.payment_method : incoming.paymentMethod;
  const scheduledAt = isReservation ? incoming.scheduled_at : incoming.scheduledAt;
  const pickup = isReservation ? incoming.pickup_address : incoming.pickup?.address;
  const dropoff = isReservation ? incoming.dropoff_address : incoming.dropoff?.address;
  const Icon = CalendarClock;
  const reservationDate = scheduledAt ? new Date(scheduledAt) : null;
  return <Modal open portal fullScreen={!incoming.isChained} closable={false} onClose={dismiss} className={`driver-incoming-modal${incoming.isChained ? ' is-chained-offer' : ''}`}>
    <section className={`driver-incoming-card${isReservation ? " is-reservation-offer" : isDestination ? " is-destination-offer" : ""}`} style={isReservation ? {borderColor:"#ffffff",background:"linear-gradient(180deg,#1a1a1d,#141416)"} : undefined} aria-label={isReservation ? 'Nouvelle réservation' : 'Nouvelle course'}>
      <header className="driver-incoming-heading" style={isReservation ? {color:"#ffffff"} : undefined}>
        <span><Icon size={20} />{isReservation ? 'COURSE PLANIFIÉE' : incoming.isChained ? 'Prochaine course' : incoming.airportReturn ? 'Retour aéroport possible' : VEHICLE_LABELS[incoming.rideClass] || 'Nouvelle course'}</span>
        <span className={`driver-incoming-payment ${payment === 'cash' ? 'is-cash' : ''}`} aria-label={payment === 'cash' ? 'Paiement en espèces' : payment === 'card' ? 'Paiement par carte' : 'Paiement portefeuille'}>
          {payment === 'cash' ? <Banknote size={25} /> : <CreditCard size={25} />}
        </span>
        <CloseControl silent onClick={dismiss} disabled={busy} label="Fermer la demande" />
      </header>
      {isReservation && <div style={{background:"#2f2f33",border:"1px solid #ffffff40",borderRadius:16,padding:16,textAlign:"center",margin:"0 0 12px"}}>
        <div style={{color:"#ffffff",fontSize:11,fontWeight:700,letterSpacing:1}}>PRISE EN CHARGE PRÉVUE</div>
        <div style={{color:"#fff",fontSize:19,fontWeight:700,marginTop:8}}>{reservationDate && Number.isFinite(reservationDate.getTime()) ? reservationDate.toLocaleDateString("fr-FR",{weekday:"long",day:"numeric",month:"long",timeZone:"Europe/Paris"}) : "Date indisponible"}</div>
        {reservationDate && Number.isFinite(reservationDate.getTime()) && <><div style={{color:"#ffffff",fontSize:34,fontWeight:800,lineHeight:1.2}}>{reservationDate.toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Paris"})}</div></>}
      </div>}
      <div className="driver-incoming-price"><span>{isReservation ? 'Tarif estimé' : 'Net chauffeur'}</span><strong style={isDestination ? {color:"#ffffff"} : undefined}>{price != null && Number.isFinite(Number(price)) ? money(Number(price)) : 'Non disponible'}</strong></div>
      {!isReservation && scheduledAt && <p className="driver-incoming-date">{new Date(scheduledAt).toLocaleString('fr-FR',{weekday:'long',day:'numeric',month:'long',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Paris'})}</p>}
      {!isReservation && <p className="driver-incoming-approach">Prise en charge à {incoming.etaMinutes ?? '—'} min · {formatDistance(incoming.distanceToPickupMeters)}</p>}
      {incoming.nextRide && <p className="driver-incoming-approach" role="note">
        Dépose actuelle : {formatDuration(incoming.nextRide.remainingSeconds)} · Approche après dépose : {formatDuration(incoming.nextRide.approachAfterDropoffSeconds)}
      </p>}
      <div className="driver-incoming-address"><MapPin size={17} /><div><small>Départ</small><p>{pickup}</p></div></div>
      {!isReservation && (incoming.stops || []).map((stop, index) => <div key={index} className="driver-incoming-address"><MapPin size={17} /><div><small>Arrêt</small><p>{stop.address}</p></div></div>)}
      <div className="driver-incoming-address is-destination"><Flag size={17} /><div><small>Arrivée</small><p>{dropoff}</p></div></div>
      {!isReservation && <p className="driver-incoming-distance">{formatDistance(incoming.distanceMeters)} · {formatDuration(incoming.durationSeconds)}</p>}
      {busy ? <div className="driver-incoming-wait" role="status" aria-label="Vérification de la course"><span className="spinner" /></div> : <div className="driver-incoming-actions">
        <button type="button" className="driver-incoming-refuse" onClick={dismiss}>Refuser</button>
        <button type="button" className="driver-incoming-accept" style={isReservation ? {borderColor:"#ffffff",background:"#2f2f33"} : isDestination ? {borderColor:"#ffffff",background:"#1a1a1d"} : undefined} onClick={acceptIncoming} disabled={seconds === 0}>
          <span aria-hidden="true" className="driver-incoming-progress" style={{width:`${Math.min(100, seconds / duration * 100)}%`, ...(isReservation || isDestination ? {background:"#43454b"} : {})}} />
          <span>{`${isReservation ? "Réserver" : "Accepter"} · ${seconds} s`}</span>
        </button>
      </div>}
    </section>
  </Modal>;
}

import { describe, expect, it } from 'vitest';
import { planDispatch } from '@/lib/vtc-dispatch';
import { buildDirectApnsPayload, DESTINATION_OFFER_CHANNEL_ID, newlyOfferedDriverIds, buildOfferMessage, isStaleTokenError, validPushToken, OFFER_CHANNEL_ID } from '@/lib/vtc-push';

const NOW = Date.parse('2026-11-16T10:00:00Z');
const pickup = { lat: 48.5839, lng: 7.7455, address: 'Place Kléber, 67000 Strasbourg' };
const at = (km: number) => ({ lat: pickup.lat + km / 111, lng: pickup.lng });
const driver = (id: string, km: number, isPriority = false) => ({ user_id: id, is_priority: isPriority, location: at(km), vehicle: { type: 'economy' } });
const ride = (extra: Record<string, unknown> = {}) => ({ id: 'r1', status: 'searching', vehicle_type: 'economy', pickup, fare: { driverEarnings: 12.4 }, declined: [] as string[], dispatch_phase: null, offer_driver_id: null, offer_expires_at: null, ...extra });

describe('notifications de course sur le téléphone', () => {
  const prio = driver('prio', 10, true);
  const near = driver('proche', 0.5);
  const far = driver('loin', 20);
  const pool = [prio, near, far];

  it('une nouvelle course notifie seulement les chauffeurs qui peuvent la voir à cette étape', () => {
    const before = ride();
    const after = { ...before, ...planDispatch(before, pool, NOW) };
    expect(newlyOfferedDriverIds(before, after, pool, NOW)).toEqual(['prio']);
  });

  it('à l’étape suivante, ceux déjà notifiés ne reçoivent pas une deuxième notification', () => {
    const r1 = { ...ride(), dispatch_phase: 'nearest', offer_driver_id: 'proche', offer_expires_at: new Date(NOW + 5000).toISOString() };
    const r2 = { ...r1, dispatch_phase: 'broadcast', offer_driver_id: null, offer_expires_at: new Date(NOW + 4000).toISOString() };
    const ids = newlyOfferedDriverIds(r1, r2, [near, far], NOW);
    expect(ids).toContain('loin');
    expect(ids).not.toContain('proche');
  });

  it('la notification affiche le gain et l’adresse, sans parler de l’ordre d’envoi', () => {
    const r = ride({ dispatch_phase: 'nearest', offer_expires_at: new Date(NOW + 10_000).toISOString() });
    const m = buildOfferMessage(r, NOW);
    expect(m.notification.title).toMatch(/12,40/);
    expect(m.notification.body).toBe('★ 5,00\nPlace Kléber, 67000 Strasbourg');
    expect(JSON.stringify([m.notification, m.data])).not.toMatch(/nearest|priorit|proche/i);
  });

  it('la notification s’affiche en bannière avec son et disparaît si la course a expiré', () => {
    const m = buildOfferMessage(ride({ offer_expires_at: new Date(NOW + 10_000).toISOString() }), NOW);
    expect(m.android.priority).toBe('high');
    expect(m.android.notification.channel_id).toBe(OFFER_CHANNEL_ID);
    expect(m.android.ttl).toBe('10s');
  });

  it('un téléphone désinstallé est retiré de la liste', () => {
    expect(isStaleTokenError(404, '{"error":{"status":"NOT_FOUND","details":[{"errorCode":"UNREGISTERED"}]}}')).toBe(true);
    expect(isStaleTokenError(500, 'internal')).toBe(false);
    expect(validPushToken('court')).toBeNull();
  });

  it('annonce une prochaine course avec les deux durées et son attente cumulée', () => {
    const message = buildOfferMessage(ride({
      dropoff: { ...pickup, address: 'Gare de Strasbourg' },
      offer_expires_at: new Date(NOW + 10_000).toISOString(),
      chained: { remainingSeconds: 120, approachAfterDropoffSeconds: 240, estimatedPickupWaitSeconds: 360 },
    }), NOW);
    expect(message.notification.title).toContain('Prochaine course');
    expect(message.notification.body).toContain('Dépose actuelle : 2 min');
    expect(message.notification.body).toContain('Approche après dépose : 4 min');
    expect(message.notification.body).toContain('Prise en charge estimée : 6 min');
  });
});

describe('notifications Destination', () => {
  const target = {
    ...driver('destination', 0.5, true),
    destination_mode: { active: true, activationId: 'activation', target: at(10) },
  };
  const other = driver('other', 1, true);
  const expiry = new Date(NOW + 45000).toISOString();
  const base = ride({ dropoff: { ...at(10), address: 'Gare de Strasbourg' } });
  const exclusive = {
    ...base, dispatch_phase: 'destination', destination_driver_id: target.user_id,
    destination_activation_id: 'activation', offer_driver_id: target.user_id, offer_expires_at: expiry,
  };

  it('envoie le push Destination uniquement au chauffeur ciblé et évite un second push à la reprise', () => {
    expect(newlyOfferedDriverIds(base, exclusive, [target, other], NOW)).toEqual([target.user_id]);
    const fallback = { ...exclusive, ...planDispatch(exclusive, [target, other], NOW + 45000) };
    expect(newlyOfferedDriverIds(exclusive, fallback, [target, other], NOW + 45000)).toEqual([other.user_id]);
  });

  it('préserve le corps du push et choisit le titre, le canal Android et le son APNs', () => {
    const classic = buildOfferMessage({ ...base, offer_expires_at: expiry }, NOW);
    const gold = buildOfferMessage(exclusive, NOW);
    expect(gold.notification.title).toMatch(/^Course Destination.*12,40/);
    expect(gold.notification.body).toBe(classic.notification.body);
    expect(gold.data).toEqual(classic.data);
    expect(gold.android.notification).toMatchObject({
      channel_id: DESTINATION_OFFER_CHANNEL_ID, sound: 'destination_gold',
    });
    expect(gold.apns.payload.aps.sound).toBe('destination_gold.wav');
    expect(buildDirectApnsPayload(exclusive, NOW).aps.sound).toBe('destination_gold.wav');
    expect(classic.apns.payload.aps.sound).toBe('default');
    expect(classic.android.notification).toMatchObject({ default_sound: true });
  });
});

describe('offre affichée par l’appli (bouton Accepter)', () => {
  it('retire la notification système et met tout dans data', async () => {
    const { buildOfferMessage, appDisplayedOffer } = await import('@/lib/vtc-push');
    const ride = { id: 'r1', fare: { total: 12.4, driverEarnings: 11 }, pickup: { address: 'Place Kléber, 67000 Strasbourg' }, offer_expires_at: new Date(Date.now() + 20000).toISOString() };
    const m = appDisplayedOffer(buildOfferMessage(ride));
    expect(m.notification).toBeUndefined();
    expect(m.android.notification).toBeUndefined();
    expect(m.data).toMatchObject({ type: 'ride_offer', rideId: 'r1', display: 'app', destination: '0' });
    expect(m.data.title).toMatch(/11,00/);
    expect(Object.values(m.data).every((v) => typeof v === 'string')).toBe(true);
    expect(m.apns.payload.aps.category).toBe('RIDE_OFFER');
  });
});

describe('course très rentable pour un prioritaire', () => {
  it('titre, son et couleur à part', async () => {
    const { buildOfferMessage, appDisplayedOffer, BEST_OFFER_CHANNEL_ID } = await import('@/lib/vtc-push');
    const ride = { id: 'r2', best_offer: true, fare: { driverEarnings: 40 }, offer_expires_at: new Date(Date.now() + 15000).toISOString() };
    const m = buildOfferMessage(ride);
    expect(m.notification.title).toMatch(/^★ Course très rentable/);
    expect(m.apns.payload.aps.sound).toBe('best_offer.wav');
    expect(m.android.notification.channel_id).toBe(BEST_OFFER_CHANNEL_ID);
    expect(m.android.notification.color).toBe('#22C55E');
    expect(appDisplayedOffer(m).data.best).toBe('1');
    expect(buildOfferMessage({ ...ride, best_offer: false }).notification.title).toMatch(/^Nouvelle course/);
  });
});


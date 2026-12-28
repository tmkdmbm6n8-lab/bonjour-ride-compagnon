// @ts-nocheck
import { describe, expect, it, vi } from 'vitest';
import { addToFare, cleanStops, currentStop, detourCents, leaveStop, nextStop, rideStops, stopWaiting, visibleStopRequest } from '@/lib/ride-stops';
import { DEFAULT_PRICING, calculateFare } from '@/lib/vtc-pricing';
import { liveRouteFresh, liveTarget } from '@/lib/vtc-routing';
import { directionsUrl } from '@/lib/vtc-mapbox';
import { shouldAsk } from '@/lib/ride-stop-check';
import { riderIslandValues, etaSeconds } from '@/lib/rider-island';
import { shouldCloseLiveActivityOffer } from '@/lib/live-activity-offers';

const hold = vi.hoisted(() => ({ replaceRideHold: vi.fn(), cancelRideHold: vi.fn(async () => ({})) }));
vi.mock('@/lib/vtc-card-hold.server.js', () => hold);
vi.mock('@/lib/live-push.server', () => ({ publishLive: vi.fn(async () => {}) }));
vi.mock('@/lib/vtc-push.server', () => ({ pushUsers: vi.fn(async () => true) }));
import { stopAction } from '@/lib/ride-stops.server';

const A = { address: 'Gare, Strasbourg', lat: 48.585, lng: 7.734 }, B = { address: 'Aéroport', lat: 48.5385, lng: 7.6282 };
const S = { address: 'Boulangerie, Lingolsheim', lat: 48.556, lng: 7.68 }, S2 = { address: 'Pharmacie', lat: 48.55, lng: 7.66 };
const rule = DEFAULT_PRICING.economy;
const route = { distanceMeters: 12000, durationSeconds: 1200 };
const fare = { ...calculateFare(rule, 12000, 1200), pickupWaitingRate: 72 };
const make = (more = {}) => ({ id: 'r1', rider_id: 'c', driver_id: 'd', status: 'in_progress', vehicle_type: 'economy', pickup: A, dropoff: B, route, fare, payment: { method: 'cash' }, ...more });
const sum = (f) => Math.round((f.driverEarnings + f.platformFee) * 100);

function base(ride, balance = 100) {
  let row = structuredClone(ride);
  const admin = { row: () => row, from: (table) => ({
    select: () => { const q = { eq: () => q, maybeSingle: async () => ({ data: table === 'drivers' ? { location: { lat: 48.57, lng: 7.71, observedAt: new Date().toISOString() } } : row }), single: async () => ({ data: { balance } }) }; return q; },
    update: (patch) => { const tests = {}; const q = { eq: (k, v) => { tests[k] = v; return q; }, select: async () => {
      if (tests.status !== row.status || tests.fare !== JSON.stringify(row.fare)) return { data: [] };
      row = JSON.parse(JSON.stringify({ ...row, ...patch })); return { data: [row] }; } }; return q; },
  }) };
  return admin;
}
const tools = { ruleOf: async () => rule, routeBetween: vi.fn(async (_a, _b, { via }) => ({ distanceMeters: 9000 + via.length * 2000, durationSeconds: 900 + via.length * 240, geometry: [[7.7, 48.5], [7.6, 48.5]] })) };

describe('arrêts en route', () => {
  it('refuse trois arrêts et une adresse sans position', () => {
    expect(cleanStops()).toEqual([]);
    expect(() => cleanStops([S, S, S])).toThrow('Deux');
    expect(() => cleanStops([{ address: 'x', lat: null, lng: 1 }])).toThrow('invalide');
  });
  it('le prix, la commission et le gain restent justes, commission d’origine comprise', () => {
    const next = addToFare({ ...fare, platformCommission: 5, platformFee: 1, driverEarnings: fare.total - 1, goldOriginalCommission: { platformCommission: 10 } }, 340);
    expect(Math.round(next.total * 100)).toBe(Math.round(fare.total * 100) + 340);
    expect(sum(next)).toBe(Math.round(next.total * 100));
    expect(Math.round((next.goldOriginalCommission.driverEarnings + next.goldOriginalCommission.platformFee) * 100)).toBe(sum(next));
  });
  it('un détour coûte la distance et le temps en plus, rien si le minimum les couvre', () => {
    expect(detourCents(rule, route, 2000, 240)).toBeGreaterThanOrEqual(311);
    expect(detourCents(rule, route, 2000, 240)).toBeLessThanOrEqual(316);
    expect(detourCents(rule, { distanceMeters: 1000, durationSeconds: 180 }, 1000, 60)).toBe(0);
    expect(detourCents(rule, route, -50, -5)).toBe(0);
  });
  it('trois minutes offertes à l’arrêt, puis le prix à la minute', () => {
    const t = (s) => new Date(1e12 + s * 1000).toISOString();
    expect(stopWaiting(t(0), t(180), 72).cents).toBe(0);
    expect(stopWaiting(t(0), t(240), 72).cents).toBe(72);
    expect(stopWaiting(t(0), t(5000), 72).cents).toBe(360);
    const left = leaveStop({ ...fare, stopTimes: [{ arrivedAt: t(0) }] }, 0, t(240));
    expect(left.stopTimes[0]).toMatchObject({ leftAt: t(240), waiting: 0.72 });
    expect(Math.round(left.total * 100) - Math.round(fare.total * 100)).toBe(72);
  });
  it('la voiture va au prochain arrêt, puis à destination', () => {
    const ride = make({ route: { ...route, stops: [S, S2] } });
    expect(liveTarget(ride)).toMatchObject({ kind: 'stop', leg: 0, lat: S.lat });
    const there = { ...ride, fare: { ...fare, stopTimes: [{ arrivedAt: 'x' }] } };
    expect(currentStop(there).index).toBe(0);
    expect(nextStop(there).index).toBe(1);
    expect(liveTarget({ ...ride, fare: { ...fare, stopTimes: [{ arrivedAt: 'x', leftAt: 'y' }, { arrivedAt: 'x', leftAt: 'y' }] } }).kind).toBe('dropoff');
    const at = new Date().toISOString();
    expect(liveRouteFresh({ status: 'in_progress', at, leg: 0 }, 'in_progress', Date.now(), 0)).toBe(true);
    expect(liveRouteFresh({ status: 'in_progress', at, leg: 0 }, 'in_progress', Date.now())).toBe(false);
    expect(liveRouteFresh({ status: 'in_progress', at }, 'in_progress')).toBe(true);
    expect(directionsUrl(A, B, 'pk.x', { via: [S] })).toContain('7.734000,48.585000;7.680000,48.556000;7.628200,48.538500');
  });
  it('pas de « Tout va bien ? » pendant un arrêt demandé', () => {
    const still = { since: Date.now() - 600000, lat: S.lat, lng: S.lng };
    expect(shouldAsk(make(), still)).toBe(true);
    expect(shouldAsk(make({ fare: { ...fare, stopTimes: [{ arrivedAt: 'x' }] } }), still)).toBe(false);
  });
});

describe('ajouter un arrêt pendant la course', () => {
  it('prix montré, demande, accord : la course change une seule fois', async () => {
    const db = base(make());
    const { quote } = await stopAction(db, { ride: db.row(), uid: 'c', body: { action: 'quote', stop: S }, tools });
    expect(quote.extra).toBeGreaterThan(3);
    const changed = await stopAction(db, { ride: db.row(), uid: 'c', body: { action: 'request', stop: S, total: 1 }, tools });
    expect(changed.changed).toBe(true);
    expect(db.row().fare.stopRequest).toBeUndefined();
    await stopAction(db, { ride: db.row(), uid: 'c', body: { action: 'request', stop: S, total: quote.total }, tools });
    const asked = db.row();
    expect(visibleStopRequest(asked, 'c').total).toBe(quote.total);
    expect(visibleStopRequest(asked, 'd').total).toBeUndefined();
    expect(visibleStopRequest(asked, 'x')).toBeUndefined();
    expect(visibleStopRequest(asked, 'd', Date.now() + 121000)).toBeUndefined();
    await expect(stopAction(db, { ride: asked, uid: 'c', body: { action: 'accept', id: asked.fare.stopRequest.id }, tools })).rejects.toThrow('autorisée');
    const body = { action: 'accept', id: asked.fare.stopRequest.id };
    await stopAction(db, { ride: asked, uid: 'd', body, tools });
    expect(db.row().fare.total).toBe(quote.total);
    expect(rideStops(db.row())).toHaveLength(1);
    expect(db.row().route.distanceMeters).toBe(14000);
    await expect(stopAction(db, { ride: asked, uid: 'd', body, tools })).rejects.toThrow('changer');
    await expect(stopAction(db, { ride: db.row(), uid: 'd', body, tools })).rejects.toThrow('disponible');
    expect(db.row().fare.total).toBe(quote.total);
  });
  it('refus du chauffeur : le prix ne bouge pas', async () => {
    const db = base(make({ fare: { ...fare, stopRequest: { id: 'q', at: new Date().toISOString(), stop: S, extra: 3, total: fare.total + 3, gain: 2.7, meters: 2000, seconds: 240 } } }));
    await stopAction(db, { ride: db.row(), uid: 'd', body: { action: 'decline', id: 'q' }, tools });
    expect(db.row().fare.total).toBe(fare.total);
    expect(db.row().fare.stopAnswer.state).toBe('declined');
  });
  const asked = () => base(make({ payment: { method: 'card', intent_id: 'old' }, fare: { ...fare, stopRequest: { id: 'q', at: new Date().toISOString(), stop: S, extra: 3, total: fare.total + 3, gain: 2.7, meters: 2000, seconds: 240 } } }));
  it('carte : la nouvelle empreinte remplace l’ancienne, qui est libérée', async () => {
    hold.cancelRideHold.mockClear(); hold.replaceRideHold.mockResolvedValueOnce({ intentId: 'new' });
    const db = asked();
    await stopAction(db, { ride: db.row(), uid: 'd', body: { action: 'accept', id: 'q' }, tools });
    expect(db.row().payment.intent_id).toBe('new');
    expect(hold.cancelRideHold.mock.calls.map((c) => c[1].paymentIntentId)).toEqual(['old']);
  });
  it('carte refusée : ni arrêt, ni nouveau prix', async () => {
    hold.cancelRideHold.mockClear(); hold.replaceRideHold.mockRejectedValueOnce(new Error('Carte refusée'));
    const db = asked();
    await expect(stopAction(db, { ride: db.row(), uid: 'd', body: { action: 'accept', id: 'q' }, tools })).rejects.toThrow('refusé');
    expect(db.row().fare.total).toBe(fare.total);
    expect(db.row().payment.intent_id).toBe('old');
    expect(rideStops(db.row())).toHaveLength(0);
    expect(hold.cancelRideHold).not.toHaveBeenCalled();
  });
  it('course changée pendant l’accord : la nouvelle empreinte est libérée', async () => {
    hold.cancelRideHold.mockClear();
    const db = asked(), stale = structuredClone(db.row());
    hold.replaceRideHold.mockResolvedValueOnce({ intentId: 'new' });
    await stopAction(db, { ride: db.row(), uid: 'c', body: { action: 'cancel' }, tools });
    await expect(stopAction(db, { ride: stale, uid: 'd', body: { action: 'accept', id: 'q' }, tools })).rejects.toThrow('changer');
    expect(hold.cancelRideHold.mock.calls.map((c) => c[1].paymentIntentId)).toEqual(['new']);
  });
  it('arrivée puis départ de l’arrêt, deux appuis comptent une fois', async () => {
    const db = base(make({ route: { ...route, stops: [S] } }));
    const go = (action) => stopAction(db, { ride: db.row(), uid: 'd', body: { action, index: 0 }, tools });
    await go('arrive'); const first = db.row().fare.stopTimes[0].arrivedAt;
    await go('arrive'); expect(db.row().fare.stopTimes[0].arrivedAt).toBe(first);
    await go('leave'); await go('leave');
    expect(currentStop(db.row())).toBeNull();
    expect(nextStop(db.row())).toBeNull();
  });
});

describe('Dynamic Island du client', () => {
  const driver = { name: 'Karim B', vehicle: { make: 'Toyota', model: 'Camry', plate: 'AB-123-CD' } };
  const now = Date.parse('2026-12-28T21:00:00Z');
  it('minutes, code, heure d’arrivée, arrêt', () => {
    expect(riderIslandValues(make({ status: 'accepted' }), driver, 235, now)).toMatchObject({ title: 'Karim arrive', sub: 'Toyota Camry', plate: 'AB-123-CD', big: '4', unit: 'min', short: '4 min' });
    expect(riderIslandValues(make({ status: 'arrived', pin: '4821', arrived_at: new Date(now).toISOString() }), driver, null, now)).toMatchObject({ big: '4821', unit: 'code', freeUntil: String(now / 1000 + 120) });
    expect(riderIslandValues(make(), driver, 840, now)).toMatchObject({ title: 'En route', sub: 'Aéroport', big: '22:14' });
    expect(riderIslandValues(make({ route: { ...route, stops: [S] } }), driver, 60, now)).toMatchObject({ title: 'Vers l’arrêt', sub: 'Boulangerie' });
    expect(riderIslandValues(make({ status: 'searching' }), driver, 1)).toBeNull();
    const values = riderIslandValues(make({ status: 'arrived', pin: '4821' }), driver, null, now);
    expect(Object.values(values).every((v) => typeof v === 'string')).toBe(true);
  });
  it('le GPS du chauffeur passe avant l’estimation', () => {
    expect(etaSeconds(make(), A, 300)).toBe(300);
    expect(etaSeconds(make(), A)).toBeGreaterThan(600);
    expect(etaSeconds(make({ status: 'arrived' }), A, 300)).toBeNull();
  });
  it('l’île du client reste jusqu’à la fin', () => {
    expect(shouldCloseLiveActivityOffer(make(), 'c')).toBe(false);
    expect(shouldCloseLiveActivityOffer(make(), 'd')).toBe(true);
    expect(shouldCloseLiveActivityOffer(make({ status: 'completed' }), 'c')).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { planDispatch, canSeeOffer, dispatchOrder } from '@/lib/vtc-dispatch';
import { individualDeadline, individualSecondsLeft, nextDispatchDeadline } from '@/lib/dispatch-windows';
import { newlyOfferedDriverIds, buildOfferMessage } from '@/lib/vtc-push';
const NOW = Date.parse('2026-12-08T12:00:00Z');
const pickup = { lat: 48.5839, lng: 7.7455 };
const driver = (id: string, km: number, priority = false) => ({ user_id: id, is_priority: priority,
  vehicle: { type: 'economy' }, location: { lat: pickup.lat + km / 111, lng: pickup.lng, observedAt: new Date(NOW).toISOString() } });
const a = driver('close-a', 0.5), b = driver('close-b', 1), far = driver('general', 12), vip = driver('priority', 2, true);
const base = (extra: Record<string, unknown> = {}) => ({ id: 'ride', rider_id: 'rider', status: 'searching',
  vehicle_type: 'economy', pickup, declined: [] as string[], dispatch_phase: null, offer_driver_id: null,
  offer_expires_at: null, dispatch_windows: { version: 2, offers: {} }, ...extra });
const step = (r: any, pool: any[], time = NOW) => ({ ...r, ...planDispatch(r, pool, time) });
const pool = [a, b, far];

describe('dispatch un chauffeur à la fois (comme Uber)', () => {
  it('prioritaires un par un, le plus proche d’abord, 20 secondes chacun', () => {
    const vip2 = driver('vip2', 3, true), all = [...pool, vip, vip2], r = step(base(), all);
    expect(r.dispatch_phase).toBe('priority');
    expect(r.offer_driver_id).toBe(vip.user_id);
    expect(individualSecondsLeft(r, vip.user_id, NOW)).toBe(20);
    expect(canSeeOffer(r, vip2, NOW, all)).toBe(false);
    expect(canSeeOffer(r, a, NOW, all)).toBe(false);
    const next = step(r, all, NOW + 20000);
    expect(next.offer_driver_id).toBe(vip2.user_id);
    expect(canSeeOffer(next, vip2, NOW + 20000, all)).toBe(true);
  });
  it('au plus 3 prioritaires, puis le plus proche des autres', () => {
    const vips = [driver('vipa', 1.5, true), driver('vip2', 2, true), driver('vip3', 3, true), driver('vip4', 4, true)];
    let r = step(base(), [...pool, ...vips]);
    for (let k = 1; k < 3; k++) r = step(r, [...pool, ...vips], NOW + k * 20000);
    expect(r.dispatch_phase).toBe('priority');
    const after = step(r, [...pool, ...vips], NOW + 60000);
    expect(after.dispatch_phase).toBe('nearest');
    expect(after.offer_driver_id).toBe(a.user_id);
  });
  it('acceptation prioritaire possible pendant son tour, fermée à 20 secondes', () => {
    const r = step(base(), [...pool, vip]);
    expect(canSeeOffer(r, vip, NOW + 19999, [...pool, vip])).toBe(true);
    expect(canSeeOffer(r, vip, NOW + 20000, [...pool, vip])).toBe(false);
  });
  it('sans prioritaire : seul le plus proche reçoit la course, pendant 20 secondes', () => {
    const r = step(base(), pool);
    expect(r.dispatch_phase).toBe('nearest');
    expect(r.offer_driver_id).toBe(a.user_id);
    expect(individualSecondsLeft(r, a.user_id, NOW)).toBe(20);
    expect(canSeeOffer(r, a, NOW, pool)).toBe(true);
    expect(canSeeOffer(r, b, NOW, pool)).toBe(false);
    expect(canSeeOffer(r, far, NOW, pool)).toBe(false);
  });
  it('rien ne change tant que le tour du chauffeur dure', () => {
    const r = step(base(), pool);
    expect(planDispatch(r, pool, NOW + 19999)).toBeNull();
  });
  it('à la fin de son tour, la course passe au suivant le plus proche, jamais en arrière', () => {
    const first = step(base(), pool), second = step(first, pool, NOW + 20000);
    expect(second.offer_driver_id).toBe(b.user_id);
    expect(canSeeOffer(second, a, NOW + 20000, pool)).toBe(false);
    expect(canSeeOffer(second, b, NOW + 20000, pool)).toBe(true);
    const third = step(second, pool, NOW + 40000);
    expect(third.offer_driver_id).toBe(far.user_id);
    expect(step(third, pool, NOW + 60000).status).toBe('no_drivers');
  });
  it('un refus passe aussitôt au suivant', () => {
    const first = step(base(), pool);
    const next = step({ ...first, declined: [a.user_id] }, pool, NOW + 2000);
    expect(next.offer_driver_id).toBe(b.user_id);
    expect(individualDeadline(next, b.user_id)).toBe(new Date(NOW + 22000).toISOString());
  });
  it('un chauffeur parti (hors ligne, occupé) cède son tour', () => {
    const first = step(base(), pool);
    expect(step(first, [b, far], NOW + 1000).offer_driver_id).toBe(b.user_id);
  });
  it('au plus 8 chauffeurs essayés, puis aucun chauffeur', () => {
    const many = Array.from({ length: 12 }, (_, k) => driver(`d${String(k).padStart(2, '0')}`, 0.2 + k * 0.1));
    let r = step(base(), many);
    for (let k = 1; k < 8; k++) r = step(r, many, NOW + k * 20000);
    expect(Object.keys(r.dispatch_windows.offers)).toHaveLength(8);
    expect(step(r, many, NOW + 200000).status).toBe('no_drivers');
  });
  it('une seule notification par tour : le nouveau chauffeur uniquement', () => {
    const first = step(base(), pool), second = step(first, pool, NOW + 20000);
    expect(newlyOfferedDriverIds(base(), first, pool, NOW)).toEqual([a.user_id]);
    expect(newlyOfferedDriverIds(first, second, pool, NOW + 20000)).toEqual([b.user_id]);
  });
  it('expiration prioritaire : la course passe au plus proche', () => {
    const r = step(base(), [...pool, vip]);
    const next = step(r, [...pool, vip], NOW + 20000);
    expect(next.dispatch_phase).toBe('nearest');
    expect(next.offer_driver_id).toBe(a.user_id);
  });
  it('refusants jamais réofferts', () => {
    const r = step(base({ declined: [a.user_id] }), pool);
    expect(r.offer_driver_id).toBe(b.user_id);
  });
  it('aucun éligible : aucun chauffeur', () => {
    expect(step(base(), []).status).toBe('no_drivers');
  });
  it('course acceptée : toutes les offres fermées', () => {
    const r = step(base(), pool);
    const accepted = { ...r, status: 'accepted', driver_id: a.user_id };
    for (const d of pool) expect(canSeeOffer(accepted, d, NOW + 1000, pool)).toBe(false);
    expect(planDispatch(accepted, pool, NOW + 1000)).toBeNull();
  });
  it('échéance serveur : la fin du tour en cours', () => {
    const r = step(base(), pool);
    expect(nextDispatchDeadline(r)).toBe(new Date(NOW + 20000).toISOString());
  });
  it('une course planifiée avant le changement finit sa diffusion comme prévu', () => {
    const old = base({ dispatch_phase: 'broadcast', offer_expires_at: new Date(NOW + 5000).toISOString(),
      dispatch_windows: { version: 2, offers: { [far.user_id]: { group: 'general', issuedAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 5000).toISOString() } } } });
    expect(planDispatch(old, pool, NOW + 1000)).toBeNull();
    expect(step(old, pool, NOW + 5000).status).toBe('no_drivers');
  });
  it('favori privé et mode destination restent à 45 secondes', () => {
    const favorite = { ...vip, gold_active: true };
    const r = step(base({ favorite_driver_id: vip.user_id }), [favorite, ...pool]);
    expect(r.dispatch_phase).toBe('private');
    expect(individualSecondsLeft(r, vip.user_id, NOW)).toBe(45);
    const destination = { ...a, destination_mode: { active: true, activationId: 'mode',
      target: { lat: pickup.lat + 10.1 / 111, lng: pickup.lng } } };
    const dest = step(base({ dropoff: { lat: pickup.lat + 10 / 111, lng: pickup.lng } }), [destination]);
    expect(dest.dispatch_phase).toBe('destination');
    expect(individualSecondsLeft(dest, a.user_id, NOW)).toBe(45);
  });
  it('TTL notification : la durée du tour du chauffeur', () => {
    const r = step(base(), pool);
    const msg = buildOfferMessage({ ...r, offer_expires_at: individualDeadline(r, a.user_id) }, NOW);
    expect(msg.android.ttl).toBe('20s');
    expect(msg.apns.payload.aps.sound).toBe('default');
  });
  it('aucun changement automatique des courses non versionnées', () => {
    const r = step(base({ dispatch_windows: null }), [a, far]);
    expect(individualSecondsLeft(r, a.user_id, NOW)).toBe(45);
  });
  it('un chauffeur qui a déjà une offre en cours ailleurs est sauté (une offre à la fois)', () => {
    const busy = { ...a, offerHeldOn: 'other-ride' };
    const r = step(base(), [busy, b, far]);
    expect(r.offer_driver_id).toBe(b.user_id);
  });
  it('tous occupés par d’autres offres : la course patiente au lieu d’échouer, 60 s au plus', () => {
    const busy = [{ ...a, offerHeldOn: 'x' }, { ...b, offerHeldOn: 'y' }];
    const held = step(base(), busy);
    expect(held.status).toBe('searching');
    expect(held.offer_driver_id).toBeNull();
    expect(nextDispatchDeadline(held)).toBe(new Date(NOW + 10000).toISOString());
    const freed = step(held, [a, { ...b, offerHeldOn: 'y' }], NOW + 10000);
    expect(freed.offer_driver_id).toBe(a.user_id);
    expect(freed.dispatch_windows.holdingSince).toBeUndefined();
    expect(step(held, busy, NOW + 61000).status).toBe('no_drivers');
  });
  it('un prioritaire à plus de 5 km ne passe pas devant les chauffeurs proches', () => {
    const farVip = driver('far-vip', 20, true), r = step(base(), [...pool, farVip]);
    expect(r.dispatch_phase).toBe('nearest');
    expect(r.offer_driver_id).toBe(a.user_id);
  });
  it('un téléphone sans position récente passe après les positions fraîches', () => {
    const stale = { ...a, location: { ...a.location, observedAt: new Date(NOW - 10 * 60000).toISOString() } };
    expect(dispatchOrder(base(), [stale, b], NOW).ordered).toEqual([b.user_id, stale.user_id]);
  });
});

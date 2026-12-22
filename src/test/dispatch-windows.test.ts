import { describe, expect, it } from 'vitest';
import { planDispatch, canSeeOffer, dispatchOrder } from '@/lib/vtc-dispatch';
import { answerDeadline, individualDeadline, individualSecondsLeft, ANSWER_GRACE_SECONDS, nextDispatchDeadline, NO_DRIVER_GRACE_SECONDS } from '@/lib/dispatch-windows';
import { newlyOfferedDriverIds, buildOfferMessage } from '@/lib/vtc-push';
const NOW = Date.parse('2026-12-08T12:00:00Z');
// Fin réelle d’une vague : 15 s affichées, plus la marge pour une réponse déjà partie.
const END = (15 + ANSWER_GRACE_SECONDS) * 1000;
const pickup = { lat: 48.5839, lng: 7.7455 };
const driver = (id: string, km: number, priority = false) => ({ user_id: id, is_priority: priority,
  vehicle: { type: 'economy' }, location: { lat: pickup.lat + km / 111, lng: pickup.lng, observedAt: new Date(NOW).toISOString() } });
const a = driver('close-a', 0.5), b = driver('close-b', 1), far = driver('general', 12), vip = driver('priority', 2, true);
const base = (extra: Record<string, unknown> = {}) => ({ id: 'ride', rider_id: 'rider', status: 'searching',
  vehicle_type: 'economy', pickup, declined: [] as string[], dispatch_phase: null, offer_driver_id: null,
  offer_expires_at: null, dispatch_windows: { version: 2, offers: {} }, ...extra });
const step = (r: any, pool: any[], time = NOW) => ({ ...r, ...planDispatch(r, pool, time) });
const pool = [a, b, far];

describe('dispatch par vagues : 5 s seul, puis un chauffeur de plus toutes les 5 s, 15 s en tout', () => {
  const many = Array.from({ length: 12 }, (_, k) => driver(`d${String(k).padStart(2, '0')}`, 0.2 + k * 0.1));
  it('le plus proche a la course seul pendant 5 secondes', () => {
    const r = step(base(), pool);
    expect(r.dispatch_phase).toBe('nearest');
    expect(r.offer_driver_id).toBe(a.user_id);
    expect(individualSecondsLeft(r, a.user_id, NOW)).toBe(15);
    expect(canSeeOffer(r, a, NOW, pool)).toBe(true);
    expect(canSeeOffer(r, b, NOW, pool)).toBe(false);
    expect(nextDispatchDeadline(r)).toBe(new Date(NOW + 5000).toISOString());
    expect(planDispatch(r, pool, NOW + 4999)).toBeNull();
  });
  it('à 5 s le deuxième sonne aussi, à 10 s le troisième, tous jusqu’à 15 s', () => {
    const r0 = step(base(), pool), r5 = step(r0, pool, NOW + 5000), r10 = step(r5, pool, NOW + 10000);
    expect(canSeeOffer(r5, a, NOW + 5000, pool)).toBe(true);
    expect(canSeeOffer(r5, b, NOW + 5000, pool)).toBe(true);
    expect(canSeeOffer(r5, far, NOW + 5000, pool)).toBe(false);
    expect(individualSecondsLeft(r5, b.user_id, NOW + 5000)).toBe(10);
    expect(canSeeOffer(r10, far, NOW + 10000, pool)).toBe(true);
    expect(individualSecondsLeft(r10, far.user_id, NOW + 10000)).toBe(5);
    expect(nextDispatchDeadline(r10)).toBe(new Date(NOW + END).toISOString());
    for (const d of pool) expect(individualSecondsLeft(r10, d.user_id, NOW + 15000)).toBe(0);
    expect(canSeeOffer(r10, a, NOW + 15000, pool)).toBe(true);
    for (const d of pool) expect(canSeeOffer(r10, d, NOW + END, pool)).toBe(false);
  });
  it('le premier reste visible pendant que la vague s’élargit (pas de trou entre deux étapes)', () => {
    const r0 = step(base(), pool);
    expect(canSeeOffer(r0, a, NOW + 7000, pool)).toBe(true);
  });
  it('jamais plus de 3 téléphones à la fois, puis nouvelle vague avec les suivants', () => {
    let r = step(base(), many);
    r = step(r, many, NOW + 5000); r = step(r, many, NOW + 10000);
    expect(many.filter((d) => canSeeOffer(r, d, NOW + 12000, many))).toHaveLength(3);
    const next = step(r, many, NOW + END);
    expect(next.offer_driver_id).toBe('d03');
    expect(many.filter((d) => canSeeOffer(next, d, NOW + END, many)).map((d) => d.user_id)).toEqual(['d03']);
  });
  it('une seule notification par étape : le chauffeur ajouté uniquement', () => {
    const r0 = step(base(), pool), r5 = step(r0, pool, NOW + 5000);
    expect(newlyOfferedDriverIds(base(), r0, pool, NOW)).toEqual([a.user_id]);
    expect(newlyOfferedDriverIds(r0, r5, pool, NOW + 5000)).toEqual([b.user_id]);
  });
  it('un refus du seul chauffeur en lice lance aussitôt une nouvelle vague', () => {
    const first = step(base(), pool);
    const next = step({ ...first, declined: [a.user_id] }, pool, NOW + 2000);
    expect(next.offer_driver_id).toBe(b.user_id);
    expect(individualDeadline(next, b.user_id)).toBe(new Date(NOW + 2000 + END).toISOString());
  });
  it('un refus dans une vague à plusieurs laisse les autres continuer', () => {
    const r5 = step(step(base(), pool), pool, NOW + 5000);
    expect(planDispatch({ ...r5, declined: [a.user_id] }, pool, NOW + 6000)).toBeNull();
  });
  it('au plus 9 chauffeurs essayés (3 vagues), puis aucun chauffeur', () => {
    let r = step(base(), many);
    for (let t = 1000; t < 3 * END; t += 1000) r = step(r, many, NOW + t);
    expect(Object.keys(r.dispatch_windows.offers)).toHaveLength(9);
    expect(step(r, many, NOW + 3 * END).status).toBe('no_drivers');
  });
  it('prioritaire proche : seul 10 s, puis le plus proche à 10 s, le suivant à 12 s, fin à 15 s', () => {
    const vip2 = driver('vip2', 3, true), all = [...pool, vip, vip2];
    const r = step(base(), all);
    expect(r.dispatch_phase).toBe('priority');
    expect(r.offer_driver_id).toBe(vip.user_id);
    expect(nextDispatchDeadline(r)).toBe(new Date(NOW + 10000).toISOString());
    for (const d of [a, b, vip2]) expect(canSeeOffer(r, d, NOW + 9000, all)).toBe(false);
    const r10 = step(r, all, NOW + 10000);
    expect(canSeeOffer(r10, a, NOW + 10000, all)).toBe(true);
    expect(canSeeOffer(r10, b, NOW + 10000, all)).toBe(false);
    expect(nextDispatchDeadline(r10)).toBe(new Date(NOW + 12000).toISOString());
    const r12 = step(r10, all, NOW + 12000);
    expect(canSeeOffer(r12, b, NOW + 12000, all)).toBe(true);
    expect(canSeeOffer(r12, vip, NOW + 14000, all)).toBe(true);
    expect(individualSecondsLeft(r12, b.user_id, NOW + 12000)).toBe(3);
    const after = step(r12, all, NOW + END);
    expect(after.dispatch_phase).toBe('nearest');
    expect(after.offer_driver_id).toBe(vip2.user_id);
  });
  it('prioritaire à 12 km : passe devant si la course reste très rentable approche comprise', () => {
    const farVip = driver('far-vip', 12, true), all = [a, b, farVip];
    const rich = base({ fare: { driverEarnings: 90 }, route: { durationSeconds: 2400 } });
    expect(step(rich, all).offer_driver_id).toBe(farVip.user_id);
    const poor = base({ fare: { driverEarnings: 12 }, route: { durationSeconds: 900 } });
    expect(step(poor, all).offer_driver_id).toBe(a.user_id);
  });
  it('pendant ses 10 s seul, une course mieux payée remplace la sienne', () => {
    const held = { ...vip, offerHeldOn: 'ride-1', heldSolo: true, heldPerHour: 30 };
    const better = base({ id: 'ride-2', fare: { driverEarnings: 60 }, route: { durationSeconds: 1500 } });
    const order = dispatchOrder(better, [a, b, held], NOW);
    expect(order.priority).toEqual([vip.user_id]);
    expect(order.swaps).toEqual({ [vip.user_id]: 'ride-1' });
    expect(step(better, [a, b, held]).offer_driver_id).toBe(vip.user_id);
    const worse = base({ id: 'ride-3', fare: { driverEarnings: 8 }, route: { durationSeconds: 900 } });
    expect(dispatchOrder(worse, [a, b, held], NOW).swaps).toEqual({});
  });
  it('le prioritaire n’est jamais freiné par le partage équitable', () => {
    const rich = { ...vip, earned_today: 2000, online_seconds_today: 4 * 3600 };
    const r = step(base(), [...pool, rich]);
    expect(r.offer_driver_id).toBe(vip.user_id);
  });
  it('un chauffeur parti (hors ligne, occupé) cède son tour', () => {
    const first = step(base(), pool);
    expect(step(first, [b, far], NOW + 1000).offer_driver_id).toBe(b.user_id);
  });
  it('refusants jamais réofferts', () => {
    const r = step(base({ declined: [a.user_id] }), pool);
    expect(r.offer_driver_id).toBe(b.user_id);
  });
  it('aucun éligible : attente de grâce puis aucun chauffeur', () => {
    const held = step(base(), []);
    expect(held.status).not.toBe('no_drivers');
    const later = step(held, [], NOW + (NO_DRIVER_GRACE_SECONDS + 1) * 1000);
    expect(later.status).toBe('no_drivers');
  });
  it('course acceptée : toutes les offres fermées', () => {
    const r = step(base(), pool);
    const accepted = { ...r, status: 'accepted', driver_id: a.user_id };
    for (const d of pool) expect(canSeeOffer(accepted, d, NOW + 1000, pool)).toBe(false);
    expect(planDispatch(accepted, pool, NOW + 1000)).toBeNull();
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
    const msg = buildOfferMessage({ ...r, offer_expires_at: answerDeadline(r, a.user_id) }, NOW);
    expect(msg.android.ttl).toBe('15s');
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

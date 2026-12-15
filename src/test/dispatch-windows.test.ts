import { describe, expect, it } from 'vitest';
import { planDispatch, canSeeOffer } from '@/lib/vtc-dispatch';
import { individualDeadline, individualSecondsLeft, nextDispatchDeadline } from '@/lib/dispatch-windows';
import { newlyOfferedDriverIds, buildOfferMessage } from '@/lib/vtc-push';
const NOW = Date.parse('2026-12-08T12:00:00Z');
const pickup = { lat: 48.5839, lng: 7.7455 };
const driver = (id: string, km: number, priority = false) => ({ user_id: id, is_priority: priority,
  vehicle: { type: 'economy' }, location: { lat: pickup.lat + km / 111, lng: pickup.lng } });
const a = driver('close-a', 0.5), b = driver('close-b', 1), far = driver('general', 12), vip = driver('priority', 20, true);
const base = (extra: Record<string, unknown> = {}) => ({ id: 'ride', rider_id: 'rider', status: 'searching',
  vehicle_type: 'economy', pickup, declined: [] as string[], dispatch_phase: null, offer_driver_id: null,
  offer_expires_at: null, dispatch_windows: { version: 2, offers: {} }, ...extra });
const step = (r: any, pool: any[], time = NOW) => ({ ...r, ...planDispatch(r, pool, time) });
const pool = [a, b, far];

describe('fenêtres simultanées persistées', () => {
  it('prioritaires ensemble pendant 45 secondes', () => {
    const vip2 = driver('vip2', 25, true), r = step(base(), [...pool, vip, vip2]);
    expect(r.dispatch_phase).toBe('priority');
    expect(individualSecondsLeft(r, vip.user_id, NOW)).toBe(45);
    expect(canSeeOffer(r, vip2, NOW, [...pool, vip, vip2])).toBe(true);
    expect(canSeeOffer(r, a, NOW, [...pool, vip, vip2])).toBe(false);
  });
  it('acceptation prioritaire possible avant expiration et fermée à 45 secondes', () => {
    const r = step(base(), [...pool, vip]);
    expect(canSeeOffer(r, vip, NOW + 44999, [...pool, vip])).toBe(true);
    expect(canSeeOffer(r, vip, NOW + 45000, [...pool, vip])).toBe(false);
  });
  it('absence de prioritaire : tous les proches reçoivent 40 secondes', () => {
    const r = step(base(), pool);
    expect(r.dispatch_phase).toBe('nearest');
    expect(individualSecondsLeft(r, a.user_id, NOW)).toBe(40);
    expect(individualSecondsLeft(r, b.user_id, NOW)).toBe(40);
    expect(canSeeOffer(r, far, NOW, pool)).toBe(false);
  });
  it('refus de tous les prioritaires : transition immédiate', () => {
    const r = step(base(), [...pool, vip]);
    const next = step({ ...r, declined: [vip.user_id] }, [...pool, vip], NOW + 1000);
    expect(next.dispatch_phase).toBe('nearest');
    expect(next.dispatch_windows.closeStartedAt).toBe(new Date(NOW + 1000).toISOString());
  });
  it('expiration prioritaire : pas de nouvelle offre au même prioritaire', () => {
    const r = step(base(), [...pool, vip]);
    const close = step(r, [...pool, vip], NOW + 45000);
    const general = step(close, [...pool, vip], NOW + 55000);
    expect(newlyOfferedDriverIds(close, general, [...pool, vip], NOW + 55000)).toEqual([far.user_id]);
  });
  it('acceptation proche autorisée avant la dixième seconde', () => {
    const r = step(base(), pool);
    expect(canSeeOffer(r, a, NOW + 9999, pool)).toBe(true);
    expect(canSeeOffer(r, far, NOW + 9999, pool)).toBe(false);
  });
  it('aucune diffusion à 9999 ms, diffusion à 10000 ms', () => {
    const r = step(base(), pool);
    expect(planDispatch(r, pool, NOW + 9999)).toBeNull();
    const general = step(r, pool, NOW + 10000);
    expect(general.dispatch_phase).toBe('broadcast');
    expect(individualSecondsLeft(general, far.user_id, NOW + 10000)).toBe(30);
  });
  it('proche et général peuvent accepter simultanément entre 10 et 40 secondes', () => {
    const r = step(step(base(), pool), pool, NOW + 10000);
    for (const t of [10000, 20000, 39999]) {
      expect(canSeeOffer(r, a, NOW + t, pool)).toBe(true);
      expect(canSeeOffer(r, far, NOW + t, pool)).toBe(true);
    }
  });
  it('proche et général fermés ensemble à 40 secondes', () => {
    const r = step(step(base(), pool), pool, NOW + 10000);
    expect(canSeeOffer(r, a, NOW + 40000, pool)).toBe(false);
    expect(canSeeOffer(r, far, NOW + 40000, pool)).toBe(false);
  });
  it('général autorisé à 39999 ms et refusé à 40000 ms', () => {
    const r = step(step(base(), pool), pool, NOW + 10000);
    expect(canSeeOffer(r, far, NOW + 39999, pool)).toBe(true);
    expect(canSeeOffer(r, far, NOW + 40000, pool)).toBe(false);
    expect(step(r, pool, NOW + 40000).status).toBe('no_drivers');
  });
  it('ne renvoie aucun push aux proches à +10 secondes', () => {
    const close = step(base(), pool), general = step(close, pool, NOW + 10000);
    expect(newlyOfferedDriverIds(close, general, pool, NOW + 10000)).toEqual([far.user_id]);
  });
  it('chronomètre proche non réinitialisé : 30 secondes restantes à +10', () => {
    const close = step(base(), pool), general = step(close, pool, NOW + 10000);
    expect(individualDeadline(general, a.user_id)).toBe(individualDeadline(close, a.user_id));
    expect(individualSecondsLeft(general, a.user_id, NOW + 10000)).toBe(30);
  });
  it('refus de tous les proches à +1 : générale immédiate jusqu’à +31', () => {
    const close = step(base(), pool);
    const general = step({ ...close, declined: [a.user_id, b.user_id] }, pool, NOW + 1000);
    expect(general.dispatch_phase).toBe('broadcast');
    expect(individualDeadline(general, far.user_id)).toBe(new Date(NOW + 31000).toISOString());
    expect(newlyOfferedDriverIds(close, general, pool, NOW + 1000)).toEqual([far.user_id]);
  });
  it('le refus d’un seul proche ne déclenche pas la générale', () => {
    const close = step(base(), pool);
    expect(planDispatch({ ...close, declined: [a.user_id] }, pool, NOW + 1000)).toBeNull();
  });
  it('aucun proche : diffusion directe 30 secondes', () => {
    const r = step(base(), [far]);
    expect(r.dispatch_phase).toBe('broadcast');
    expect(individualSecondsLeft(r, far.user_id, NOW)).toBe(30);
  });
  it('aucun éligible : aucun chauffeur', () => {
    expect(step(base(), []).status).toBe('no_drivers');
  });
  it('refusants jamais réofferts', () => {
    const r = step(base({ declined: [a.user_id, far.user_id] }), pool);
    const general = step(r, pool, NOW + 10000);
    expect(individualDeadline(general, a.user_id)).toBeNull();
    expect(individualDeadline(general, far.user_id)).toBeNull();
    expect(newlyOfferedDriverIds(r, general, pool, NOW + 10000)).toEqual([]);
  });
  it('un retard serveur ne prolonge pas les fenêtres : générale à +10, fin à +40', () => {
    const close = step(base(), pool), late = step(close, pool, NOW + 16000);
    expect(individualSecondsLeft(late, far.user_id, NOW + 16000)).toBe(24);
    expect(late.offer_expires_at).toBe(new Date(NOW + 40000).toISOString());
  });
  it('un rappel à +41 ferme la recherche, sans relancer de fenêtre', () => {
    expect(step(step(base(), pool), pool, NOW + 41000).status).toBe('no_drivers');
  });
  it('une offre expirée ne renaît pas après déplacement du chauffeur', () => {
    const close = step(base(), pool), general = step(close, pool, NOW + 10000);
    const moved = { ...a, location: far.location };
    expect(canSeeOffer(general, moved, NOW + 40000, [moved, far])).toBe(false);
  });
  it('course acceptée : toutes les offres fermées', () => {
    const r = step(step(base(), pool), pool, NOW + 10000);
    const accepted = { ...r, status: 'accepted', driver_id: a.user_id };
    for (const d of pool) expect(canSeeOffer(accepted, d, NOW + 11000, pool)).toBe(false);
    expect(planDispatch(accepted, pool, NOW + 11000)).toBeNull();
  });
  it('deadline serveur indépendante du frontend', () => {
    const close = step(base(), pool);
    expect(nextDispatchDeadline(close)).toBe(new Date(NOW + 10000).toISOString());
    expect(nextDispatchDeadline(step(close, pool, NOW + 10000))).toBe(new Date(NOW + 40000).toISOString());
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
  it('TTL notification conserve le délai individuel et les sons', () => {
    const r = step(step(base(), pool), pool, NOW + 10000);
    const close = buildOfferMessage({ ...r, offer_expires_at: individualDeadline(r, a.user_id) }, NOW + 10000);
    const general = buildOfferMessage({ ...r, offer_expires_at: individualDeadline(r, far.user_id) }, NOW + 10000);
    expect(close.android.ttl).toBe('30s');
    expect(general.android.ttl).toBe('30s');
    expect(close.apns.payload.aps.sound).toBe('default');
  });
  it('aucun changement automatique des courses non versionnées', () => {
    const r = step(base({ dispatch_windows: null }), [a, far]);
    expect(individualSecondsLeft(r, a.user_id, NOW)).toBe(45);
  });
});

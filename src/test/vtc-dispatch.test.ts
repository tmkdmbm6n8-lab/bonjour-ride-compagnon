import { describe, expect, it } from 'vitest';
import { destinationMatch, planDispatch, canSeeOffer, PRIORITY_WINDOW_SECONDS, NEAREST_WINDOW_SECONDS, TEST_OFFER_SECONDS } from '@/lib/vtc-dispatch';

const NOW = Date.parse('2026-11-14T10:00:00Z');
const pickup = { lat: 48.5839, lng: 7.7455 }; // Place Kléber
const at = (km: number) => ({ lat: pickup.lat + km / 111, lng: pickup.lng });
const driver = (id: string, km: number, isPriority = false) => ({ user_id: id, is_priority: isPriority, location: at(km), vehicle: { type: 'economy' } });
const ride = (extra: Record<string, unknown> = {}) => ({ id: 'r1', status: 'searching', vehicle_type: 'economy', pickup, declined: [] as string[], dispatch_phase: null, offer_driver_id: null, offer_expires_at: null, ...extra });
const apply = (r: any, patch: any) => ({ ...r, ...patch });

describe('attribution des courses', () => {
  const far = driver('prio-loin', 25, true);
  const prio2 = driver('prio-2', 3, true);
  const near = driver('proche', 0.5);
  const other = driver('autre', 4);
  const all = [far, prio2, near, other];

  it('réserve une offre privée au chauffeur ciblé jusqu’à son expiration', () => {
    const r = ride({ dispatch_phase: 'private', offer_driver_id: far.user_id, offer_expires_at: new Date(NOW + 60000).toISOString() });
    expect(planDispatch(r, all, NOW)).toBeNull();
    expect(canSeeOffer(r, far, NOW, all)).toBe(true);
    expect(canSeeOffer(r, near, NOW, all)).toBe(false);
    const next = planDispatch(r, all, NOW + 60000);
    expect(next?.dispatch_phase).toBe('priority');
  });

  it('propose d’abord la course au seul chauffeur favori choisi, même loin, pendant 45 s', () => {
    const fav = { ...driver('favori', 20), gold_active: true };
    const pool = [...all, fav];
    const r = apply(ride({ favorite_driver_id: fav.user_id }), planDispatch(ride({ favorite_driver_id: fav.user_id }), pool, NOW));
    expect(r.dispatch_phase).toBe('private');
    expect(r.offer_driver_id).toBe('favori');
    expect(new Date(r.offer_expires_at).getTime() - NOW).toBe(45000);
    expect(canSeeOffer(r, fav, NOW, pool)).toBe(true);
    expect(canSeeOffer(r, near, NOW, pool)).toBe(false);
    expect(canSeeOffer(r, far, NOW, pool)).toBe(false);
  });

  it('passe au dispatch normal si le favori refuse ou n’est pas disponible', () => {
    const fav = { ...driver('favori', 20), gold_active: true };
    const pool = [...all, fav];
    const offered = apply(ride({ favorite_driver_id: 'favori' }), planDispatch(ride({ favorite_driver_id: 'favori' }), pool, NOW));
    const declined = { ...offered, declined: ['favori'], offer_driver_id: null };
    expect(planDispatch(declined, pool, NOW + 1000)?.dispatch_phase).toBe('priority');
    expect(planDispatch(ride({ favorite_driver_id: 'favori' }), all, NOW)?.dispatch_phase).toBe('priority');
  });

  it('bascule une offre privée vers le dispatch normal lorsque Gold devient inactif', () => {
    const fav = driver('favori', 20);
    const pool = [...all, fav];
    const base = ride({ favorite_driver_id: fav.user_id });
    expect(planDispatch(base, pool, NOW)?.dispatch_phase).toBe('priority');
    const offered = { ...base, dispatch_phase: 'private', offer_driver_id: fav.user_id, offer_expires_at: new Date(NOW + 30000).toISOString() };
    expect(canSeeOffer(offered, fav, NOW, pool)).toBe(false);
    expect(planDispatch(offered, pool, NOW)?.dispatch_phase).toBe('priority');
  });

  it('réserve les courses à potentiel de retour à Gold, y compris en diffusion générale', () => {
    const gold = { ...other, gold_active: true };
    const exclusive = ride({ route: { goldReturn: { kind: 'train' } } });
    const pool = [near, gold];
    const initial = planDispatch(exclusive, pool, NOW);
    expect(initial?.offer_driver_id).toBe(gold.user_id);
    const broadcast = apply(exclusive, { ...initial, dispatch_phase: 'broadcast' });
    expect(canSeeOffer(broadcast, near, NOW, pool)).toBe(false);
    expect(canSeeOffer(broadcast, gold, NOW, pool)).toBe(true);
    expect(canSeeOffer(broadcast, far, NOW, [...pool, far])).toBe(true);
    expect(planDispatch(exclusive, [near], NOW)?.status).toBe('no_drivers');
  });

  it('sans choix du favori, le favori reste dans le dispatch normal comme les autres', () => {
    const fav = driver('favori', 0.1);
    const pool = [near, other, fav];
    const r = apply(ride(), planDispatch(ride(), pool, NOW));
    expect(r.dispatch_phase).toBe('nearest');
    expect(r.offer_driver_id).toBe('favori');
  });

  it('tous les chauffeurs prioritaires reçoivent la course en même temps, même loin', () => {
    const r = apply(ride(), planDispatch(ride(), all, NOW));
    expect(r.dispatch_phase).toBe('priority');
    expect(canSeeOffer(r, far, NOW)).toBe(true);
    expect(canSeeOffer(r, prio2, NOW)).toBe(true);
    expect(canSeeOffer(r, near, NOW)).toBe(false);
    expect(canSeeOffer(r, other, NOW)).toBe(false);
  });

  it('si aucun prioritaire n’accepte, le chauffeur le plus proche la reçoit seul', () => {
    const r1 = apply(ride(), planDispatch(ride(), all, NOW));
    const later = NOW + PRIORITY_WINDOW_SECONDS * 1000;
    const r2 = apply(r1, planDispatch(r1, all, later));
    expect(r2.dispatch_phase).toBe('nearest');
    expect(r2.offer_driver_id).toBe('proche');
    expect(canSeeOffer(r2, other, later)).toBe(false);
    expect(canSeeOffer(r2, far, later)).toBe(false);
  });

  it('les prioritaires qui refusent tous passent la main sans attendre', () => {
    const r1 = apply(ride(), planDispatch(ride(), all, NOW));
    const r2 = { ...r1, declined: ['prio-loin', 'prio-2'] };
    expect(planDispatch(r2, all, NOW + 1000)?.offer_driver_id).toBe('proche');
  });

  it('ensuite tous les chauffeurs disponibles sont notifiés ensemble', () => {
    const r1 = { ...ride(), dispatch_phase: 'nearest', offer_driver_id: 'proche', offer_expires_at: new Date(NOW).toISOString() };
    const later = NOW + NEAREST_WINDOW_SECONDS * 1000;
    const r2 = apply(r1, planDispatch(r1, all, later));
    expect(r2.dispatch_phase).toBe('broadcast');
    for (const d of all) expect(canSeeOffer(r2, d, later)).toBe(true);
  });

  it('sans chauffeur prioritaire en ligne, le plus proche est servi en premier', () => {
    const r = planDispatch(ride(), [near, other], NOW);
    expect(r?.dispatch_phase).toBe('nearest');
    expect(r?.offer_driver_id).toBe('proche');
  });

  it('un chauffeur qui a refusé ne revoit pas la course', () => {
    const r = { ...ride(), dispatch_phase: 'broadcast', offer_expires_at: new Date(NOW + 30000).toISOString(), declined: ['autre'] };
    expect(canSeeOffer(r, other, NOW)).toBe(false);
    expect(canSeeOffer(r, near, NOW)).toBe(true);
  });

  it('personne n’accepte pendant l’envoi à tous : la course passe sans chauffeur', () => {
    const r = { ...ride(), dispatch_phase: 'broadcast', offer_expires_at: new Date(NOW).toISOString() };
    expect(planDispatch(r, all, NOW)?.status).toBe('no_drivers');
  });
  it('le compte à rebours de l’envoi à tous dure 45 secondes puis interdit l’acceptation', () => {
    const r = apply(ride({dispatch_phase:'nearest'}), planDispatch(ride({dispatch_phase:'nearest'}), all, NOW));
    expect(r.offer_expires_at).toBe(new Date(NOW + 45000).toISOString());
    expect(canSeeOffer(r, near, NOW + 44999)).toBe(true);
    expect(canSeeOffer(r, near, NOW + 45000)).toBe(false);
    expect(planDispatch(r, all, NOW + 45000)?.status).toBe('no_drivers');
  });
  it('les demandes test durent également 45 secondes', () => {
    expect(TEST_OFFER_SECONDS).toBe(45);
  });
});

import { profitability, approachSecondsFor } from '@/lib/vtc-dispatch';

describe('rentabilité affichée au chauffeur prioritaire (gain net par heure, approche comprise)', () => {
  it('très rentable dès 45 € de l’heure', () => {
    expect(profitability(15, 600, 600).level).toBe('very_profitable'); // 15 € en 20 min = 45 €/h
  });
  it('rentable de 30 € à moins de 45 € de l’heure', () => {
    expect(profitability(10, 600, 600).level).toBe('profitable'); // 30 €/h
    expect(profitability(14.9, 600, 600).level).toBe('profitable');
  });
  it('non rentable sous 30 € de l’heure', () => {
    expect(profitability(9.9, 600, 600).level).toBe('not_profitable');
  });
  it('le temps jusqu’au client compte : 5 km d’approche = 12 minutes', () => {
    expect(Math.round(approachSecondsFor(5000))).toBe(720);
  });
});

import { availableFor, isThrottled } from '@/lib/vtc-dispatch';
describe('fair share (+30 %)', () => {
  const ride = { status: 'searching', vehicle_type: 'economy', declined: [] } as any;
  const drv = (id: string, earned: number, prio = false, hours = 4, declines = 0) => ({ user_id: id, vehicle_class: 'economy', accepts_classes: [], is_priority: prio, earned_today: earned, online_seconds_today: hours * 3600, declines_today: declines });
  it('throttles a driver earning more than 30 % above the others', () => {
    const pool = [drv('rich', 100), drv('a', 40), drv('b', 50)];
    expect(isThrottled(pool[0], pool)).toBe(true);
    expect(availableFor(ride, pool).map((d: any) => d.user_id)).toEqual(['a', 'b']);
  });
  it('does not throttle at exactly 30 % above', () => {
    const pool = [drv('x', 65), drv('a', 50)];
    expect(isThrottled(pool[0], pool)).toBe(false);
  });
  it('never throttles priority drivers', () => {
    const pool = [drv('p', 300, true), drv('a', 0)];
    expect(isThrottled(pool[0], pool)).toBe(false);
  });
  it('still offers the ride when the throttled driver is the only one', () => {
    const pool = [drv('rich', 100)];
    expect(availableFor(ride, pool).map((d: any) => d.user_id)).toEqual(['rich']);
  });
});

import { pickupZoneProblem, ARRIVAL_ZONE_METERS } from '@/lib/vtc-dispatch';
describe('pickup zone (150 m)', () => {
  const pickup = { lat: 48.5833, lng: 7.7458 };
  it('allows a driver about 100 m away', () => {
    expect(pickupZoneProblem({ lat: 48.5842, lng: 7.7458 }, pickup)).toBeNull();
  });
  it('blocks a driver about 300 m away', () => {
    expect(pickupZoneProblem({ lat: 48.5860, lng: 7.7458 }, pickup)).toMatch(/Rapprochez-vous/);
  });
  it('blocks when there is no GPS position', () => {
    expect(pickupZoneProblem(null, pickup)).toMatch(/GPS/);
  });
});

describe('déclaration d’arrivée à 150 mètres', () => {
  const pickup = { lat: 48.5833, lng: 7.7458 };
  const north = (meters: number) => ({ lat: pickup.lat + (meters / 6371000) * (180 / Math.PI), lng: pickup.lng });
  it('autorise 149,99 m et refuse 150,01 m sans arrondir la distance', () => {
    expect(pickupZoneProblem(north(149.99), pickup, ARRIVAL_ZONE_METERS)).toBeNull();
    expect(pickupZoneProblem(north(150.01), pickup, ARRIVAL_ZONE_METERS)).toMatch(/Rapprochez-vous/);
  });
  it('refuse une position GPS ou un point de prise en charge indisponible', () => {
    expect(pickupZoneProblem(null, pickup, ARRIVAL_ZONE_METERS)).toMatch(/GPS/);
    expect(pickupZoneProblem(north(0), null, ARRIVAL_ZONE_METERS)).toMatch(/indisponible/);
  });
});

describe('Mode Destination', () => {
  const dropoff = at(10);
  const destinationDriver = (id: string, start: number, end: number) => ({
    ...driver(id, start),
    destination_mode: { active: true, activationId: id + '-activation', target: at(end) },
  });
  const first = destinationDriver('direct', -0.5, 10.1);
  const second = destinationDriver('longer', -2, 11);
  const priority = driver('vip', 1, true);
  const pool = [second, priority, first];

  it('choisit le trajet le plus compatible et réserve 45 secondes au chauffeur choisi', () => {
    const base = ride({ dropoff });
    const patch = planDispatch(base, pool, NOW);
    expect(patch).toEqual({
      dispatch_phase: 'destination', offer_driver_id: first.user_id,
      destination_activation_id: first.destination_mode.activationId,
      destination_driver_id: first.user_id,
      offer_expires_at: new Date(NOW + 45000).toISOString(),
    });
    const offered = apply(base, patch);
    expect(canSeeOffer(offered, first, NOW + 44999, pool)).toBe(true);
    expect(canSeeOffer(offered, second, NOW + 44999, pool)).toBe(false);
    expect(canSeeOffer(offered, priority, NOW + 44999, pool)).toBe(false);
    expect(planDispatch(offered, pool, NOW + 44999)).toBeNull();
    expect(canSeeOffer(offered, first, NOW + 45000, pool)).toBe(false);
    expect(planDispatch(offered, pool, NOW + 45000)?.dispatch_phase).toBe('priority');
  });

  it('reprend la distribution classique dès un refus, une absence ou une réactivation du mode', () => {
    const base = ride({ dropoff });
    const offered = apply(base, planDispatch(base, pool, NOW));
    const replacement = { ...first, destination_mode: { ...first.destination_mode, activationId: 'new' } };
    expect(canSeeOffer(offered, replacement, NOW + 1, [replacement, priority])).toBe(false);
    for (const [offer, drivers] of [
      [{ ...offered, declined: [first.user_id] }, pool],
      [offered, [second, priority]],
      [offered, [replacement, priority]],
    ] as const) {
      expect(planDispatch(offer, [...drivers], NOW + 1000)?.dispatch_phase).toBe('priority');
    }
  });

  it('écarte les trajets à contre-sens, les longues approches et les détours routiers', () => {
    expect(destinationMatch(ride({ pickup: at(11), dropoff }), first)).toBeNull();
    expect(destinationMatch(ride({ pickup: at(-7), dropoff }), first)).toBeNull();
    expect(destinationMatch(ride({ dropoff: at(-2) }), first)).toBeNull();
    expect(destinationMatch(ride({ dropoff }), first, {
      directKm: 12, approachKm: 1, tripKm: 16, remainingKm: 0.3,
    })).toBeNull();
    expect(destinationMatch(ride({ dropoff }), first, {
      directKm: 12, approachKm: 1, tripKm: 11, remainingKm: 0.3,
    })).toMatchObject({ remainingKm: 0.3, approachKm: 1 });
  });

  it('conserve les offres privées et les offres classiques', () => {
    const favorite = { ...priority, gold_active: true };
    const base = ride({ dropoff, favorite_driver_id: favorite.user_id });
    const privateOffer = apply(base, planDispatch(base, [first, favorite], NOW));
    expect(privateOffer.dispatch_phase).toBe('private');
    expect(planDispatch(privateOffer, pool, NOW + 45000)?.dispatch_phase).toBe('priority');

    const wrongWay = ride({ dropoff: at(-10) });
    const classic = apply(wrongWay, planDispatch(wrongWay, [first], NOW));
    expect(classic.dispatch_phase).toBe('nearest');
    expect(canSeeOffer(classic, first, NOW, [first])).toBe(true);
  });
});

describe('partage équitable par heure en ligne', () => {
  const drv = (id: string, earned: number, hours: number, declines = 0) => ({ user_id: id, vehicle_class: 'economy', accepts_classes: [], is_priority: false, earned_today: earned, online_seconds_today: hours * 3600, declines_today: declines });
  it('ne freine pas celui qui a travaillé plus longtemps au même rythme', () => {
    const karim = drv('karim', 160, 8), lucas = drv('lucas', 40, 2);
    expect(isThrottled(karim, [karim, lucas])).toBe(false);
  });
  it('freine celui qui gagne nettement plus par heure', () => {
    const a = drv('a', 140, 4), b = drv('b', 80, 4), c = drv('c', 80, 4);
    expect(isThrottled(a, [a, b, c])).toBe(true);
  });
  it('ne juge pas un chauffeur connecté depuis moins d’une heure', () => {
    const sami = drv('sami', 30, 1 / 3), b = drv('b', 80, 4);
    expect(isThrottled(sami, [sami, b])).toBe(false);
  });
  it('ignore dans la moyenne celui qui refuse beaucoup', () => {
    const a = drv('a', 100, 4), b = drv('b', 90, 4), marc = drv('marc', 20, 4, 12);
    expect(isThrottled(a, [a, b, marc])).toBe(false);
  });
});

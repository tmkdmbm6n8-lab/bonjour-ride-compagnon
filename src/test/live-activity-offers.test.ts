import { describe, expect, it } from 'vitest';
import {
  buildLiveActivityEnd,
  buildLiveActivityStart,
  shouldCloseLiveActivityOffer,
  validLiveActivityDeviceId,
  validLiveActivityToken,
} from '@/lib/live-activity-offers';

const NOW = Date.parse('2026-11-27T18:00:00Z');
const ride = {
  id: '7d4b1c83-8b0c-4f0e-a783-test',
  is_test: true,
  status: 'searching',
  offer_expires_at: new Date(NOW + 60_000).toISOString(),
  fare: { driverEarnings: 12.4 },
  declined: [] as string[],
};

describe('Dynamic Island — offres GenericAttributes', () => {
  it('envoie le format exact attendu par GenericAttributes, avec des valeurs texte', () => {
    const start = buildLiveActivityStart({ ...ride, approach_min: 1, approach_km: 0.1, pickup: { address: '51 Avenue Racine, 67200 Strasbourg' }, dropoff: { address: 'Aéroport de Strasbourg' }, route: { durationSeconds: 1260 } }, { title: 'Nouvelle course — 12,40 €' }, NOW);
    expect(start?.payload.aps['attributes-type']).toBe('GenericAttributes');
    expect(start?.payload.aps.attributes).toEqual({ id: ride.id, staticValues: { type: 'driver_offer' } });
    expect(start?.payload.aps['content-state'].values).toMatchObject({ price: '12,40 €', approach: 'Client à 1 min · 0,1 km', pickup: '51 Avenue Racine', dropoff: 'Aéroport de Strasbourg', trip: '21 min' });
    expect(Object.values(start?.payload.aps['content-state'].values || {}).every((value) => typeof value === 'string')).toBe(true);
    expect(start?.expiresAt).toBe(Math.floor((NOW + 60_000) / 1000));
    expect(start?.payload.aps['input-push-token']).toBe(1);
  });

  it('n’envoie pas de bulle si l’offre est déjà expirée', () => {
    expect(buildLiveActivityStart(ride, null, NOW + 61_000)).toBeNull();
  });

  it('ferme au refus, à l’acceptation et à l’expiration', () => {
    expect(shouldCloseLiveActivityOffer({ ...ride, declined: ['driver'] }, 'driver', NOW)).toBe(true);
    expect(shouldCloseLiveActivityOffer({ ...ride, status: 'accepted' }, 'autre', NOW)).toBe(true);
    expect(shouldCloseLiveActivityOffer(ride, 'driver', NOW + 60_000)).toBe(true);
    expect(shouldCloseLiveActivityOffer(ride, 'driver', NOW + 1_000)).toBe(false);
  });

  it('demande la disparition immédiate et rejette les identifiants invalides', () => {
    const end = buildLiveActivityEnd(NOW);
    expect(end.payload.aps.event).toBe('end');
    expect(end.payload.aps['dismissal-date']).toBe(Math.floor(NOW / 1000));
    expect(validLiveActivityToken('ab'.repeat(32))).toHaveLength(64);
    expect(validLiveActivityToken('token-public')).toBeNull();
    expect(validLiveActivityDeviceId('device_1234567890abcdef')).toBeTruthy();
    expect(validLiveActivityDeviceId('court')).toBeNull();
  });
});

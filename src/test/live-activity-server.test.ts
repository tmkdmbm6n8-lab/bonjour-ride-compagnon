// @ts-nocheck
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pushDeviceId } from '@/lib/live-activity-offers';
import {
  endRideOfferLiveActivities,
  registerLiveActivityUpdateToken,
  pushRideOffer,
} from '@/lib/vtc-push.server';

const LIVE_ACTIVITY_TEST_DRIVER_ID = 'a0c1029a-73e0-448a-8451-a2e997f608fc';
const NOW = Date.now();
const token = 'ab'.repeat(32);
const ride = {
  id: '6f1f0cf5-2d0d-4db2-a8f1-2f2d64305ef5',
  is_test: true,
  status: 'searching',
  rider_id: 'admin',
  offer_expires_at: new Date(NOW + 60_000).toISOString(),
  fare: { driverEarnings: 12.4 },
  declined: [],
};

function selectQuery(rows) {
  const query = {
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    gt: vi.fn(() => query),
    gte: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    maybeSingle: vi.fn(async () => ({ data: rows[0] || null, error: null })),
    then: (resolve) => Promise.resolve({ data: rows, error: null }).then(resolve),
  };
  return query;
}

beforeEach(() => {
  vi.stubEnv('APNS_KEY_ID', 'KEY123');
  vi.stubEnv('APNS_TEAM_ID', 'TEAM123');
  vi.stubEnv('APNS_PRIVATE_KEY', Buffer.from('test-key').toString('base64'));
  vi.stubEnv('APNS_ENV', 'sandbox');
  vi.spyOn(crypto.subtle, 'importKey').mockResolvedValue({});
  vi.spyOn(crypto.subtle, 'sign').mockResolvedValue(new Uint8Array([1, 2, 3]).buffer);
  // Comme sur le serveur en ligne : l’envoi passe par fetch, observable ici.
  vi.stubGlobal('navigator', { userAgent: 'Cloudflare-Workers' });
  vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response('', { status: 200 })));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('envoi Apple Dynamic Island', () => {
  it('ferme tous les jetons de l’offre avec une disparition immédiate', async () => {
    const deleted = vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })) }));
    const admin = { from: vi.fn(() => ({ select: () => selectQuery([{ token, user_id: 'driver', ride_id: ride.id }]), delete: deleted })) };
    await endRideOfferLiveActivities(admin, ride.id);
    const [, init] = fetch.mock.calls[0];
    expect(JSON.parse(init.body).aps.event).toBe('end');
    expect(JSON.parse(init.body).aps['dismissal-date']).toBeTypeOf('number');
    expect(deleted).toHaveBeenCalledOnce();
  });

  it('ferme immédiatement un jeton reçu après la fin de l’offre', async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const deleted = vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) })) }));
    const admin = {
      from: vi.fn((table) => table === 'rides'
        ? { select: () => ({ eq: () => ({ maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) }) }) }
        : { upsert, select: () => selectQuery([{ token, user_id: LIVE_ACTIVITY_TEST_DRIVER_ID, ride_id: ride.id }]), delete: deleted }),
    };
    const result = await registerLiveActivityUpdateToken(admin, {
      userId: LIVE_ACTIVITY_TEST_DRIVER_ID,
      deviceId: 'device_1234567890abcdef',
      rideId: ride.id,
      activityId: 'activity-1',
      token,
    });
    expect(result).toEqual({ ok: true, closing: true });
    expect(upsert).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.calls[0][1].body).aps.event).toBe('end');
  });
});

describe('une alerte par appareil', () => {
  async function setup(liveRows = true, known = false) {
    const deviceId = await pushDeviceId(token);
    const drivers = [{ user_id: LIVE_ACTIVITY_TEST_DRIVER_ID, islandDevices: known ? [deviceId] : null }];
    const admin = { from: vi.fn((table) => ({ select: () => selectQuery(table === 'drivers' ? drivers : table === 'push_tokens'
      ? [{ token, user_id: LIVE_ACTIVITY_TEST_DRIVER_ID }, { token: 'cd'.repeat(32), user_id: LIVE_ACTIVITY_TEST_DRIVER_ID }]
      : table === 'live_activity_start_tokens' && liveRows ? [{ token: 'ef'.repeat(32), user_id: LIVE_ACTIVITY_TEST_DRIVER_ID, device_id: deviceId }] : []) })) };
    return admin;
  }
  const kinds = () => fetch.mock.calls.map(([, init]) => init.headers['apns-push-type']).sort();
  it('carte jamais encore affichée par ce téléphone : la notification classique part aussi', async () => {
    await pushRideOffer(await setup(), ride, [LIVE_ACTIVITY_TEST_DRIVER_ID]);
    expect(kinds()).toEqual(['alert', 'alert', 'liveactivity']);
    const [url, init] = fetch.mock.calls.find(([, { headers }]) => headers['apns-push-type'] === 'liveactivity');
    expect(url).toContain('ef'.repeat(32));
    expect(init.headers['apns-topic']).toBe('fr.strasdrive.ios.push-type.liveactivity');
    expect(JSON.parse(init.body).aps['attributes-type']).toBe('GenericAttributes');
  });
  it('carte déjà affichée par ce téléphone : elle remplace la notification, l’autre téléphone garde la sienne', async () => {
    await pushRideOffer(await setup(true, true), ride, [LIVE_ACTIVITY_TEST_DRIVER_ID]);
    expect(kinds()).toEqual(['alert', 'liveactivity']);
  });
  it('conserve les notifications classiques sans activité compatible', async () => {
    await pushRideOffer(await setup(false), ride, [LIVE_ACTIVITY_TEST_DRIVER_ID]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls.every(([, init]) => init.headers['apns-push-type'] === 'alert')).toBe(true);
  });
  it('envoie le son Gold via APNs et le canal Gold via FCM au seul chauffeur ciblé', async () => {
    vi.stubEnv('LOVABLE_API_KEY', 'test-app');
    vi.stubEnv('FIREBASE_MESSAGING_API_KEY', 'test-connection');
    const destinationRide = {
      ...ride, is_test: false, dispatch_phase: 'destination', offer_driver_id: 'target',
    };
    const admin = {
      from: vi.fn((table) => ({
        select: (columns) => {
          const query = selectQuery(table === 'rides' && columns === 'id' ? [{ id: ride.id }] : []);
          if (table === 'push_tokens') {
            query.in = (_column, ids) => {
              expect(ids).toEqual(['target']);
              return selectQuery([{ token, user_id: 'target' }, { token: 'fcm-test-token', user_id: 'target' }]);
            };
          }
          return query;
        },
      })),
    };
    await pushRideOffer(admin, destinationRide, ['target', 'other', 'target']);
    expect(fetch).toHaveBeenCalledTimes(2);
    const [, apns] = fetch.mock.calls.find(([url]) => url.includes('push.apple.com'));
    const [, fcm] = fetch.mock.calls.find(([url]) => url.includes('firebase_messaging'));
    expect(JSON.parse(apns.body).aps.sound).toBe('destination_gold.wav');
    expect(JSON.parse(fcm.body).message.android.notification.channel_id).toBe('destination_offers_gold');

    admin.from.mockImplementation((table) => ({ select: () => selectQuery(
      table === 'push_tokens' ? [{ token, user_id: 'target' }] : [],
    ) }));
    fetch.mockClear();
    await pushRideOffer(admin, destinationRide, ['target']);
    expect(fetch).not.toHaveBeenCalled();
  });
});

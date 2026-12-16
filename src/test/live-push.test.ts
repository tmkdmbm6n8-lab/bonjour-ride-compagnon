import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveTopic, livePayload, publishLive, offeredDriverIds, liveConnection } from '@/lib/live-push.server';

afterEach(() => vi.unstubAllEnvs());

describe('canal temps réel', () => {
  it('sujet stable, différent par utilisateur et impossible à déduire sans le secret', () => {
    const a = liveTopic('user-a', 'secret'), b = liveTopic('user-b', 'secret');
    expect(a).toBe(liveTopic('user-a', 'secret'));
    expect(a).not.toBe(b);
    expect(a).not.toContain('user-a');
    expect(liveTopic('user-a', 'other')).not.toBe(a);
    expect(liveTopic('', 'secret')).toBeNull();
  });
  it('ne transporte que des identifiants et des états, jamais d’adresse ni de prix', () => {
    expect(livePayload({ rideId: 'r', status: 'accepted', pickup: { address: 'x' }, total: 12, name: 'Léa', nextAt: null, lat: 48.5, lng: 7.7 }))
      .toEqual({ rideId: 'r', status: 'accepted', nextAt: null, lat: 48.5, lng: 7.7 });
  });
  it('publie un message par destinataire unique, sans jamais lever d’erreur', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://p.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_x');
    const fetcher = vi.fn().mockResolvedValue({ ok: true });
    const res = await publishLive(['a', 'a', 'b', null], 'offer', { rideId: 'r', pickup: 'secret' }, fetcher);
    expect(res.sent).toBe(2);
    const call = fetcher.mock.calls[0];
    if (!call) throw new Error('Aucun appel de publication enregistré');
    const [url, init] = call;
    expect(url).toBe('https://p.supabase.co/realtime/v1/api/broadcast');
    expect(init.headers.Authorization).toBeUndefined();
    const body = JSON.parse(init.body);
    expect(body.messages).toHaveLength(2);
    expect(body.messages[0].payload.pickup).toBeUndefined();
    expect(body.messages[0].topic).toBe(liveTopic('a', 'sb_secret_x'));
    const failing = vi.fn().mockRejectedValue(new Error('réseau'));
    await expect(publishLive(['a'], 'offer', {}, failing)).resolves.toEqual({ sent: 0 });
    expect(await publishLive([], 'offer', {}, fetcher)).toEqual({ sent: 0 });
  });
  it('liste des chauffeurs qui ont reçu une offre et connexion fournie à l’app', () => {
    expect(offeredDriverIds({ dispatch_windows: { offers: { d1: {}, d2: {} } } })).toEqual(['d1', 'd2']);
    expect(offeredDriverIds(null)).toEqual([]);
    vi.stubEnv('SUPABASE_URL', 'https://p.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_x');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sb_secret_x');
    expect(liveConnection('u')).toEqual({ url: 'https://p.supabase.co', key: 'sb_publishable_x', topic: liveTopic('u', 'sb_secret_x'), fallbackPollSeconds: 30 });
  });
});

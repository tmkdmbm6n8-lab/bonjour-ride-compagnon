import { describe, expect, it } from 'vitest';
import type { Json } from '@/integrations/supabase/types';
const enabled = process.env['RUN_DISPATCH_DATABASE_TESTS'] === '1';
const id = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const windows = { version: 2, offers: { [id]: {
  group: 'close', issuedAt: '2026-12-08T12:00:00.000Z', expiresAt: '2026-12-08T12:00:10.000Z',
}, [other]: { group: 'general', issuedAt: '2026-12-08T12:00:03.000Z', expiresAt: '2026-12-08T12:00:13.000Z' } } };
async function check(driver: string, now: string, declined: string[] = [], state: Json = windows) {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');
  const result = await supabaseAdmin.rpc('individual_dispatch_offer_open', {
    _windows: state, _driver: driver, _declined: declined, _now: now,
  });
  expect(result.error).toBeNull();
  return result.data;
}
describe.skipIf(!enabled)('SQL réel — fenêtre individuelle d’acceptation, sans écriture', () => {
  it('autorise le proche à 9,999 secondes', async () => {
    expect(await check(id, '2026-12-08T12:00:09.999Z')).toBe(true);
  });
  it('refuse le proche exactement à 10 secondes', async () => {
    expect(await check(id, '2026-12-08T12:00:10.000Z')).toBe(false);
  });
  it('autorise le général à 12,999 secondes', async () => {
    expect(await check(other, '2026-12-08T12:00:12.999Z')).toBe(true);
  });
  it('refuse le général exactement à 13 secondes', async () => {
    expect(await check(other, '2026-12-08T12:00:13.000Z')).toBe(false);
  });
  it('refuse le général avant son émission à 3 secondes', async () => {
    expect(await check(other, '2026-12-08T12:00:02.999Z')).toBe(false);
  });
  it('refuse une offre déjà refusée', async () => {
    expect(await check(id, '2026-12-08T12:00:05.000Z', [id])).toBe(false);
  });
  it('refuse une offre manquante', async () => {
    expect(await check(id, '2026-12-08T12:00:05.000Z', [], { version: 2, offers: {} })).toBe(false);
  });
  it('refuse une offre sans expiration', async () => {
    expect(await check(id, '2026-12-08T12:00:05.000Z', [], { version: 2,
      offers: { [id]: { issuedAt: '2026-12-08T12:00:00.000Z' } } })).toBe(false);
  });
});

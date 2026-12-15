import { describe, expect, it } from 'vitest';
import { nextPollDelay } from '@/lib/live-poll';
const now = Date.parse('2026-12-16T00:00:00Z');
describe('cadence avec canal temps réel', () => {
  it('sans canal : cadence historique 2,5 s', () => {
    expect(nextPollDelay({ live: false, view: 'driver', status: null, nextAt: null, now })).toBe(2500);
  });
  it('au repos : secours toutes les 30 s', () => {
    expect(nextPollDelay({ live: true, view: 'driver', status: null, nextAt: null, now })).toBe(30000);
  });
  it('fin de fenêtre connue : rappel juste après l’échéance', () => {
    expect(nextPollDelay({ live: true, view: 'rider', status: 'searching', nextAt: new Date(now + 10000).toISOString(), now })).toBe(10300);
    expect(nextPollDelay({ live: true, view: 'rider', status: 'searching', nextAt: new Date(now - 5000).toISOString(), now })).toBe(500);
  });
  it('course en cours : 5 s côté client (voiture sur la carte), 10 s côté chauffeur', () => {
    expect(nextPollDelay({ live: true, view: 'rider', status: 'accepted', nextAt: null, now })).toBe(5000);
    expect(nextPollDelay({ live: true, view: 'driver', status: 'in_progress', nextAt: null, now })).toBe(10000);
  });
});

import { describe, expect, it } from 'vitest';
import { nextPollDelay, shouldSendFix } from '@/lib/live-poll';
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
  it('course en cours : secours 20 s côté client (la voiture arrive par le canal), 30 s côté chauffeur', () => {
    expect(nextPollDelay({ live: true, view: 'rider', status: 'accepted', nextAt: null, now })).toBe(20000);
    expect(nextPollDelay({ live: true, view: 'driver', status: 'in_progress', nextAt: null, now })).toBe(30000);
  });
  it('positions GPS : 4 s en course, sinon 15 s ou 150 m', () => {
    const last = { lat: 48.58, lng: 7.75 }, near = { lat: 48.5805, lng: 7.75 }, far = { lat: 48.582, lng: 7.75 };
    expect(shouldSendFix({ now, lastAt: 0, last: null, point: near, riding: false })).toBe(true);
    expect(shouldSendFix({ now, lastAt: now - 3000, last, point: near, riding: true })).toBe(false);
    expect(shouldSendFix({ now, lastAt: now - 4000, last, point: near, riding: true })).toBe(true);
    expect(shouldSendFix({ now, lastAt: now - 10000, last, point: near, riding: false })).toBe(false);
    expect(shouldSendFix({ now, lastAt: now - 10000, last, point: far, riding: false })).toBe(true);
    expect(shouldSendFix({ now, lastAt: now - 15000, last, point: near, riding: false })).toBe(true);
  });
});

// Persisted recipients are immutable: a driver's turn is never renewed or extended.
// Uber-style sequential dispatch: one driver at a time, nearest first, for SEQUENTIAL_OFFER_SECONDS,
// then the next one, at most MAX_SEQUENTIAL_OFFERS drivers. Offering each ride to every available
// driver at once woke hundreds of phones per ride and saturated the server (load test, Dec 2026).
export const SEQUENTIAL_OFFER_SECONDS = 15;
export const MAX_SEQUENTIAL_OFFERS = 10;
// Priority drivers keep their head start, one at a time too: the nearest priority driver first, at most
// MAX_PRIORITY_TURNS of them (offering every ride to all of them at once woke ~20 phones per ride).
export const PRIORITY_OFFER_SECONDS = 15;
export const MAX_PRIORITY_TURNS = 3;
const iso = (ms) => new Date(ms).toISOString();

export function individualOffer(ride, driverId) {
  return ride?.dispatch_windows?.version === 2
    ? ride.dispatch_windows.offers?.[driverId] || null : null;
}

export function individualDeadline(ride, driverId) {
  if (ride?.dispatch_windows?.version === 2 && ['priority', 'nearest', 'broadcast'].includes(ride.dispatch_phase)) {
    return individualOffer(ride, driverId)?.expiresAt || null;
  }
  return ride?.offer_expires_at || null;
}

export function individualSecondsLeft(ride, driverId, now = Date.now()) {
  const deadline = individualDeadline(ride, driverId);
  return deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000)) : 0;
}

export function nextDispatchDeadline(ride) {
  if (ride?.status !== 'searching') return null;
  if (ride.dispatch_windows?.version !== 2) return null;
  // Rides planned before the sequential dispatch still carry their broadcast schedule.
  if (ride.dispatch_phase === 'nearest' && ride.dispatch_windows.broadcastDueAt) return ride.dispatch_windows.broadcastDueAt;
  return ride.offer_expires_at;
}

/** pool is already filtered by the existing class, preference, cash and fair-share policy;
 * orderedIds lists its drivers nearest first. */
export function planIndividualWindows(ride, pool, orderedIds, now) {
  const state = ride.dispatch_windows;
  const offers = { ...(state.offers || {}) };
  const phase = ride.dispatch_phase;
  const live = (id) => Boolean(offers[id]) && Date.parse(offers[id].expiresAt) > now;
  const inPool = (id) => pool.some((d) => d.user_id === id);
  const finish = () => ({ status: 'no_drivers', dispatch_phase: null,
    offer_driver_id: null, offer_expires_at: null, dispatch_windows: { ...state, offers } });
  // Rides planned before the sequential dispatch finish their broadcast as they were.
  if (phase === 'broadcast') return Date.parse(ride.offer_expires_at) <= now ? finish() : null;
  if (phase === 'priority' && pool.some((d) => offers[d.user_id]?.group === 'priority' && live(d.user_id))) return null;
  if (!phase || phase === 'destination' || phase === 'private' || phase === 'priority') {
    const turns = Object.values(offers).filter((offer) => offer.group === 'priority').length;
    const nextPriority = turns < MAX_PRIORITY_TURNS
      ? orderedIds.find((id) => !offers[id] && pool.some((d) => d.user_id === id && d.is_priority)) : null;
    if (nextPriority) {
      offers[nextPriority] = { group: 'priority', issuedAt: iso(now), expiresAt: iso(now + PRIORITY_OFFER_SECONDS * 1000) };
      return { dispatch_phase: 'priority', offer_driver_id: nextPriority,
        offer_expires_at: iso(now + PRIORITY_OFFER_SECONDS * 1000), dispatch_windows: { ...state, offers } };
    }
  }
  // The current driver still has his turn: nothing changes until he answers or his turn ends.
  if (phase === 'nearest' && ride.offer_driver_id && inPool(ride.offer_driver_id) && live(ride.offer_driver_id)) return null;
  const tried = Object.values(offers).filter((offer) => offer.group === 'next').length;
  if (tried >= MAX_SEQUENTIAL_OFFERS) return finish();
  const nextId = orderedIds.find((id) => !offers[id] && inPool(id));
  if (!nextId) return finish();
  offers[nextId] = { group: 'next', issuedAt: iso(now), expiresAt: iso(now + SEQUENTIAL_OFFER_SECONDS * 1000) };
  return { dispatch_phase: 'nearest', offer_driver_id: nextId,
    offer_expires_at: iso(now + SEQUENTIAL_OFFER_SECONDS * 1000), dispatch_windows: { ...state, offers } };
}

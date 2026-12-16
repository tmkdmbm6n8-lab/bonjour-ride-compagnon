// Persisted recipients are immutable: a driver's turn is never renewed or extended.
// Uber-style sequential dispatch: one driver at a time, nearest first, for SEQUENTIAL_OFFER_SECONDS,
// then the next one, at most MAX_SEQUENTIAL_OFFERS drivers. Offering each ride to every available
// driver at once woke hundreds of phones per ride and saturated the server (load test, Dec 2026).
// 20 s leaves a phone on a mobile network time to receive, read and accept its turn.
export const SEQUENTIAL_OFFER_SECONDS = 20;
export const MAX_SEQUENTIAL_OFFERS = 8;
// Priority drivers keep their head start, one at a time too: the nearest priority driver first, at most
// MAX_PRIORITY_TURNS of them (offering every ride to all of them at once woke ~20 phones per ride).
export const PRIORITY_OFFER_SECONDS = 20;
export const MAX_PRIORITY_TURNS = 3;
// When every remaining driver is busy with another ride's turn, the ride waits for one to be freed,
// re-checking every HOLD_RECHECK_SECONDS, for at most MAX_HOLD_SECONDS in all.
export const HOLD_RECHECK_SECONDS = 10;
export const MAX_HOLD_SECONDS = 60;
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
 * orderedIds lists the drivers who may get a turn now, best first; priorityIds the priority drivers
 * among them close enough for a head start (all priority drivers of orderedIds when omitted). */
export function planIndividualWindows(ride, pool, orderedIds, now, priorityIds = null, waitingIds = []) {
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
    const eligible = priorityIds || orderedIds.filter((id) => pool.some((d) => d.user_id === id && d.is_priority));
    const nextPriority = turns < MAX_PRIORITY_TURNS ? eligible.find((id) => !offers[id]) : null;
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
  if (!nextId) {
    // Untried drivers are only busy with another ride's turn: wait for one, within a bound.
    const holdingSince = state.holdingSince ? Date.parse(state.holdingSince) : now;
    if (waitingIds.some((id) => !offers[id]) && now - holdingSince < MAX_HOLD_SECONDS * 1000) {
      return { dispatch_phase: 'nearest', offer_driver_id: null,
        offer_expires_at: iso(now + HOLD_RECHECK_SECONDS * 1000),
        dispatch_windows: { ...state, offers, holdingSince: iso(holdingSince) } };
    }
    return finish();
  }
  offers[nextId] = { group: 'next', issuedAt: iso(now), expiresAt: iso(now + SEQUENTIAL_OFFER_SECONDS * 1000) };
  const rest = { ...state };
  delete rest.holdingSince;
  return { dispatch_phase: 'nearest', offer_driver_id: nextId,
    offer_expires_at: iso(now + SEQUENTIAL_OFFER_SECONDS * 1000), dispatch_windows: { ...rest, offers } };
}

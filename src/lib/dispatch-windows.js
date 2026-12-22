// Persisted recipients are immutable: a driver's turn is never renewed or extended.
// Dispatch by waves (owner's choice, Dec 2026): the nearest driver has the ride alone for SOLO_SECONDS,
// then the next one is added every JOIN_EVERY_SECONDS, up to WAVE_SIZE phones, and the first to accept
// wins; the drivers see it end WAVE_SECONDS after it started. With nobody, a new wave starts with the next
// drivers. Never every driver at once: that woke hundreds of phones per ride and saturated the server
// (load test, Dec 2026). The notification's « Accepter » button makes a 5 s head start enough.
export const SOLO_SECONDS = 5;
export const JOIN_EVERY_SECONDS = 5;
export const WAVE_SECONDS = 15;
export const WAVE_SIZE = 3;
// The phone's countdown ends this long before the server really closes the turn: a tap on the last second
// still has time to travel and be checked. Never shown to the driver.
export const ANSWER_GRACE_SECONDS = 3;
export const SEQUENTIAL_OFFER_SECONDS = WAVE_SECONDS;
export const MAX_SEQUENTIAL_OFFERS = 9;
// Priority drivers within reach keep their head start (owner's choice): the nearest one has the ride alone
// for PRIORITY_SOLO_SECONDS, then the nearest ordinary drivers join PRIORITY_JOIN_EVERY_SECONDS apart,
// still within the same 15 s and 3 phones.
export const PRIORITY_SOLO_SECONDS = 10;
export const PRIORITY_JOIN_EVERY_SECONDS = 2;
export const PRIORITY_OFFER_SECONDS = WAVE_SECONDS;
export const MAX_PRIORITY_TURNS = 1;
// When every remaining driver is busy with another ride's turn, the ride waits for one to be freed,
// re-checking every HOLD_RECHECK_SECONDS, for at most MAX_HOLD_SECONDS in all.
export const HOLD_RECHECK_SECONDS = 10;
export const MAX_HOLD_SECONDS = 60;
// Even with an empty pool, a brand-new ride waits this long before "no driver", so a driver who just
// came online (not yet in the pool) still gets it instead of an instant failure (load test, Dec 2026).
export const NO_DRIVER_GRACE_SECONDS = 15;
// Nobody advanced this search for that long (rider app closed, no driver online): it is over. Without this,
// the ride stayed "searching" for ever and went to the next driver who came online, hours later.
export const ABANDONED_SEARCH_MS = 3 * 60 * 1000;
// A search with no step yet has only its creation date, and a released chained ride keeps an old one.
export const UNPLANNED_SEARCH_MS = 2 * 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();

export function isAbandonedSearch(ride, now = Date.now()) {
  if (ride?.status !== 'searching') return false;
  const step = Date.parse(ride.offer_expires_at || '');
  if (Number.isFinite(step)) return now - step > ABANDONED_SEARCH_MS;
  const since = Math.max(Date.parse(ride.created_at || '') || 0, Date.parse(ride.cancellation_v2?.at || '') || 0);
  return since > 0 && now - since > UNPLANNED_SEARCH_MS;
}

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

/** The date the driver sees: his real deadline minus the answer grace. */
export function answerDeadline(ride, driverId) {
  const deadline = individualDeadline(ride, driverId);
  if (!deadline) return null;
  const graced = ride.is_test || ride.dispatch_windows?.version === 2 || ['private', 'destination'].includes(ride.dispatch_phase);
  return graced ? iso(Date.parse(deadline) - ANSWER_GRACE_SECONDS * 1000) : deadline;
}

export function individualSecondsLeft(ride, driverId, now = Date.now()) {
  const deadline = answerDeadline(ride, driverId);
  return deadline ? Math.max(0, Math.ceil((Date.parse(deadline) - now) / 1000)) : 0;
}

export function nextDispatchDeadline(ride) {
  if (ride?.status !== 'searching') return null;
  if (ride.dispatch_windows?.version !== 2) return null;
  // Rides planned before the sequential dispatch still carry their broadcast schedule.
  if (ride.dispatch_phase === 'nearest' && ride.dispatch_windows.broadcastDueAt) return ride.dispatch_windows.broadcastDueAt;
  return ride.offer_expires_at;
}

/** Drivers of the ride whose turn is still open (at most WAVE_SIZE at a time). */
export function liveOfferIds(ride, now = Date.now()) {
  const offers = ride?.dispatch_windows?.version === 2 ? ride.dispatch_windows.offers || {} : {};
  return Object.keys(offers).filter((id) => Date.parse(offers[id].issuedAt) <= now && Date.parse(offers[id].expiresAt) > now);
}

/** pool is already filtered by the existing class, preference, cash and fair-share policy;
 * orderedIds lists the drivers who may get a turn now, best first; priorityIds the priority drivers
 * among them close enough for a head start (all priority drivers of orderedIds when omitted). */
export function planIndividualWindows(ride, pool, orderedIds, now, priorityIds = null, waitingIds = []) {
  const state = ride.dispatch_windows;
  const offers = { ...(state.offers || {}) };
  const phase = ride.dispatch_phase;
  const inPool = (id) => pool.some((d) => d.user_id === id);
  const finish = () => ({ status: 'no_drivers', dispatch_phase: null,
    offer_driver_id: null, offer_expires_at: null, dispatch_windows: { ...state, offers } });
  // Rides planned before the sequential dispatch finish their broadcast as they were.
  if (phase === 'broadcast') return Date.parse(ride.offer_expires_at) <= now ? finish() : null;
  const wave = state.wave && Date.parse(state.wave.endsAt) > now ? state.wave : null;
  const members = wave ? Object.keys(offers).filter((id) => offers[id].wave === wave.id) : [];
  const liveMembers = members.filter((id) => inPool(id) && Date.parse(offers[id].expiresAt) > now);
  const withWave = (patch, nextWave) => {
    const rest = { ...state, offers };
    delete rest.holdingSince;
    return { ...patch, dispatch_windows: { ...rest, wave: nextWave } };
  };
  // The current wave goes on while one of its drivers can still accept: add the next driver when due.
  if (wave && liveMembers.length) {
    const joinAt = Date.parse(wave.nextJoinAt || wave.endsAt);
    if (members.length >= WAVE_SIZE || joinAt > now) {
      const due = members.length >= WAVE_SIZE ? wave.endsAt : iso(Math.min(joinAt, Date.parse(wave.endsAt)));
      return due === ride.offer_expires_at ? null : { offer_expires_at: due };
    }
    // Drivers who join a wave are always ordinary drivers, nearest first (also after a priority driver).
    const tried = Object.values(offers).filter((offer) => offer.group === 'next').length;
    const nextId = tried < MAX_SEQUENTIAL_OFFERS ? orderedIds.find((id) => !offers[id] && inPool(id)) : null;
    if (!nextId) return { offer_expires_at: wave.endsAt, dispatch_windows: { ...state, offers, wave: { ...wave, nextJoinAt: wave.endsAt } } };
    offers[nextId] = { group: 'next', wave: wave.id, issuedAt: iso(now), expiresAt: wave.endsAt };
    const full = members.length + 1 >= WAVE_SIZE;
    const every = wave.group === 'priority' ? PRIORITY_JOIN_EVERY_SECONDS : JOIN_EVERY_SECONDS;
    const nextJoinAt = full ? wave.endsAt : iso(Math.min(now + every * 1000, Date.parse(wave.endsAt)));
    return withWave({ offer_expires_at: nextJoinAt }, { ...wave, nextJoinAt });
  }
  // New wave: priority drivers within reach first (one wave), then the nearest drivers.
  const startWave = (group, id) => {
    const waveId = `w${Object.values(offers).filter((offer) => offer.wave).length + 1}-${now}`;
    const endsAt = iso(now + (WAVE_SECONDS + ANSWER_GRACE_SECONDS) * 1000);
    const nextJoinAt = iso(now + (group === 'priority' ? PRIORITY_SOLO_SECONDS : SOLO_SECONDS) * 1000);
    offers[id] = { group, wave: waveId, issuedAt: iso(now), expiresAt: endsAt };
    return withWave({ dispatch_phase: group === 'priority' ? 'priority' : 'nearest', offer_driver_id: id, offer_expires_at: nextJoinAt },
      { id: waveId, group, endsAt, nextJoinAt });
  };
  const priorityTried = Object.values(offers).filter((offer) => offer.group === 'priority').length;
  if (!phase || phase === 'destination' || phase === 'private' || (phase === 'priority' && priorityTried === 0)) {
    const eligible = priorityIds || orderedIds.filter((id) => pool.some((d) => d.user_id === id && d.is_priority));
    const nextPriority = priorityTried < MAX_PRIORITY_TURNS ? eligible.find((id) => !offers[id] && inPool(id)) : null;
    if (nextPriority) return startWave('priority', nextPriority);
  }
  const tried = Object.values(offers).filter((offer) => offer.group === 'next').length;
  if (tried >= MAX_SEQUENTIAL_OFFERS) return finish();
  const nextId = orderedIds.find((id) => !offers[id] && inPool(id));
  if (!nextId) {
    // Untried drivers are only busy with another ride's turn (wait up to MAX_HOLD), or the pool is still
    // empty just after booking (wait the short grace, for a driver coming online). Either way, hold.
    const holdingSince = state.holdingSince ? Date.parse(state.holdingSince) : now;
    const bound = waitingIds.some((id) => !offers[id]) ? MAX_HOLD_SECONDS : NO_DRIVER_GRACE_SECONDS;
    if (now - holdingSince < bound * 1000) {
      return { dispatch_phase: 'nearest', offer_driver_id: null,
        offer_expires_at: iso(now + HOLD_RECHECK_SECONDS * 1000),
        dispatch_windows: { ...state, offers, wave: null, holdingSince: iso(holdingSince) } };
    }
    return finish();
  }
  return startWave('next', nextId);
}

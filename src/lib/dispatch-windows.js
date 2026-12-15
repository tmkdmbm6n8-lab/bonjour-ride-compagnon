// Persisted recipients are immutable: moving to broadcast never renews an offer.
// Close drivers get a 10 s head start, then everyone has 30 s; close offers last until the end.
// The former 3 s / 13 s windows closed before most drivers could even see the offer (load test, Dec 2026).
export const CLOSE_EXCLUSIVE_SECONDS = 10;
export const GENERAL_OFFER_SECONDS = 30;
export const CLOSE_OFFER_SECONDS = CLOSE_EXCLUSIVE_SECONDS + GENERAL_OFFER_SECONDS;
export const OVERLAP_TOTAL_SECONDS = CLOSE_OFFER_SECONDS;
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
  if (ride.dispatch_phase === 'nearest') return ride.dispatch_windows.broadcastDueAt;
  return ride.offer_expires_at;
}

/** pool is already filtered by the existing class, preference, cash and fair-share policy. */
export function planIndividualWindows(ride, pool, closeIds, now) {
  const state = ride.dispatch_windows;
  const offers = { ...(state.offers || {}) };
  const phase = ride.dispatch_phase;
  const liveGroup = (group) => pool.some((d) => offers[d.user_id]?.group === group
    && Date.parse(offers[d.user_id].expiresAt) > now);
  const issue = (drivers, group, start, seconds) => {
    for (const d of drivers) {
      if (!offers[d.user_id]) offers[d.user_id] = {
        group, issuedAt: iso(start), expiresAt: iso(start + seconds * 1000),
      };
    }
  };
  const finish = () => ({ status: 'no_drivers', dispatch_phase: null,
    offer_driver_id: null, offer_expires_at: null, dispatch_windows: { ...state, offers } });
  const broadcast = (start) => {
    issue(pool, 'general', start, GENERAL_OFFER_SECONDS);
    // The final deadline is the general window, not a new deadline for close drivers.
    return { dispatch_phase: 'broadcast', offer_driver_id: null,
      offer_expires_at: iso(start + GENERAL_OFFER_SECONDS * 1000),
      dispatch_windows: { ...state, offers, broadcastStartedAt: iso(start) } };
  };
  if (phase === 'broadcast') {
    return Date.parse(ride.offer_expires_at) <= now ? finish() : null;
  }
  if (phase === 'nearest') {
    const due = Date.parse(state.broadcastDueAt);
    if (now < due && liveGroup('close')) return null;
    // Late retries use the persisted target time, never extend the total beyond OVERLAP_TOTAL_SECONDS.
    const start = Math.min(now, due);
    const patch = broadcast(start);
    return start + GENERAL_OFFER_SECONDS * 1000 <= now ? finish() : patch;
  }
  if (phase === 'priority' && liveGroup('priority')) return null;
  if (!phase || phase === 'destination' || phase === 'private') {
    const priority = pool.filter((d) => d.is_priority && !offers[d.user_id]);
    if (priority.length) {
      issue(priority, 'priority', now, 45);
      return { dispatch_phase: 'priority', offer_driver_id: null,
        offer_expires_at: iso(now + 45000), dispatch_windows: { ...state, offers } };
    }
  }
  const close = pool.filter((d) => closeIds.includes(d.user_id) && !offers[d.user_id]);
  if (!close.length) return pool.some((d) => !offers[d.user_id]) ? broadcast(now) : finish();
  issue(close, 'close', now, CLOSE_OFFER_SECONDS);
  return { dispatch_phase: 'nearest', offer_driver_id: close[0]?.user_id || null,
    offer_expires_at: iso(now + CLOSE_OFFER_SECONDS * 1000),
    dispatch_windows: { ...state, offers, closeStartedAt: iso(now),
      broadcastDueAt: iso(now + CLOSE_EXCLUSIVE_SECONDS * 1000) } };
}
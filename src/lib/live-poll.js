// Polling cadence once the live channel is up (pure, unit-tested). Without the channel the app
// keeps its historical 2.5 s cadence, so a blocked WebSocket never degrades the service.
export const LEGACY_POLL_MS = 2500;
export const FALLBACK_POLL_MS = 30000;
export const RIDER_ACTIVE_POLL_MS = 5000; // the rider watches the car move on the map
export const DRIVER_ACTIVE_POLL_MS = 10000;
const ACTIVE = ["accepted", "arrived", "in_progress"];

/** Delay before the next refresh: at the next deadline when one is known, else a slow fallback. */
export function nextPollDelay({ live, view, status, nextAt, now = Date.now() }) {
  if (!live) return LEGACY_POLL_MS;
  let delay = FALLBACK_POLL_MS;
  if (ACTIVE.includes(status)) delay = view === "driver" ? DRIVER_ACTIVE_POLL_MS : RIDER_ACTIVE_POLL_MS;
  const due = Date.parse(nextAt || "");
  if (Number.isFinite(due)) delay = Math.min(delay, Math.max(500, due - now + 300));
  return delay;
}

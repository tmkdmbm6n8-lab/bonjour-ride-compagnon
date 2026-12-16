// Polling cadence once the live channel is up (pure, unit-tested). Without the channel the app
// keeps its historical 2.5 s cadence, so a blocked WebSocket never degrades the service.
export const LEGACY_POLL_MS = 2500;
export const FALLBACK_POLL_MS = 60000;
// During a ride the car's position and every change arrive on the live channel: polling is a fallback.
export const RIDER_ACTIVE_POLL_MS = 20000;
export const DRIVER_ACTIVE_POLL_MS = 30000;
// GPS fixes sent to the server: every 5 s during a ride, else every 30 s or after 300 m. The server answers
// about 80 requests/s through the Lovable Cloud gateway (load test, Dec 2026): every request counts.
export const RIDE_FIX_MS = 5000;
export const IDLE_FIX_MS = 30000;
export const IDLE_FIX_METERS = 300;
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

const meters = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};

/**
 * Whether a new GPS fix should be sent to the server now.
 * @param {{ now?: number, lastAt?: number, last?: { lat: number, lng: number } | null, point: { lat: number, lng: number }, riding: boolean }} options
 */
export function shouldSendFix({ now = Date.now(), lastAt = 0, last = null, point, riding }) {
  if (!lastAt || !last) return true;
  if (riding) return now - lastAt >= RIDE_FIX_MS;
  return now - lastAt >= IDLE_FIX_MS || meters(last, point) >= IDLE_FIX_METERS;
}

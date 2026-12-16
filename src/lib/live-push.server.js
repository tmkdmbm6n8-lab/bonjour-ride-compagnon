// Server → app wake-up channel (Supabase Realtime broadcast), the "push, don't poll" model.
// Each user listens on one topic derived from a server secret, so topics cannot be guessed from a
// user id, and payloads carry only identifiers, states and, for the rider of a ride, the car's position
// (never addresses, names or prices):
// the app fetches the details through the authenticated API when woken. Apps keep a slow fallback
// poll, so a lost message only delays an update, it never loses it.
import { createHmac } from "node:crypto";

export const LIVE_FALLBACK_POLL_SECONDS = 30;

function topicSecret() {
  return process.env["LIVE_TOPIC_SECRET"] || process.env["SUPABASE_SERVICE_ROLE_KEY"] || "";
}

/** Private topic name of one user (stable while the server secret is unchanged). */
export function liveTopic(userId, secret = topicSecret()) {
  if (!userId || !secret) return null;
  return `sd-live:${createHmac("sha256", secret).update(String(userId)).digest("hex").slice(0, 40)}`;
}

/** What an app needs to open its channel: the public project URL and publishable key, and its topic. */
export function liveConnection(userId) {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  const topic = liveTopic(userId);
  if (!url || !key || !topic) return null;
  return { url, key, topic, fallbackPollSeconds: LIVE_FALLBACK_POLL_SECONDS };
}

// Plus the car's position, sent only to the rider of that ride (who already sees it in the app).
const SAFE_KEYS = new Set(["rideId", "status", "phase", "nextAt", "expiresAt", "lat", "lng", "heading"]);

/** Keeps only identifiers and states in a payload. */
export function livePayload(payload = {}) {
  const out = {};
  for (const [key, value] of Object.entries(payload || {})) {
    if (SAFE_KEYS.has(key) && (typeof value === "string" || typeof value === "number" || value === null)) out[key] = value;
  }
  return out;
}

/** Wakes the given users' apps. Best effort: never throws and waits at most 1.5 s. */
export async function publishLive(userIds, event, payload = {}, fetcher = fetch) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!ids.length || !url || !key) return { sent: 0 };
  const body = livePayload(payload);
  const messages = ids
    .map((id) => liveTopic(id))
    .filter(Boolean)
    .map((topic) => ({ topic, event, payload: { ...body, sentAt: Date.now() }, private: false }));
  try {
    const headers = { apikey: key, "Content-Type": "application/json" };
    if (!key.startsWith("sb_")) headers.Authorization = `Bearer ${key}`;
    const res = await fetcher(`${url}/realtime/v1/api/broadcast`, {
      method: "POST",
      headers,
      body: JSON.stringify({ messages }),
      signal: AbortSignal.timeout(1500),
    });
    if (!res.ok) console.error("Canal temps réel", res.status);
    return { sent: res.ok ? messages.length : 0 };
  } catch (error) {
    console.error("Canal temps réel", error?.message || error);
    return { sent: 0 };
  }
}

/** Drivers who hold (or held) an individual offer on this ride. */
export function offeredDriverIds(ride) {
  return Object.keys(ride?.dispatch_windows?.offers || {});
}

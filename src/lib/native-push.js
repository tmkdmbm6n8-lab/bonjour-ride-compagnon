// Ride-offer notifications in the native iOS/Android app (Capacitor). No-op in a browser.
import { apiFetch } from "./archive-fetch";
import { OFFER_CHANNEL_ID, OFFER_PATH } from "./vtc-push";
import { publishRefresh } from "./live-refresh";
import { pushDeviceId, validLiveActivityToken } from "./live-activity-offers";
import { configureNativeOfferTokens, clearNativeOfferTokens, stopLiveActivity } from './live-activity-native';

const TOKEN_KEY = "sd_push_token";
const LIVE_ACTIVITY_TOKEN_KEY = "sd_live_activity_token";
const LIVE_ACTIVITY_DEVICE_KEY = "sd_live_activity_device";
const NATIVE_UPDATE_TOKEN_URL = "https://strasdrive.fr/api/public/native/live-activity-token";

let started = false;
let pushGeneration = 0;
let classicListeners = [];
let liveActivityListener;
let liveActivityUpdateListener;
let liveActivityRegistration = Promise.resolve();

function isNativeApp() {
  return typeof window !== "undefined" && Boolean(window.Capacitor?.isNativePlatform?.());
}

async function liveActivityDeviceId() {
  let token = null;
  try { token = localStorage.getItem(TOKEN_KEY); } catch {}
  const id = await pushDeviceId(token);
  if (id) try { localStorage.setItem(LIVE_ACTIVITY_DEVICE_KEY, id); } catch {}
  return id;
}

async function removeDisabledLiveStart() {
  const token = validLiveActivityToken(localStorage.getItem(LIVE_ACTIVITY_TOKEN_KEY));
  const deviceId = await liveActivityDeviceId();
  if (!token || !deviceId) return;
  await apiFetch('/api/notifications/live-activity-token', {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, deviceId }),
  });
}

function queueLiveActivityRegistration(action) {
  liveActivityRegistration = liveActivityRegistration.catch(() => {}).then(action).catch((error) => {
    console.warn("Enregistrement Live Activity indisponible", error?.message || error);
  });
  return liveActivityRegistration;
}

function registerStartToken(token) {
  const validToken = validLiveActivityToken(token);
  if (!started || !validToken) return Promise.resolve();
  return queueLiveActivityRegistration(async () => {
    if (!started) return;
    const deviceId = await liveActivityDeviceId();
    if (!deviceId) return; // Classic APNs registration must establish the same physical device first.
    const { LiveActivity } = await import('capacitor-live-activity');
    const { value: available } = await LiveActivity.isAvailable();
    if (!available) { await removeDisabledLiveStart(); return; }
    await LiveActivity.setUpdateTokenEndpoint({ url: `${NATIVE_UPDATE_TOKEN_URL}?device=${encodeURIComponent(deviceId)}` });
    try { localStorage.setItem(LIVE_ACTIVITY_TOKEN_KEY, validToken); } catch {}
    const response = await apiFetch("/api/notifications/live-activity-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: validToken, deviceId }),
    });
    if (!response.ok) throw new Error("Enregistrement du jeton de démarrage refusé");
    // Replay tokens only after the server knows the current account/device association.
    await configureNativeOfferTokens(`${NATIVE_UPDATE_TOKEN_URL}?device=${encodeURIComponent(deviceId)}`);
  });
}

function registerUpdateToken({ id, activityId, token }) {
  const validToken = validLiveActivityToken(token);
  if (!started || !id || !activityId || !validToken) return Promise.resolve();
  return queueLiveActivityRegistration(async () => {
    if (!started) return;
    const deviceId = await liveActivityDeviceId();
    if (!deviceId) return;
    const response = await apiFetch("/api/notifications/live-activity-update-token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rideId: id, activityId, token: validToken, deviceId }),
    });
    if (!response.ok) throw new Error("Enregistrement du jeton de fermeture refusé");
    const result = await response.json();
    if (result.closing) {
      await stopLiveActivity('driver_offer', id);
    }
  });
}

/** Registers this phone for ride offers; call from driver pages only. */
export async function registerDriverPush({ audience = "driver" } = {}) {
  if (started || !isNativeApp()) return;
  started = true;
  const generation = ++pushGeneration;
  const active = () => started && generation === pushGeneration;
  const listeners = [];
  classicListeners = listeners;
  try {
    const { PushNotifications } = await import("@capacitor/push-notifications");
    const platform = window.Capacitor?.getPlatform?.();
    // Android-only notification channels; iOS uses APNs notification categories.
    if (platform === "android") await PushNotifications.createChannel({
      id: OFFER_CHANNEL_ID,
      name: audience === "admin" ? "Alertes StrasDrive" : "Nouvelles courses",
      description: "Alerte quand une course vous est proposée",
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: "#C9A227",
    }).catch(() => {});
    // Ask before subscribing so a denial followed by a retry never leaves duplicate listeners.
    let perm = await PushNotifications.checkPermissions();
    if (!active()) return;
    if (perm.receive === "prompt" || perm.receive === "prompt-with-rationale") {
      perm = await PushNotifications.requestPermissions();
    }
    if (!active()) return;
    if (perm.receive !== "granted") {
      started = false;
      return;
    }
    const listen = async (event, handler) => {
      if (!active()) return;
      const listener = await PushNotifications.addListener(event, (...args) => {
        if (active()) return handler(...args);
      });
      if (active()) listeners.push(listener);
      else {
        try { await listener.remove(); } catch {}
      }
    };
    await listen("registration", async ({ value }) => {
      try { localStorage.setItem(TOKEN_KEY, value); } catch {}
      await apiFetch("/api/notifications/push-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: value, platform: platform === "ios" ? "ios" : "android" }),
      });
      if (platform === 'ios' && audience === 'driver') {
        const saved = localStorage.getItem(LIVE_ACTIVITY_TOKEN_KEY);
        if (saved) void registerStartToken(saved);
      }
    });
    await listen("registrationError", (e) => console.error("Push registration:", e?.error));
    await listen("pushNotificationReceived", ({ data }) => {
      if (data?.type === "ride_offer") publishRefresh();
    });
    // In an existing driver tab, reveal the shared offer without losing that page.
    await listen("pushNotificationActionPerformed", ({ notification }) => {
      if (notification?.data?.type === "ride_offer" && /^\/driver(?:\/|$)/.test(window.location.pathname)) {
        publishRefresh();
      }
      const data = notification?.data || {};
      const path = data.path || (data.rideId ? `${OFFER_PATH}?offer=${encodeURIComponent(data.rideId)}` : OFFER_PATH);
      // Reject protocol-relative URLs (//host), backslashes and control characters from push payloads.
      if (typeof path === "string" && /^\/(?!\/)[^\\\x00-\x1F\x7F]*$/.test(path) && window.location.pathname + window.location.search !== path) window.location.assign(path);
    });
    if (!active()) return;
    await PushNotifications.register();
    if (!active()) return;

    if (audience !== "driver" || platform !== "ios") return;
    const { LiveActivity } = await import("capacitor-live-activity");
    const { value: available } = await LiveActivity.isAvailable();
    if (!available) { await removeDisabledLiveStart(); return; } // Keep the classic alert after disabling activities.

    liveActivityListener = await LiveActivity.addListener("liveActivityPushToStartToken", ({ token }) => {
      try { localStorage.setItem(LIVE_ACTIVITY_TOKEN_KEY, token); } catch {}
      void registerStartToken(token);
    });
    liveActivityUpdateListener = await LiveActivity.addListener("liveActivityPushToken", (event) => {
      void registerUpdateToken(event);
    });

    // The native plugin persists this URL and can register a token without the WebView.
    const deviceId = await liveActivityDeviceId();
    if (deviceId && typeof LiveActivity.setUpdateTokenEndpoint === "function") {
      await LiveActivity.setUpdateTokenEndpoint({
        url: `${NATIVE_UPDATE_TOKEN_URL}?device=${encodeURIComponent(deviceId)}`,
      });
      await configureNativeOfferTokens(`${NATIVE_UPDATE_TOKEN_URL}?device=${encodeURIComponent(deviceId)}`);
    }
    try { await LiveActivity.observePushToStartToken(); }
    catch { await removeDisabledLiveStart(); return; } // iOS <17.2 keeps its classic registration intact.
    const { reconcileOfferActivities } = await import('./live-activity-native');
    await reconcileOfferActivities();

    // Re-associate a previously received token after sign-in/account change.
    let savedStartToken = null;
    try { savedStartToken = localStorage.getItem(LIVE_ACTIVITY_TOKEN_KEY); } catch {}
    if (savedStartToken) void registerStartToken(savedStartToken);

    // iOS may have cached per-activity tokens while StrasDrive was not running.
    if (typeof LiveActivity.getActivityPushTokens === "function") {
      const { items = [] } = await LiveActivity.getActivityPushTokens();
      for (const item of items) void registerUpdateToken(item);
    }
  } catch (e) {
    if (active()) started = false;
    await removeClassicListeners(listeners);
    console.error("Push setup:", e?.message || e);
  }
}

async function removeClassicListeners(listeners) {
  await Promise.all(listeners.splice(0).map(async (listener) => {
    try { await listener.remove(); } catch {}
  }));
}

/** Stops offers on this phone before signing out, so the next account on it does not get them. */
export async function unregisterDriverPush() {
  if (!isNativeApp()) return;
  started = false;
  ++pushGeneration;
  const removing = removeClassicListeners(classicListeners);
  const platform = window.Capacitor?.getPlatform?.();

  if (platform === "ios") {
    await clearNativeOfferTokens().catch(() => {});
    const listeners = [liveActivityListener, liveActivityUpdateListener];
    liveActivityListener = undefined;
    liveActivityUpdateListener = undefined;
    await liveActivityRegistration;
    for (const listener of listeners) {
      try { await listener?.remove(); } catch {}
    }
    try {
      const token = validLiveActivityToken(localStorage.getItem(LIVE_ACTIVITY_TOKEN_KEY));
      if (token) {
        const response = await apiFetch("/api/notifications/live-activity-token", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token, deviceId: await liveActivityDeviceId() }),
        });
        if (response.ok) localStorage.removeItem(LIVE_ACTIVITY_TOKEN_KEY);
      }
    } catch { /* A later sign-in will reassign the same device token safely. */ }
  }

  await removing;
  let token = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
    localStorage.removeItem(TOKEN_KEY);
  } catch {}
  if (!token) return;
  await apiFetch("/api/notifications/push-token", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  }).catch(() => {});
}

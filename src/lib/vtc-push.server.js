import { distanceToPickupKm, approachSecondsFor } from "./vtc-dispatch";
import { fareForDriver } from "./driver-ride-fare.server";
import { waiveGoldCommission } from "./driver-gold-fare";
import { favoriteDriverId } from "./private-clients.server";
import { answerDeadline, individualOffer, individualSecondsLeft } from "./dispatch-windows";
// Sends ride-offer notifications to drivers' phones through Firebase Cloud Messaging (connector gateway).
import { buildOfferMessage, appDisplayedOffer, isStaleTokenError, isApnsHexToken, APPLE_BUNDLE_ID } from "./vtc-push";
import {
  buildLiveActivityEnd,
  buildLiveActivityStart,
  buildRiderIsland,
  pushDeviceId,
  shouldCloseLiveActivityOffer,
} from "./live-activity-offers";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/firebase_messaging";
const SEND_TIMEOUT_MS = 4000;

const diagnostics = [];
export function getPushDiagnostics() {
  return [...diagnostics];
}
function log(entry) {
  diagnostics.unshift({ timestamp: new Date().toISOString(), ...entry });
  if (diagnostics.length > 150) diagnostics.pop();
}
let jwtCache;

const onWorkers = () => globalThis.navigator?.userAgent === "Cloudflare-Workers";

/** HTTP/2 POST outside Cloudflare Workers; returns null when node:http2 is unavailable so fetch is used. */
async function postHttp2(host, path, headers, body, timeoutMs) {
  if (onWorkers()) return null;
  let http2;
  try {
    const name = "node:" + "http2";
    http2 = await import(/* @vite-ignore */ name);
  } catch {
    return null;
  }
  if (typeof http2?.connect !== "function") return null;
  return await new Promise((resolve, reject) => {
    const session = http2.connect("https://" + host);
    const timer = setTimeout(() => {
      session.destroy();
      reject(Object.assign(new Error("APNs timeout"), { name: "AbortError" }));
    }, timeoutMs);
    session.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    const req = session.request({ ":method": "POST", ":path": path, ...headers });
    let status = 0;
    let data = "";
    req.setEncoding("utf8");
    req.on("response", (h) => {
      status = Number(h[":status"]) || 0;
    });
    req.on("data", (chunk) => {
      data += chunk;
    });
    req.on("end", () => {
      clearTimeout(timer);
      session.close();
      resolve({ status, body: data });
    });
    req.on("error", (err) => {
      clearTimeout(timer);
      session.destroy();
      reject(err);
    });
    req.end(body);
  });
}

async function sendApple(token, message, options = {}) {
  const { APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY, APNS_ENV } = process.env;
  if (!APNS_KEY_ID || !APNS_TEAM_ID || !APNS_PRIVATE_KEY) {
    log({ provider: "apns", outcome: "missing_configuration" });
    return { ok: false };
  }
  const liveActivity = options.liveActivity === true, voip = options.voip === true;
  const channel = liveActivity ? "liveactivity" : voip ? "voip" : "alert";
  try {
    const now = Math.floor(Date.now() / 1000);
    if (!jwtCache || now - jwtCache.time > 2400) {
      const b64 = (value) => btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
      const pem = APNS_PRIVATE_KEY.replace(/\\n/g, "\n")
        .replace(/-----[^-]+-----/g, "")
        .replace(/\s/g, "");
      const key = await crypto.subtle.importKey(
        "pkcs8",
        Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign"],
      );
      const input =
        b64(JSON.stringify({ alg: "ES256", kid: APNS_KEY_ID })) +
        "." +
        b64(JSON.stringify({ iss: APNS_TEAM_ID, iat: now }));
      const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input));
      jwtCache = { time: now, value: input + "." + b64(String.fromCharCode(...new Uint8Array(sig))) };
    }
    const host = (APNS_ENV === "sandbox") !== (options.otherHost === true) ? "api.sandbox.push.apple.com" : "api.push.apple.com";
    const payload = liveActivity || voip
      ? message
      : { ...message.data, aps: { alert: message.notification, sound: "default", ...message.apns?.payload?.aps } };
    // Published app (Cloudflare Workers): fetch reaches APNs over HTTP/2. The preview/dev server's
    // fetch is HTTP/1.1, which Apple rejects, so there node:http2 is used instead.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
    let response;
    try {
      const headers = {
        authorization: "bearer " + jwtCache.value,
        "apns-topic": liveActivity ? `${APPLE_BUNDLE_ID}.push-type.liveactivity` : voip ? `${APPLE_BUNDLE_ID}.voip` : APPLE_BUNDLE_ID,
        "apns-push-type": channel,
        "apns-priority": options.quiet ? "5" : "10",
        "apns-expiration": String(options.expiration || message?.apns?.headers?.["apns-expiration"] || "0"),
        "content-type": "application/json",
      };
      if (options.collapseId) headers["apns-collapse-id"] = String(options.collapseId).slice(0, 64);
      const url = "https://" + host + "/3/device/" + token;
      const body = JSON.stringify(payload);
      response = (await postHttp2(host, "/3/device/" + token, headers, body, SEND_TIMEOUT_MS)) ?? (await (async () => {
        const res = await fetch(url, { method: "POST", headers, body, signal: ctrl.signal });
        return { status: res.status, body: await res.text() };
      })());
    } finally {
      clearTimeout(timer);
    }
    let reason;
    try {
      reason = JSON.parse(response.body).reason;
    } catch {}
    const ok = response.status === 200;
    log({
      provider: "apns",
      channel,
      environment: APNS_ENV || "production",
      status: response.status,
      reason,
      outcome: ok ? "success" : "failed",
    });
    console.info("[APNs]", channel, response.status, reason || "accepted");
    // Appareil installé depuis Xcode ou TestFlight : son jeton n’est connu que d’un des deux serveurs d’Apple.
    if (reason === "BadDeviceToken" && !options.otherHost) return sendApple(token, message, { ...options, otherHost: true });
    return { ok, status: response.status, reason, stale: response.status === 410 };
  } catch (e) {
    log({
      provider: "apns",
      channel,
      outcome: "network_or_configuration_error",
      code: e?.code || e?.name,
    });
    console.error("[APNs] transport error", e?.code || e?.name);
    return { ok: false };
  }
}

async function sendOne(token, message, headers) {
  if (isApnsHexToken(token)) return sendApple(token, message);
  if (!headers) return { ok: false };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), SEND_TIMEOUT_MS);
  try {
    const res = await fetch(`${GATEWAY_URL}/v1/projects/_/messages:send`, {
      method: "POST",
      headers,
      body: JSON.stringify({ message: { ...message, token } }),
      signal: ctrl.signal,
    });
    if (res.ok) return { ok: true };
    const text = await res.text();
    console.error(`Push send failed [${res.status}]: ${text}`);
    return { ok: false, stale: isStaleTokenError(res.status, text) };
  } catch (e) {
    console.error("Push send error:", e?.message || e);
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

/** iPhone qui savent afficher la carte. Une erreur ici ne doit jamais empêcher la notification classique. */
async function islandTokens(admin, ids) {
  try {
    const { data } = await admin.from("live_activity_start_tokens").select("token,user_id,device_id").in("user_id", ids)
      // Les jetons des anciennes versions de l’app ne savent pas afficher cette carte.
      .gte("updated_at", "2026-12-24T09:00:00Z");
    return data || [];
  } catch (error) {
    console.error("Cartes iPhone", error?.message || error);
    return [];
  }
}

/** Affiche la carte de la course sur un iPhone. Vrai seulement si Apple l’a acceptée. */
async function startOfferIsland(admin, ride, island, offer) {
  const start = buildLiveActivityStart(ride, offer.notification);
  if (!start) return false;
  if (offer.apns?.payload?.aps?.sound) start.payload.aps.alert.sound = offer.apns.payload.aps.sound;
  const result = await sendApple(island.token, start.payload, { liveActivity: true, expiration: start.expiresAt, collapseId: start.collapseId });
  if (result.stale) await admin.from("live_activity_start_tokens").delete().eq("token", island.token);
  return result.ok;
}

async function endLiveActivityRows(admin, activities) {
  await Promise.all(
    (activities ?? []).map(async ({ token, user_id: ownerId, ride_id: rideId }) => {
      const end = buildLiveActivityEnd();
      const result = await sendApple(token, end.payload, {
        liveActivity: true,
        expiration: end.expiresAt,
        collapseId: `ride-${rideId}`,
      });
      // A transient Apple/network failure stays in the table for the next expiry run.
      if (result.ok || result.stale) {
        const { error: deleteError } = await admin
          .from("live_activity_update_tokens")
          .delete()
          .eq("token", token)
          .eq("user_id", ownerId);
        if (deleteError) throw deleteError;
      }
    }),
  );
}

export async function endRideOfferLiveActivities(admin, rideId, userId, deviceId, keepUserId) {
  let query = admin.from("live_activity_update_tokens").select("token,user_id,ride_id").eq("ride_id", String(rideId));
  if (keepUserId) query = query.neq("user_id", keepUserId);
  if (userId !== undefined) query = query.eq("user_id", userId);
  if (deviceId !== undefined) query = query.eq("device_id", deviceId);
  const { data: activities, error } = await query;
  if (error) throw error;
  await endLiveActivityRows(admin, activities);
}

/** Sign-out/account change: only this account on this device, never other phones. */
export async function endDeviceLiveActivities(admin, userId, deviceId) {
  const { data: activities, error } = await admin
    .from("live_activity_update_tokens")
    .select("token,user_id,ride_id")
    .eq("user_id", userId)
    .eq("device_id", deviceId);
  if (error) throw error;
  await endLiveActivityRows(admin, activities);
}

/**
 * Île du client. Affichée : elle est mise à jour. Pas encore : `open` l'ouvre à distance, app fermée comprise.
 * `alert` allume l'écran (chauffeur trouvé, chauffeur arrivé) ; sinon la mise à jour est silencieuse.
 */
export async function pushRiderIsland(admin, ride, values, { open = false, alert = null } = {}) {
  const { data: shown, error } = await admin.from("live_activity_update_tokens").select("token,user_id").eq("ride_id", String(ride.id)).eq("user_id", ride.rider_id);
  if (error) throw error;
  if (shown?.length) {
    const update = buildRiderIsland(ride.id, values, { alert });
    await Promise.all(shown.map(async ({ token }) => {
      const result = await sendApple(token, update.payload, { liveActivity: true, expiration: update.expiresAt, quiet: !alert });
      if (result.stale) await admin.from("live_activity_update_tokens").delete().eq("token", token).eq("user_id", ride.rider_id);
    }));
    return true;
  }
  if (!open) return false;
  // Un compte chauffeur peut avoir une ancienne app qui ne connaît pas cette île : chez lui, seule l'app ouverte l'affiche.
  const [{ data: driver }, { data: phones }] = await Promise.all([
    admin.from("drivers").select("user_id").eq("user_id", ride.rider_id).maybeSingle(),
    admin.from("live_activity_start_tokens").select("token").eq("user_id", ride.rider_id),
  ]);
  if (driver || !phones?.length) return false;
  const start = buildRiderIsland(ride.id, values, { start: true, alert: alert || { title: values.title, body: values.sub } });
  await Promise.all(phones.map(async ({ token }) => {
    const result = await sendApple(token, start.payload, { liveActivity: true, expiration: start.expiresAt, collapseId: `rider-${ride.id}` });
    if (result.stale) await admin.from("live_activity_start_tokens").delete().eq("token", token);
  }));
  return true;
}

/** Ce téléphone sait afficher la carte (app récente, ou carte déjà affichée) : pas de notification classique en double. */
export async function rememberIslandDevice(admin, userId, deviceId) {
  if (!deviceId) return;
  const row = (await admin.from("drivers").select("stats").eq("user_id", userId).maybeSingle()).data;
  const known = Array.isArray(row?.stats?.islandDevices) ? row.stats.islandDevices : [];
  if (row && !known.includes(deviceId)) await admin.from("drivers").update({ stats: { ...row.stats, islandDevices: [deviceId, ...known].slice(0, 5) } }).eq("user_id", userId);
}

/** Activités en direct coupées dans les réglages : ce téléphone reçoit de nouveau la notification classique. */
export async function forgetIslandDevice(admin, userId, deviceId) {
  const row = (await admin.from("drivers").select("stats").eq("user_id", userId).maybeSingle()).data;
  const known = Array.isArray(row?.stats?.islandDevices) ? row.stats.islandDevices : [];
  if (known.includes(deviceId)) await admin.from("drivers").update({ stats: { ...row.stats, islandDevices: known.filter((id) => id !== deviceId) } }).eq("user_id", userId);
}

/** Shared by the authenticated WebView fallback and the native background endpoint. */
export async function registerLiveActivityUpdateToken(admin, { userId, deviceId, rideId, activityId, token }) {
  const { error } = await admin
    .from("live_activity_update_tokens")
    .upsert(
      {
        token,
        ride_id: rideId,
        activity_id: activityId,
        user_id: userId,
        device_id: deviceId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,activity_id" },
    );
  if (error) throw error;
  await rememberIslandDevice(admin, userId, deviceId).catch((e) => console.error("Téléphone avec carte", e?.message || e));

  const { data: offer, error: offerError } = await admin
    .from("rides")
    .select("rider_id,status,offer_expires_at,declined,is_test,dispatch_phase,dispatch_windows")
    .eq("id", rideId)
    .maybeSingle();
  if (offerError) throw offerError;

  // The activity may have ended before iOS delivered its per-activity token.
  if (shouldCloseLiveActivityOffer(offer, userId)) {
    await endRideOfferLiveActivities(admin, rideId, userId, deviceId);
    return { ok: true, closing: true };
  }
  return { ok: true, closing: false };
}

/** Never throws: a failed notification must not block dispatch. */
export async function pushRideOffer(admin, ride, userIds) {
  try {
    const isDestination = ride.dispatch_phase === "destination";
    const ids = [...new Set((userIds || []).filter((id) => id && (!isDestination || id === ride.offer_driver_id)))];
    if (!ids.length) return;
    const lovableKey = process.env.LOVABLE_API_KEY,
      connKey = process.env.FIREBASE_MESSAGING_API_KEY;

    // Récupérer les jetons, la position des chauffeurs et le profil passager
    const [{ data: rows, error }, { data: drivers }, riderProfile, riderHistory, chainedOffers, islands] = await Promise.all([
      admin.from("push_tokens").select("token,user_id").in("user_id", ids),
      admin.from("drivers").select("user_id,location,is_priority,actionTokens:stats->offerActionTokens,islandDevices:stats->islandDevices").in("user_id", ids),
      ride.rider_id ? admin.from("profiles").select("name").eq("id", ride.rider_id).maybeSingle() : Promise.resolve({ data: null }),
      ride.rider_id ? admin.from("rides").select("rating").eq("rider_id", ride.rider_id).eq("status", "completed").eq("is_test", false).order("completed_at", { ascending: false }).limit(200) : Promise.resolve({ data: [] }),
      admin.from("chained_ride_offers").select("driver_id,remaining_seconds,approach_seconds,eta_seconds,offered_at,released_at")
        .eq("ride_id", ride.id).in("driver_id", ids),
      islandTokens(admin, ids),
    ]);

    if (error || !rows?.length) return;

    const riderName = riderProfile?.data?.name || null;
    const ratings = (riderHistory?.data || []).map((r) => Number(r.rating?.byDriver)).filter((n) => Number.isFinite(n) && n >= 1 && n <= 5);
    const riderRating = ratings.length ? ratings.reduce((sum, n) => sum + n, 0) / ratings.length : ride.rider_rating ?? null;
    const driverMap = new Map((drivers || []).map((d) => [d.user_id, d]));
    const chainedMap = new Map((chainedOffers.data || []).filter((offer) => offer.offered_at && !offer.released_at)
      .map((offer) => [offer.driver_id, offer]));

    const favorite = ride.is_test ? null : await favoriteDriverId(admin, ride.rider_id);
    const privateFare = favorite && ids.includes(favorite) ? await fareForDriver(admin, ride, favorite).catch(() => null) : null;

    const headers = lovableKey && connKey ? {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": connKey,
      "Content-Type": "application/json",
    } : null;

    if (isDestination) {
      const current = await admin.from("rides").select("id")
        .eq("id", ride.id).eq("status", "searching").eq("dispatch_phase", "destination")
        .eq("offer_driver_id", ride.offer_driver_id).eq("offer_expires_at", ride.offer_expires_at)
        .gt("offer_expires_at", new Date().toISOString()).maybeSingle();
      if (!current.data) return;
    }

    if (ride.dispatch_windows?.version === 2) {
      const current = await admin.from("rides").select("status").eq("id", ride.id).maybeSingle();
      if (current.error || current.data?.status !== "searching") return;
    }
    const results = [];
    for (let offset = 0; offset < rows.length; offset += 6) {
      const batch = await Promise.all(rows.slice(offset, offset + 6).map(async (row) => {
      if (ride.dispatch_windows?.version === 2 && (!individualOffer(ride, row.user_id)
        || individualSecondsLeft(ride, row.user_id) <= 0 || ride.declined?.includes(row.user_id))) {
        return { ok: false, token: row.token };
      }
      const d = driverMap.get(row.user_id);
      let approachKm = null;
      let approachMin = null;
      if (d?.location && ride.pickup) {
        const rawKm = distanceToPickupKm(ride, d);
        if (Number.isFinite(rawKm)) {
          approachKm = rawKm * 1.35;
          const approachMeters = Math.round(rawKm * 1350);
          approachMin = Math.max(1, Math.round(approachSecondsFor(approachMeters) / 60));
        }
      }

      const driverFare = d?.is_priority && !ride.is_test ? waiveGoldCommission(ride.fare, true)
        : row.user_id === favorite && privateFare ? privateFare : ride.fare;
      const chained = chainedMap.get(row.user_id);
      const driverRide = {
        ...ride,
        offer_expires_at: answerDeadline(ride, row.user_id),
        fare: driverFare,
        rider_name: riderName,
        rider_rating: riderRating,
        approach_km: chained ? null : approachKm,
        approach_min: chained ? null : approachMin,
        chained: chained ? {
          remainingSeconds: chained.remaining_seconds,
          approachAfterDropoffSeconds: chained.approach_seconds,
          estimatedPickupWaitSeconds: chained.eta_seconds,
        } : null,
      };

      const offer = buildOfferMessage(driverRide);
      // iPhone (iOS 17.2 et plus) : carte avec Refuser / Accepter et chrono, dans la Dynamic Island et sur l’écran verrouillé.
      const device = isApnsHexToken(row.token) ? await pushDeviceId(row.token) : null;
      const island = device && islands.find((item) => item.user_id === row.user_id && item.device_id === device);
      if (island && await startOfferIsland(admin, driverRide, island, offer)
        // La notification classique ne s’efface que si ce téléphone a confirmé qu’il sait afficher la carte.
        && Array.isArray(d?.islandDevices) && d.islandDevices.includes(device)) return { ok: true, token: row.token };
      // Phones whose app shows the offer itself get it with the « Accepter » button.
      const message = Array.isArray(d?.actionTokens) && d.actionTokens.includes(row.token) ? appDisplayedOffer(offer) : offer;
      return { ...await sendOne(row.token, message, headers), token: row.token };
      }));
      results.push(...batch);
    }

    const stale = results.filter((x) => x.stale).map((x) => x.token);
    if (stale.length) await admin.from("push_tokens").delete().in("token", stale);
  } catch (e) {
    console.error("pushRideOffer:", e?.message || e);
  }
}

/** Admin and driver notifications share the existing managed Firebase connector. */
export async function pushUsers(admin, userIds, message) {
  const ids = [...new Set(userIds || [])];
  const key = process.env.LOVABLE_API_KEY,
    connection = process.env.FIREBASE_MESSAGING_API_KEY;
  if (!ids.length) return false;
  const { data: tokens, error } = await admin.from("push_tokens").select("token").in("user_id", ids);
  if (error || !tokens?.length) return false;
  const headers =
    key && connection
      ? { Authorization: `Bearer ${key}`, "X-Connection-Api-Key": connection, "Content-Type": "application/json" }
      : null;
  const results = await Promise.all(
    tokens.map(async (row) => ({ token: row.token, ...(await sendOne(row.token, message, headers)) })),
  );
  const stale = results.filter((row) => row.stale).map((row) => row.token);
  if (stale.length) await admin.from("push_tokens").delete().in("token", stale);
  return results.some((row) => row.ok);
}

/** Pourboire : les Android récents dessinent eux-mêmes le bouton « Remercier » ; les autres reçoivent la notification classique. */
export async function pushTip(admin, driverId, message) {
  const [tokens, driver] = await Promise.all([
    admin.from("push_tokens").select("token").eq("user_id", driverId),
    admin.from("drivers").select("own:stats->tipActionTokens").eq("user_id", driverId).maybeSingle(),
  ]);
  const own = Array.isArray(driver.data?.own) ? driver.data.own : [], headers = fcmHeaders();
  const { notification, android, ...rest } = message;
  const drawn = { ...rest, data: { ...message.data, title: notification.title, body: notification.body }, android: { priority: "high" } };
  const sent = await Promise.all((tokens.data || []).map(async ({ token }) => ({ token, ...(await sendOne(token, own.includes(token) ? drawn : message, headers)) })));
  const stale = sent.filter((row) => row.stale).map((row) => row.token);
  if (stale.length) await admin.from("push_tokens").delete().in("token", stale);
}

const fcmHeaders = () => {
  const { LOVABLE_API_KEY: key, FIREBASE_MESSAGING_API_KEY: connection } = process.env;
  return key && connection ? { Authorization: `Bearer ${key}`, "X-Connection-Api-Key": connection, "Content-Type": "application/json" } : null;
};

/**
 * Fait sonner les téléphones comme un vrai appel, app fermée comprise : PushKit sur iPhone, message prioritaire sur Android.
 * Les appareils qui ne savent pas sonner (site, anciennes versions) reçoivent la notification classique.
 */
export async function pushCall(admin, userId, { callId, rideId, name, seconds, notification, path }) {
  const [devices, tokens] = await Promise.all([
    admin.from("call_devices").select("token,platform").eq("user_id", userId),
    admin.from("push_tokens").select("token,platform").eq("user_id", userId),
  ]);
  const headers = fcmHeaders(), data = { type: "ride_call", callId, rideId, name, seconds: String(seconds) };
  const rung = await Promise.all((devices.data || []).map(async (d) => ({ ...d, ...(d.platform === "ios"
    ? await sendApple(d.token, { ...data, aps: {} }, { voip: true, expiration: Math.floor(Date.now() / 1000) + seconds })
    : await sendOne(d.token, { data, android: { priority: "high", ttl: `${seconds}s` } }, headers)) })));
  const stale = rung.filter((d) => d.stale).map((d) => d.token);
  if (stale.length) await admin.from("call_devices").delete().in("token", stale);
  const ringing = rung.filter((d) => d.ok), iphone = ringing.some((d) => d.platform === "ios");
  const others = (tokens.data || []).filter((t) => !(t.platform === "ios" && iphone) && !ringing.some((d) => d.token === t.token));
  await Promise.all(others.map((t) => sendOne(t.token, {
    notification, data: { type: "ride_call", rideId, path },
    android: { priority: "high", ttl: `${seconds}s`, notification: { channel_id: "ride_offers", tag: `call-${rideId}` } },
  }, headers)));
}

/** Arrête la sonnerie Android quand l’appelant raccroche ; l’iPhone suit l’appel lui-même. */
export async function pushCallEnd(admin, userId, callId) {
  const { data } = await admin.from("call_devices").select("token").eq("user_id", userId).eq("platform", "android");
  const headers = fcmHeaders();
  await Promise.all((data || []).map((d) => sendOne(d.token, { data: { type: "ride_call_end", callId }, android: { priority: "high", ttl: "40s" } }, headers)));
}

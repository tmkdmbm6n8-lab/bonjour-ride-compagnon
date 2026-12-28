import { nativeSecuritySignals } from "@/lib/security-native";
import { nativeTrackingAvailable, watchNativeLocation } from "@/lib/native-tracking";
import { playSound } from "@/lib/sounds";
import { apiFetch as fetch } from "@/lib/archive-fetch";
("use client");

import { setNativeOnlineIndicator } from "@/lib/live-activity-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "@/context/SocketProvider";
import { watchRefresh } from "@/lib/live-refresh";
import { shouldSendFix } from "@/lib/live-poll";
import { haversineDistance } from "@/lib/utils/geo";
import { DESTINATION_ARRIVAL_METERS } from "@/lib/vtc-dispatch";
import {
  enqueue,
  flushQueue,
  isNetworkFailure,
  readQueue,
  QUEUEABLE_ACTIONS,
  OPTIMISTIC_STATUS,
} from "@/lib/offline-queue";


/**
 * Owns the driver's live state: profile, online status, GPS streaming,
 * incoming offers, and the active trip.
 */
export default function useDriverState({ onEvent, enabled = true, userId } = {}) {
  const { socket, isConnected } = useSocket();
  const [profile, setProfile] = useState(null); // Driver doc
  const [online, setOnline] = useState(false);
  // Tells the iPhone whether to show the gold "online" arrow when the app is left.
  useEffect(() => {
    setNativeOnlineIndicator(online);
  }, [online]);
  const [offer, setOffer] = useState(null); // incoming ride offer
  const [ride, setRide] = useState(null); // active serialized ride
  const [nextRide, setNextRide] = useState(null); // queued reservation, never a second active ride
  const [position, setPosition] = useState(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [loadingRide, setLoadingRide] = useState(true);

  const watchIdRef = useRef(null);
  const lastPingRef = useRef(0);
  const lastPointRef = useRef(null);
  const rideRef = useRef(null);
  const socketRef = useRef(null);
  const onEventRef = useRef(onEvent);
  const availabilityAction = useRef(false);
  const availabilityRevision = useRef(0);
  useEffect(() => {
    rideRef.current = ride;
    socketRef.current = socket;
    onEventRef.current = onEvent;
  });

  const notify = useCallback((type, data) => onEventRef.current?.(type, data), []);

  // ── Initial active ride; the profile poll already runs immediately ──
  useEffect(() => {
    if (!enabled) {
      setProfile(null);
      setOffer(null);
      setRide(null);
      setNextRide(null);
      setOnline(false);
      setPosition(null);
      setLoadingRide(true);
      setLoadingProfile(true);
      return;
    }
    setLoadingRide(true);
    setLoadingProfile(true);
    setProfile(null);
    setOffer(null);
    setRide(null);
    setNextRide(null);
    setOnline(false);
    let ignore = false;
    (async () => {
      try {
        const activeRes = await fetch("/api/rides/active?view=driver");
        if (activeRes.ok) {
          const { ride: active, nextRide: queued } = await activeRes.json();
          if (!ignore && active) setRide(active);
          if (!ignore) setNextRide(queued || null);
        }
      } catch {
        /* offline — retry on action */
      } finally {
        if (!ignore) setLoadingRide(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [enabled, userId]);

  useEffect(() => {
    if (!enabled) return;
    return watchRefresh(async (active, signal) => {
      if (availabilityAction.current) return;
      const revision = availabilityRevision.current;
      try {
        const res = await fetch("/api/drivers/me", { signal });
        if (!res.ok) return;
        const { driver } = await res.json();
        if (active() && revision === availabilityRevision.current) {
          setProfile(driver);
          setOnline(Boolean(driver.isOnline));
          if (driver.isReportSuspended) setOffer(null);
        }
      } catch {
        /* retain last known status while offline */
      } finally {
        if (active()) setLoadingProfile(false);
      }
      // Account changes arrive through the realtime account channel; this is only the fallback.
    }, 60000);
  }, [enabled, userId]);

  const destinationTarget = profile?.destination?.target;
  const targetLat = destinationTarget?.lat;
  const targetLng = destinationTarget?.lng;
  // Offline, use the GPS fix only to close a reached destination.
  useEffect(() => {
    if (!enabled || online || ride || targetLat == null || targetLng == null || !navigator.geolocation) return;
    let pending = false;
    const watcher = navigator.geolocation.watchPosition(
      ({ coords }) => {
        if (
          pending ||
          haversineDistance(coords.latitude, coords.longitude, targetLat, targetLng) * 1000 > DESTINATION_ARRIVAL_METERS
        )
          return;
        pending = true;
        fetch("/api/drivers/location", {
          method: "POST",
          body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude, destinationArrival: true }),
        })
          .catch(() => {})
          .finally(() => {
            pending = false;
          });
      },
      () => {},
      { enableHighAccuracy: true },
    );
    return () => navigator.geolocation.clearWatch(watcher);
  }, [enabled, online, Boolean(ride), targetLat, targetLng]);

  // ── GPS watch + socket ping while online (or on a trip) ──
  useEffect(() => {
    const shouldTrack = enabled && (online || Boolean(ride));
    const nativeTracking = nativeTrackingAvailable();
    if (!shouldTrack || (!navigator.geolocation && !nativeTracking)) return undefined;

    let stopped = false;
    let checking = false;
    const options = { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 };
    let lastNativeFix = null;
    let stopNative = null;
    const sendFix = (pos) => {
      if (stopped) return;
      const point = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
      };
      setPosition(point);
      const now = Date.now();
      // Every 4 s during a ride, else every 15 s or after 150 m (see live-poll.js).
      if (socketRef.current && shouldSendFix({ now, lastAt: lastPingRef.current, last: lastPointRef.current, point, riding: Boolean(rideRef.current) })) {
        lastPingRef.current = now;
        lastPointRef.current = point;
        socketRef.current.emit("driver:location", { ...point, rideId: rideRef.current?.id });
      }
    };
    const startWebWatch = () => {
      if (!navigator.geolocation || watchIdRef.current != null || stopped) return;
      watchIdRef.current = navigator.geolocation.watchPosition(sendFix, () => {}, options);
    };
    if (nativeTracking) {
      // Suivi natif : continue en arrière-plan. Si le plugin échoue, on retombe sur le GPS du navigateur.
      watchNativeLocation((pos) => {
        lastNativeFix = pos;
        sendFix(pos);
      })
        .then((stop) => {
          if (stopped) stop();
          else stopNative = stop;
        })
        .catch(() => startWebWatch());
    } else {
      startWebWatch();
    }
    // Stationary drivers may receive no new watch event. Request a fresh fix,
    // rather than keeping an old position alive while GPS is unavailable.
    const heartbeat =
      online && (nativeTracking || typeof navigator.geolocation?.getCurrentPosition === "function")
        ? setInterval(() => {
            if (Date.now() - lastPingRef.current < 30000) return;
            // Suivi natif : l'immobilité n'envoie aucun point, on renvoie le dernier connu.
            if (nativeTracking && stopNative) {
              if (lastNativeFix) sendFix(lastNativeFix);
              return;
            }
            if (checking || document.hidden || !navigator.geolocation) return;
            checking = true;
            navigator.geolocation.getCurrentPosition(
              (pos) => {
                checking = false;
                sendFix(pos);
              },
              () => {
                checking = false;
              },
              options,
            );
          }, 12000)
        : null;

    return () => {
      stopped = true;
      clearInterval(heartbeat);
      if (stopNative) {
        stopNative();
        stopNative = null;
      }
      if (watchIdRef.current != null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [enabled, online, Boolean(ride)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Socket events ──
  useEffect(() => {
    if (!enabled || !socket) return undefined;

    const subscribe = () => {
      const current = rideRef.current;
      if (current?.id) socket.emit("ride:subscribe", { rideId: current.id });
    };
    socket.on("connect", subscribe);
    if (isConnected) subscribe();

    const handlers = {
      "ride:offer": (data) => {
        // Only an explicitly chained offer may appear over an in-progress trip.
        if (rideRef.current && !(rideRef.current.status === "in_progress" && data.isChained)) return;
        setOffer({ ...data, receivedAt: Date.now() });
        notify("offer", data);
      },
      "ride:next": (data) => {
        setNextRide(data.nextRide || null);
      },
      "ride:refresh": ({ ride: fresh }) => {
        // Une étape faite sans réseau attend encore : l'écran ne recule pas.
        setRide((r) => (r?.id === fresh.id && !r.offline ? { ...r, ...fresh, messages: r.messages } : r));
      },
      "ride:offer-updated": (data) => {
        // Enrich the current offer without restarting the countdown or ringing.
        setOffer((current) =>
          current?.rideId === data.rideId ? { ...current, airportReturn: data.airportReturn } : current,
        );
        notify("offer-updated", data);
      },
      "ride:offer-expired": (data) => {
        setOffer((o) => (o && o.rideId === data.rideId ? null : o));
        notify("offer-expired", data);
      },
      "ride:offer-withdrawn": (data) => {
        setOffer((o) => (o && o.rideId === data.rideId ? null : o));
        notify("offer-withdrawn", data);
      },
      "ride:cancelled": (data) => {
        if (rideRef.current?.id === data.rideId) {
          setRide(null);
          notify("rider-cancelled", data);
        }
      },
      "ride:message": (data) => {
        setRide((r) => {
          if (!r || r.id !== data.rideId) return r;
          return { ...r, messages: [...(r.messages || []), { ...data, rideId: undefined }] };
        });
        notify("message", data);
      },
    };

    for (const [event, fn] of Object.entries(handlers)) socket.on(event, fn);
    return () => {
      socket.off("connect", subscribe);
      for (const [event, fn] of Object.entries(handlers)) socket.off(event, fn);
    };
  }, [enabled, socket, isConnected, notify]);

  // ── Actions ──
  const getFix = () =>
    new Promise((resolve, reject) => {
      // Browsers only allow geolocation on https:// or localhost. Opening the
      // app via an IP like 0.0.0.0 silently blocks it with no prompt.
      if (typeof window !== "undefined" && !window.isSecureContext) {
        return reject(
          new Error(
            `La géolocalisation est bloquée sur ${window.location.hostname} — ouvrez l’application sur http://localhost:${window.location.port || 3000} (ou via https) pour passer en ligne`,
          ),
        );
      }
      if (!navigator.geolocation) return reject(new Error("Géolocalisation non prise en charge"));
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) =>
          reject(
            new Error(
              err.code === 1
                ? "Autorisation de géolocalisation refusée — autorisez la localisation pour ce site dans les paramètres de votre navigateur, puis réessayez"
                : "Impossible d’obtenir votre position — réessayez",
            ),
          ),
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
      );
    });

  // The screen changes at once; position and server follow unseen. A failure puts it back and is reported.
  const setStatus = useCallback(async (on) => {
    if (availabilityAction.current) return;
    availabilityAction.current = true;
    ++availabilityRevision.current;
    setOnline(on);
    try {
      playSound(on ? "driver-online" : "driver-offline");
    } catch {
      /* audio must not affect availability */
    }
    try {
      const location = on ? await getFix() : undefined;
      const res = await fetch("/api/drivers/me/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(on ? { online: true, location, securitySignals: await nativeSecuritySignals() } : { online: false }),
      });
      const data = await res.json();
      if (!res.ok) throw Object.assign(new Error(data.error || (on ? "Impossible de passer en ligne" : "Impossible de passer hors ligne")), { code: data.code });
      if (on) {
        setPosition(location);
        // Announce immediately so the H3 index has a fresh ping
        socketRef.current?.emit("driver:location", { ...location });
      } else socketRef.current?.emit("driver:offline");
    } catch (error) {
      setOnline(!on);
      throw error;
    } finally {
      availabilityAction.current = false;
      ++availabilityRevision.current;
    }
  }, []);
  const goOnline = useCallback(() => setStatus(true), [setStatus]);
  const goOffline = useCallback(() => setStatus(false), [setStatus]);

  const [pendingSync, setPendingSync] = useState(0);
  const [networkDown, setNetworkDown] = useState(false);

  const send = useCallback(async (rideId, action, body) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`/api/rides/${rideId}/${action}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok && data.code === "OFFLINE") throw Object.assign(new Error(data.error), { code: "OFFLINE" });
      if (!res.ok)
        throw new Error(
          data.error ||
            {
              accept: "Impossible d’accepter la course",
              decline: "Impossible de refuser la demande",
              arrive: "Impossible de signaler votre arrivée",
              start: "Impossible de démarrer la course",
              complete: "Impossible de terminer la course",
              cancel: "Impossible d’annuler la course",
            }[action] ||
            "Impossible d’effectuer cette action",
        );
      return data;
    } finally {
      clearTimeout(timeout);
    }
  }, []);

  // Without network, ride steps succeed on screen at once and are replayed later.
  const act = useCallback(
    async (rideId, action, body) => {
      try {
        const data = await send(rideId, action, body);
        setNetworkDown(false);
        return data;
      } catch (error) {
        if (!QUEUEABLE_ACTIONS.includes(action) || !isNetworkFailure(error)) throw error;
        enqueue(rideId, action, body);
        setNetworkDown(true);
        setPendingSync(readQueue().length);
        const current = rideRef.current;
        const status = OPTIMISTIC_STATUS[action] || "completed";
        return { ride: { ...(current || { id: rideId }), status, offline: true } };
      }
    },
    [send],
  );

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    let running = false;
    const flush = async () => {
      if (running || !readQueue().length) {
        setPendingSync(readQueue().length);
        return;
      }
      running = true;
      try {
        const results = await flushQueue((item) => send(item.rideId, item.action, item.body));
        for (const r of results)
          if (!r.ok) notify("offline-sync-refused", { action: r.item.action, error: r.error?.message });
        const left = readQueue().length;
        setPendingSync(left);
        if (!left) setNetworkDown(false);
      } finally {
        running = false;
      }
    };
    const down = () => setNetworkDown(true);
    flush();
    window.addEventListener("online", flush);
    window.addEventListener("offline", down);
    const timer = setInterval(flush, 15000);
    if (navigator.onLine === false) setNetworkDown(true);
    return () => {
      window.removeEventListener("online", flush);
      window.removeEventListener("offline", down);
      clearInterval(timer);
    };
  }, [enabled, send]); // eslint-disable-line react-hooks/exhaustive-deps

  const accept = useCallback(async () => {
    if (!offer) return;
    const version = offer.phase === "destination" ? { destinationExpiresAt: offer.expiresAt } : undefined;
    let data;
    try {
      data = await act(offer.rideId, "accept", version);
    } catch (error) {
      setOffer((current) => (current?.rideId === offer.rideId ? null : current));
      throw error;
    }
    setOffer(null);
    if (data.ride.status === "queued") setNextRide(data.ride);
    else setRide(data.ride);
    socketRef.current?.emit("ride:subscribe", { rideId: data.ride.id });
    return data.ride;
  }, [offer, act]);

  const decline = useCallback(async () => {
    if (!offer) return;
    const { rideId } = offer;
    setOffer(null);
    try {
      const version = offer.phase === "destination" ? { destinationExpiresAt: offer.expiresAt } : undefined;
      await act(rideId, "decline", version);
    } catch {
      /* timeout already advanced the cascade */
    }
  }, [offer, act]);

  const arrive = useCallback(async () => {
    const rideId = rideRef.current.id;
    const data = await act(rideId, "arrive");
    setRide((current) => (current?.id === rideId ? data.ride : current));
  }, [act]);

  /** Arrêts en route : répondre au client, arriver, repartir. */
  const stopAction = useCallback(async (body) => {
    const rideId = rideRef.current.id;
    const data = await send(rideId, "stop", body);
    if (data?.ride) setRide((r) => (r?.id === rideId ? { ...r, ...data.ride, messages: r.messages } : r));
  }, [send]);

  const start = useCallback(
    async (pin) => {
      const rideId = rideRef.current.id;
      const data = await act(rideId, "start", { pin });
      setRide((current) => (current?.id === rideId ? data.ride : current));
    },
    [act],
  );

  const complete = useCallback(async () => {
    const data = await act(rideRef.current.id, "complete");
    setRide(data.nextRide || null);
    setNextRide(null);
    return data.ride;
  }, [act]);

  const cancelTrip = useCallback(
    async (reason) => {
      const result = await act(rideRef.current.id, reason === "rider_no_show" ? "cancel_no_show" : "cancel", {
        reason,
      });
      setRide(null);
      setNextRide(null);
      return result;
    },
    [act],
  );

  return {
    loading: loadingProfile || loadingRide,
    profile,
    setProfile,
    online,
    position,
    offer,
    ride,
    nextRide,
    busy: false,
    isConnected,
    networkDown,
    pendingSync,
    goOnline,
    goOffline,
    accept,
    decline,
    arrive,
    stopAction,
    start,
    complete,
    cancelTrip,
  };
}

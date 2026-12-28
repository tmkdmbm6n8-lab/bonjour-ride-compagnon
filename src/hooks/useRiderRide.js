import { apiFetch as fetch } from "@/lib/archive-fetch";
("use client");

import { useCallback, useEffect, useRef, useState } from "react";
import { useSocket } from "@/context/SocketProvider";

/**
 * Owns the rider's live ride state:
 *  - resumes an active ride from the server on mount / reconnect
 *  - listens to all ride socket events
 *  - exposes book/cancel/rate actions
 *
 * phase: 'idle' | 'searching' | 'active' | 'done'
 */
export default function useRiderRide({ onEvent } = {}) {
  const { socket, isConnected } = useSocket();
  const [ride, setRide] = useState(null); // serialized ride
  const [driverPosition, setDriverPosition] = useState(null);
  const [etaMinutes, setEtaMinutes] = useState(null);
  const [offersSent, setOffersSent] = useState(0);
  const [completedRide, setCompletedRide] = useState(null);
  const [loadingActive, setLoadingActive] = useState(true);
  const rideRef = useRef(null);
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    rideRef.current = ride;
    onEventRef.current = onEvent;
  });

  const notify = useCallback((type, data) => {
    onEventRef.current?.(type, data);
  }, []);

  // ── Resume active ride from the server ──
  useEffect(() => {
    let ignore = false;
    (async () => {
      try {
        const res = await fetch("/api/rides/active?view=rider");
        if (res.ok) {
          const { ride: active } = await res.json();
          if (!ignore && active) {
            setRide(active);
            if (active.driver?.location) setDriverPosition(active.driver.location);
          }
        }
      } catch {
        /* server hiccup — booking still possible */
      } finally {
        if (!ignore) setLoadingActive(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, []);

  // Relais passager automatique pour les paliers du dispatch.
  useEffect(() => {
    if (!ride?.id || ride.status !== "searching") return undefined;
    const sync = () => {
      fetch("/api/rides/active?view=rider", {
        headers: { "Cache-Control": "no-cache" },
      }).catch(() => {});
    };
    const t1 = setTimeout(sync, 3200);
    const t2 = setTimeout(sync, 13200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [ride?.id, ride?.status]);

  // Rafraîchissement de l'ETA toutes les 45 secondes pour un passager en course enchaînée
  useEffect(() => {
    if (!ride?.id || ride.status !== "queued") return undefined;
    const interval = setInterval(() => {
      fetch("/api/rides/active?view=rider", {
        headers: { "Cache-Control": "no-cache" },
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.ride) {
            setRide((r) => (r && r.status === "queued" ? { ...r, ...data.ride } : r));
            if (data.ride.etaMinutes !== undefined) setEtaMinutes(data.ride.etaMinutes);
          }
        })
        .catch(() => {});
    }, 45000);
    return () => clearInterval(interval);
  }, [ride?.id, ride?.status]);

  // Le relais suit la course affichée, même s'il ne l'a pas encore lue lui-même.
  useEffect(() => {
    if (socket && ride?.id) socket.emit("ride:follow", { id: ride.id, status: ride.status, messages: ride.messages });
  }, [socket, ride?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Socket wiring ──
  useEffect(() => {
    if (!socket) return undefined;

    const subscribe = () => {
      const current = rideRef.current;
      if (current?.id) socket.emit("ride:subscribe", { rideId: current.id });
    };

    // (Re)subscribe on connect — covers reconnects mid-ride
    socket.on("connect", subscribe);
    if (isConnected) subscribe();

    const handlers = {
      "ride:searching-update": (data) => {
        setOffersSent(data.offersSent || 0);
      },
      "ride:accepted": (data) => {
        setRide(data.ride);
        setEtaMinutes(data.etaMinutes ?? null);
        if (data.ride?.driver?.location) setDriverPosition(data.ride.driver.location);
        socket.emit("ride:subscribe", { rideId: data.ride.id });
        notify("accepted", data);
      },
      "ride:queued": (data) => {
        setRide(data.ride);
        setDriverPosition(null);
      },
      "ride:no-drivers": (data) => {
        setRide(null);
        setOffersSent(0);
        notify("no-drivers", data);
      },
      // Annulée ailleurs (l'app, un autre appareil) : la page se libère aussi.
      "ride:cancelled": (data) => {
        if (rideRef.current && data?.rideId && rideRef.current.id !== data.rideId) return;
        setRide(null);
        setOffersSent(0);
        setDriverPosition(null);
        notify("cancelled", data);
      },
      "ride:driver-arrived": () => {
        setRide((r) => (r ? { ...r, status: "arrived" } : r));
        notify("arrived");
      },
      "ride:started": () => {
        setRide((r) => (r ? { ...r, status: "in_progress" } : r));
        notify("started");
      },
      "ride:completed": (data) => {
        setRide((r) => {
          if (r) {
            setCompletedRide({
              ...r,
              status: "completed",
              messages: [],
              fare: data.fare,
              payment: data.payment,
              shortfall: Boolean(data.shortfall),
            });
          }
          return null;
        });
        setDriverPosition(null);
        setEtaMinutes(null);
        notify("completed", data);
      },
      "ride:driver-cancelled": (data) => {
        // Ride went back to searching with a new dispatch
        setRide((r) => (r ? { ...r, status: "searching", driver: undefined, messages: [] } : r));
        setDriverPosition(null);
        notify("driver-cancelled", data);
      },
      "ride:refresh": ({ ride: fresh }) => {
        setRide((r) => (r?.id === fresh.id ? { ...r, ...fresh, messages: r.messages } : r));
      },
      "driver:location": (data) => {
        if (data?.location) setDriverPosition(data.location);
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
  }, [socket, isConnected, notify]);

  // ── Actions ──
  const book = useCallback(async ({ pickup, stops = [], dropoff, vehicleType, paymentMethod, favorite = false }) => {
    const res = await fetch("/api/rides", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pickup, stops, dropoff, vehicleType, paymentMethod, favorite: favorite === true }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Impossible de réserver la course");
    setOffersSent(0);
    setRide(data.ride);
    return data.ride;
  }, []);

  // A ride booked elsewhere (card payment confirmation) becomes the current ride.
  const adoptRide = useCallback((next) => {
    if (!next) return;
    setOffersSent(0);
    setRide(next);
  }, []);

  /** Réponse du serveur à une action sur la course affichée. */
  const refreshRide = useCallback((fresh) => {
    if (fresh) setRide((r) => (r?.id === fresh.id ? { ...r, ...fresh, messages: r.messages } : r));
  }, []);

  const cancel = useCallback(async (reason, expectedCancellationCents) => {
    const current = rideRef.current;
    if (!current) return;
    const res = await fetch(`/api/rides/${current.id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason, expectedCancellationCents }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Échec de l’annulation");
    setRide(null);
    setDriverPosition(null);
    return data.ride;
  }, []);

  const clearCompleted = useCallback(() => setCompletedRide(null), []);
  const phase = ride ? (ride.status === "searching" ? "searching" : "active") : completedRide ? "done" : "idle";

  return {
    phase,
    ride,
    driverPosition,
    etaMinutes,
    offersSent,
    completedRide,
    clearCompleted,
    showCompleted: setCompletedRide,
    loadingActive,
    isConnected,
    book,
    adoptRide,
    refreshRide,
    cancel,
  };
}

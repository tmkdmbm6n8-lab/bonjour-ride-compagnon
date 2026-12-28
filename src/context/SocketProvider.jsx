import { usePathname } from "@/lib/archive-navigation";
import { accountView } from "@/lib/account-mode";
import { createContext, useContext, useEffect, useState } from "react";
import { useSession } from "@/lib/archive-auth";
import { apiFetch } from "@/lib/archive-fetch";
import { watchRefresh } from "@/lib/live-refresh";
import { supabase } from "@/integrations/supabase/client";
import { nextPollDelay } from "@/lib/live-poll";
const rideMark = (ride) => JSON.stringify([ride.fare, ride.stops, ride.stopRequest, ride.stopAnswer]);
const SocketContext = createContext({ socket: null, isConnected: false });
export function SocketProvider({ children }) {
  const view = accountView(usePathname());
  const { data: session, status } = useSession(),
    [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (status !== "authenticated") return;
    const listeners = new Map();
    let previous = null,
      liveReady = false,
      nextAt = null,
      offerId = null,
      offerKey = null,
      offerMetadata = null,
      // Ride named by the last "offer" wake-up: the next read asks only for that ride (one row).
      hintedRide = null,
      carAt = 0,
      stopped = false,
      inFlight = false;
    const fire = (event, data) => {
      if (!stopped) listeners.get(event)?.forEach((fn) => fn(data));
    };
    const instance = {
      on: (event, fn) => {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event).add(fn);
      },
      off: (event, fn) => listeners.get(event)?.delete(fn),
      emit: (event, data) => {
        if (event === "driver:location")
          apiFetch("/api/drivers/location", { method: "POST", body: JSON.stringify(data) });
        // La page affiche une course que ce relais n'a pas encore lue (réservée à l'instant) :
        // sans cela, sa fin passerait inaperçue et « Recherche en cours » resterait affiché.
        if (event === "ride:follow" && view !== "driver" && data?.id && previous?.id !== data.id) {
          previous = data;
          stopRefresh.wake();
        }
      },
    };
    setSocket(instance);
    async function tick(active, signal) {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        if (view === "driver" && (session.user.role === "driver" || session.user.canDrive)) {
          const hint = hintedRide;
          hintedRide = null;
          const res = await apiFetch(hint ? `/api/drivers/offers?ride=${hint}` : "/api/drivers/offers", { signal });
          if (stopped) return;
          if (!res.ok) { setConnected(false); return; }
          const j = await res.json();
          const key = j.offer ? `${j.offer.rideId}:${j.offer.phase || ""}` : null;
          nextAt = j.offer?.answerBy || j.offer?.expiresAt || null;
          if (j.offer) {
            const metadata = JSON.stringify(j.offer.airportReturn || null);
            if (key !== offerKey) {
              offerId = j.offer.rideId;
              offerKey = key;
              offerMetadata = metadata;
              fire("ride:offer", j.offer);
            } else if (metadata !== offerMetadata) {
              offerMetadata = metadata;
              fire("ride:offer-updated", j.offer);
            }
          }
          if (!j.offer && offerId) {
            fire("ride:offer-expired", { rideId: offerId });
            offerId = null;
            offerKey = null;
            offerMetadata = null;
          }
        }
        if (view === "admin" && session.user.role === "admin") {
          setConnected(true);
          fire("ride:updated", {});
          return;
        }
        const asked = Date.now();
        const res = await apiFetch(
          `/api/rides/active?view=${view === "driver" ? "driver" : "rider"}`, { signal },
        );
        if (stopped) return;
        if (!res.ok) { setConnected(false); return; }
        setConnected(true);
        const { ride, nextRide, nextAt: due } = await res.json();
        if (view !== "driver") nextAt = due || null;
        if (view === "driver") fire("ride:next", { nextRide: nextRide || null });
        if (ride) {
          if (ride.status !== previous?.status) {
            const events = {
              accepted: "ride:accepted",
              arrived: "ride:driver-arrived",
              in_progress: "ride:started",
              queued: "ride:queued",
            };
            if (events[ride.status]) fire(events[ride.status], { ride });
            if (ride.status === "searching" && previous && previous.status !== "searching") {
              fire("ride:driver-cancelled", { rideId: ride.id });
            }
          }
          // Prix, arrêts, demandes : la course change aussi sans changer d'étape.
          if (previous?.id === ride.id && (ride.status !== previous.status || rideMark(ride) !== rideMark(previous))) fire("ride:refresh", { ride });
          // Une position reçue en direct pendant cette lecture est plus récente : la voiture ne recule pas.
          if (ride.driver?.location && carAt <= asked) fire("driver:location", { location: ride.driver.location });
          const oldCount =
            previous?.id === ride.id ? previous.messages?.length || 0 : ride.messages?.length || 0;
          for (const m of (ride.messages || []).slice(oldCount))
            fire("ride:message", { rideId: ride.id, ...m });
        } else if (previous) {
          const detail = await apiFetch(`/api/rides/${previous.id}`, { signal });
          const j = await detail.json();
          // Lecture partie avant la réservation, ou réponse manquée : la course reste suivie et se relit vite.
          if (view !== "driver" && !["completed", "no_drivers", "cancelled"].includes(j.ride?.status)) {
            nextAt = new Date(Date.now() + 2000).toISOString();
            return;
          }
          if (j.ride?.status === "completed")
            fire("ride:completed", { fare: j.ride.fare, payment: j.ride.payment });
          else if (j.ride?.status === "no_drivers") fire("ride:no-drivers", {});
          else if (j.ride?.status === "cancelled") fire("ride:cancelled", { rideId: previous.id });
        }
        previous = ride;
      } catch {
        if (!stopped) setConnected(false);
      } finally {
        inFlight = false;
      }
    }
    // Push, don't poll: the server wakes this app on its private live channel; polling only
    // fills gaps (window deadlines, the driver's moving position, a lost message).
    const stopRefresh = watchRefresh(tick, () =>
      nextPollDelay({ live: liveReady, view, status: previous?.status, nextAt, now: Date.now() }),
    );
    let channel = null;
    (async () => {
      try {
        const res = await apiFetch("/api/users/me/live");
        const topic = res.ok ? (await res.json()).realtime?.topic : null;
        if (!topic || stopped) return;
        channel = supabase
          .channel(topic)
          .on("broadcast", { event: "*" }, (message) => {
            // The car's position comes with the message: move it on the map without asking the server.
            const p = message?.payload || {};
            if (message?.event === "loc") {
              if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) {
                carAt = Date.now();
                fire("driver:location", { location: { lat: p.lat, lng: p.lng, heading: p.heading ?? null } });
              }
              return;
            }
            // Pourboire : l'accueil le montre quelques secondes avant de l'ajouter aux gains.
            if (message?.event === "tip" && Number(p.tip) > 0) window.dispatchEvent(new CustomEvent("sd-tip", { detail: { rideId: p.rideId, tip: Number(p.tip) } }));
            if (message?.event === "offer" && typeof p.rideId === "string") hintedRide = p.rideId;
            stopRefresh.wake();
          })
          .subscribe((state) => {
            liveReady = state === "SUBSCRIBED";
            if (liveReady) stopRefresh.wake();
          });
      } catch {
        liveReady = false;
      }
    })();
    return () => {
      stopped = true;
      liveReady = false;
      if (channel) void supabase.removeChannel(channel);
      stopRefresh();
      setConnected(false);
      setSocket(null);
    };
  }, [status, session?.user?.id, session?.user?.role, session?.user?.canDrive, view]);
  return (
    <SocketContext.Provider value={{ socket, isConnected: Boolean(socket) && connected }}>
      {children}
    </SocketContext.Provider>
  );
}
export function useSocket() {
  return useContext(SocketContext);
}

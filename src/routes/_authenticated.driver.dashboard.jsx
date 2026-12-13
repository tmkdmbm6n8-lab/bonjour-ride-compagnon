import { Capacitor, registerPlugin } from "@capacitor/core";
import SpeedLimitBadge from "@/components/driver/SpeedLimitBadge";
import PickupWaitingTimer from "@/components/ride/PickupWaitingTimer";
import { ADVANCE_REFUSAL, advanceCashAllowed } from "@/lib/cancellation-rules";
import RidePauseButton from "@/components/driver/RidePauseButton";
import FinishRideButton from "@/components/driver/FinishRideButton";
import DriverNextRideCard from "@/components/driver/DriverNextRideCard";
import RideSafety from "@/components/ride/RideSafety";
import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/lib/archive-navigation";
import { Navigation, MessageCircle, KeyRound, Flag, FileText } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import useGeolocation from "@/hooks/useGeolocation";

import MapView from "@/components/ArchiveMap";
import ChatSheet from "@/components/ride/ChatSheet";
import MessageAlert from "@/components/ride/MessageAlert";
import { whenChatMessageReady } from "@/lib/chat-media-cache";
import Waybill from "@/components/driver/Waybill";
import DriverHome from "@/components/driver/DriverHome";
import PassengerInfo from "@/components/driver/PassengerInfo";
import { pickupZoneProblem, ARRIVAL_ZONE_METERS } from "@/lib/vtc-dispatch";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { money } from "@/components/ui/bits";
import { useDriverActivity } from "@/context/DriverActivityProvider";
import { formatDistance, formatDuration } from "@/lib/utils/geo";
import { playSound } from "@/lib/sounds";
import ExternalNavigationButton from "@/components/driver/ExternalNavigationButton";
import { useLiveRoute } from "@/hooks/useLiveRoute";
import useRouteRadars from "@/hooks/useRouteRadars";
import { drawableRoute, arrivalClock } from "@/lib/utils/route-display";

const StrasDriveNavigation = registerPlugin("StrasDriveNavigation");

function DriverDashboard() {
  const toast = useToast();
  const [waybillOpen, setWaybillOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [pinValue, setPinValue] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [arrivalNotice, setArrivalNotice] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [unread, setUnread] = useState(0);
  const [lastMsg, setLastMsg] = useState(null);
  const chatOpenRef = useRef(false);
  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  const onEvent = useCallback(
    (type, data) => {
      if (type === "rider-cancelled") {
        toast(
          data?.compensation
            ? `Le passager a annulé — une indemnité de ${money(data.compensation)} a été ajoutée`
            : "Le passager a annulé la course",
          "info",
          5000,
        );
      }
      if (type === "message" && data?.from === "rider") {
        whenChatMessageReady(data.rideId, data).then(() => {
          playSound("message");
          if (!chatOpenRef.current) {
            setUnread((u) => u + 1);
            setLastMsg(data);
            if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
          }
        });
      }
      if (type === "offline-sync-refused")
        toast(data?.error || "Une action hors connexion n’a pas pu être validée", "error", 5000);
      if (type === "rider-cancelled" || type === "offer-withdrawn") playSound("cancelled");
    },
    [toast],
  );

  const {
    loading,
    profile,
    online,
    position,
    offer,
    ride,
    nextRide,
    busy,
    isConnected,
    goOnline,
    goOffline,
    arrive,
    start,
    complete,
    cancelTrip,
    setProfile,
  } = useDriverActivity({ onEvent });

  // Availability and incoming offers are owned by the persistent app provider.
  const { position: idlePosition } = useGeolocation({ watch: false });

  const [toggling, setToggling] = useState(null); // "pet" | "cash"

  const status = ride?.status;
  const moving = status === "accepted" || status === "in_progress";
  const currentPosition = position || idlePosition;
  const liveRoute = useLiveRoute(ride?.id, status);
  const route = liveRoute || (status === "in_progress" ? ride?.route : null);
  const geometry = drawableRoute(route?.geometry, route?.source);
  const radars = useRouteRadars(ride?.id, status, geometry, position);
  const target = status === "in_progress" ? ride?.dropoff : ride?.pickup;

  async function run(action, success) {
    if (actionBusy) return false;
    setActionBusy(true);
    try {
      await action();
      if (success) toast(success, "success");
      return true;
    } catch (err) {
      toast(err.message, "error", 4000);
      return false;
    } finally {
      setActionBusy(false);
    }
  }

  async function handleToggle() {
    try {
      if (online) await goOffline();
      else {
        await goOnline();
        toast("Vous êtes en ligne", "success");
      }
    } catch (err) {
      toast(err.code === "NO_VEHICLE" ? "Ajoutez d’abord votre véhicule" : err.message, "error", 5000);
    }
  }

  async function savePreference(key, path, body) {
    if (toggling) return;
    setToggling(key);
    try {
      const res = await apiFetch(path, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Impossible d’enregistrer");
      setProfile(data.driver);
    } catch (err) {
      toast(err.message, "error", 4000);
    } finally {
      setToggling(null);
    }
  }

  const classes = profile?.acceptsClasses || [];
  const petIsOwnClass = profile?.vehicleClass === "pet";
  const acceptsPet = petIsOwnClass || classes.includes("pet");
  const acceptsCash = profile?.tripPrefs?.acceptCash !== false;

  function handleTogglePet() {
    if (petIsOwnClass) return toast("StrasDrive Pet est votre gamme principale", "info", 3000);
    savePreference("pet", "/api/drivers/me/classes", {
      acceptsClasses: acceptsPet ? classes.filter((c) => c !== "pet") : [...classes, "pet"],
    });
  }

  function handleToggleCash() {
    savePreference("cash", "/api/drivers/me/preferences", { tripPrefs: { acceptCash: !acceptsCash } });
  }

  async function reloadDestination() {
    try {
      const res = await apiFetch("/api/drivers/me");
      if (res.ok) setProfile((await res.json()).driver);
    } catch {
      /* the provider refreshes the profile regularly */
    }
  }

  function handleArrive() {
    const problem = pickupZoneProblem(position, ride.pickup, ARRIVAL_ZONE_METERS);
    setArrivalNotice(problem || "");
    if (!problem) run(arrive, "Le passager est prévenu de votre arrivée");
  }

  async function handleStart() {
    const ok = await run(() => start(pinValue), "Course démarrée");
    if (ok) {
      setPinOpen(false);
      setPinValue("");
    }
  }

  async function handleComplete() {
    return run(async () => setReceipt(await complete()));
  }

  async function handleCancel(reason) {
    const ok = await run(() => cancelTrip(reason), "Course annulée");
    if (ok) setCancelOpen(false);
  }

  async function startNativeNavigation() {
    if (!position || !Number.isFinite(target?.lat)) return toast("Position GPS indisponible", "error", 3000);
    try {
      await StrasDriveNavigation.start({
        originLat: position.lat,
        originLng: position.lng,
        destinationLat: target.lat,
        destinationLng: target.lng,
      });
    } catch {
      toast("Impossible d’ouvrir la navigation", "error", 4000);
    }
  }

  const openChat = () => {
    setChatOpen(true);
    setUnread(0);
    setLastMsg(null);
  };

  const receiptModal = (
    <Modal open={Boolean(receipt)} onClose={() => setReceipt(null)} title="Course terminée">
      {receipt && (
        <div className="text-center">
          <div className="mono-nums" style={{ fontSize: "2.4rem", fontWeight: 800 }}>
            {money(receipt.fare?.driverEarnings)}
          </div>
          <p className="small muted mt-1 mb-4">Votre gain pour cette course</p>
          <button type="button" className="btn btn-primary btn-full" onClick={() => setReceipt(null)}>
            Continuer
          </button>
        </div>
      )}
    </Modal>
  );

  if (!ride)
    return (
      <>
        <DriverHome
          loading={loading}
          online={online}
          waiting={!offer}
          busy={busy}
          isConnected={isConnected}
          needsVehicle={Boolean(profile && !profile.vehicle?.plate)}
          position={currentPosition}
          center={currentPosition || { lat: 48.5734, lng: 7.7521 }}
          onToggle={handleToggle}
          acceptsPet={acceptsPet}
          togglingPet={toggling === "pet"}
          onTogglePet={handleTogglePet}
          acceptsCash={acceptsCash}
          togglingCash={toggling === "cash"}
          onToggleCash={handleToggleCash}
          onWaybill={() => setWaybillOpen(true)}
          destination={profile?.destination}
          reloadDestination={reloadDestination}
        />
        <Waybill open={waybillOpen} onClose={() => setWaybillOpen(false)} />
        {receiptModal}
      </>
    );

  return (
    <div className="ride-page">
      <div className="map-fill">
        <MapView
          center={currentPosition || undefined}
          zoom={15}
          userPosition={currentPosition || undefined}
          followPosition={moving ? position || undefined : undefined}
          navigationMode={moving}
          pickup={status !== "in_progress" ? ride.pickup : undefined}
          dropoff={status === "in_progress" ? ride.dropoff : undefined}
          routeGeometry={geometry}
          fit={status === "arrived"}
        />
      </div>

      <SpeedLimitBadge position={position} />

      <div className="drv-sheet card card-pad animate-in">
        <div className="drv-sheet-header flex items-center justify-between mb-3">
          <span className="badge badge-gold badge-dot">
            {status === "accepted" && "Vers la prise en charge"}
            {status === "arrived" && "En attente du passager"}
            {status === "in_progress" && "Course en cours"}
          </span>
          <span className="drv-sheet-earnings mono-nums">{money(ride.fare?.driverEarnings)}</span>
        </div>

        {moving && route?.durationSeconds > 0 && (
          <p className="small mb-2" style={{ fontWeight: 700 }}>
            {formatDistance(route.distanceMeters || 0)} · {formatDuration(route.durationSeconds)} · arrivée{" "}
            {arrivalClock(route.durationSeconds)}
          </p>
        )}
        {radars?.count > 0 && <p className="drv-sheet-radar-pill tiny">Radars sur l’itinéraire : {radars.count}</p>}

        <PassengerInfo ride={ride} />
        <p className="drv-sheet-address small muted mt-2 mb-3">{target?.address}</p>

        {status === "arrived" && (
          <PickupWaitingTimer
            arrivedAt={ride.arrived_at}
            rate={ride.fare?.pickupWaitingRate || 0}
            onNoShow={() => handleCancel("rider_no_show")}
            disabled={actionBusy}
          />
        )}
        {status === "accepted" && arrivalNotice && (
          <p className="small mb-2" role="alert">
            {arrivalNotice}
          </p>
        )}

        <div className="drv-sheet-actions flex-col gap-2 mt-2">
          {status === "accepted" && (
            <button
              type="button"
              className="btn btn-primary btn-lg btn-full"
              onClick={handleArrive}
              disabled={actionBusy}
            >
              <Flag size={18} /> Je suis arrivé
            </button>
          )}
          {status === "arrived" && (
            <button
              type="button"
              className="btn btn-primary btn-lg btn-full"
              onClick={() => setPinOpen(true)}
              disabled={actionBusy}
            >
              <KeyRound size={18} /> Saisir le code pour démarrer
            </button>
          )}
          {status === "in_progress" && <FinishRideButton onConfirm={handleComplete} disabled={actionBusy} />}

          {Capacitor.getPlatform() === "ios" ? (
            <button type="button" className="btn btn-secondary btn-full" onClick={startNativeNavigation}>
              <Navigation size={17} /> Navigation
            </button>
          ) : (
            <ExternalNavigationButton destination={target} />
          )}

          <div className="flex gap-2">
            <button type="button" className="btn btn-secondary flex-1" onClick={openChat}>
              <MessageCircle size={16} /> Chat{unread > 0 ? ` (${unread})` : ""}
            </button>
            <button type="button" className="btn btn-secondary flex-1" onClick={() => setWaybillOpen(true)}>
              <FileText size={16} /> Bon de course
            </button>
          </div>

          <RideSafety ride={ride} />
          {status === "in_progress" && <RidePauseButton key={ride.id} rideId={ride.id} />}
          {status !== "in_progress" && (
            <button type="button" className="btn btn-danger btn-full" onClick={() => setCancelOpen(true)}>
              Annuler la course
            </button>
          )}
        </div>

        <DriverNextRideCard ride={nextRide} />
      </div>

      <MessageAlert
        message={chatOpen ? null : lastMsg}
        fromLabel="Passager"
        count={unread}
        onOpen={openChat}
        onDismiss={() => setLastMsg(null)}
      />

      <Modal open={pinOpen} onClose={() => setPinOpen(false)} title="Code du passager">
        <p className="small muted mb-4">Demandez au passager son code à 4 chiffres.</p>
        <input
          className="input text-center mono-nums"
          value={pinValue}
          onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          maxLength={4}
          aria-label="Code du passager"
          autoFocus
        />
        <button
          type="button"
          className="btn btn-primary btn-full mt-4"
          onClick={handleStart}
          disabled={pinValue.length !== 4 || actionBusy}
        >
          Démarrer la course
        </button>
      </Modal>

      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Annuler cette course ?">
        <div className="flex-col gap-2">
          {advanceCashAllowed(ride) && (
            <button
              type="button"
              className="btn btn-secondary btn-full"
              disabled={actionBusy}
              onClick={() => handleCancel("advance_refused")}
            >
              {ADVANCE_REFUSAL}
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger btn-full"
            disabled={actionBusy}
            onClick={() => handleCancel("Annulée par le chauffeur")}
          >
            Oui, annuler la course
          </button>
          <button type="button" className="btn btn-ghost btn-full" onClick={() => setCancelOpen(false)}>
            Conserver la course
          </button>
        </div>
      </Modal>

      {receiptModal}
      <Waybill open={waybillOpen} onClose={() => setWaybillOpen(false)} />
      <ChatSheet
        rideId={ride.id}
        role="driver"
        messages={ride.messages || []}
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        counterpartName="Passager"
      />
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/driver/dashboard")({
  component: () => (
    <DriverLayout>
      <DriverDashboard />
    </DriverLayout>
  ),
});

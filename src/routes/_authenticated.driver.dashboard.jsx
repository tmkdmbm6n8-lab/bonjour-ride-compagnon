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
import {
  MessageCircle,
  KeyRound,
  Flag,
  FileText,
  ChevronUp,
  ChevronDown,
  CreditCard,
  Banknote,
  ArrowUp,
  CornerUpLeft,
  CornerUpRight,
  X,
} from "lucide-react";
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
import { formatDistance, formatDuration, roadDistanceMeters } from "@/lib/utils/geo";
import { playSound } from "@/lib/sounds";
import ExternalNavigationButton from "@/components/driver/ExternalNavigationButton";
import { useLiveRoute } from "@/hooks/useLiveRoute";
import useRouteRadars from "@/hooks/useRouteRadars";
import { projectRoute } from "@/lib/navigation-progress";
import { drawableRoute, arrivalClock } from "@/lib/utils/route-display";

// Plugin natif iOS : le guidage Mapbox est inséré derrière la page web, entre la fiche passager et le volet du bas.
const StrasDriveNavigation = registerPlugin("StrasDriveNavigation");
const NATIVE_NAV = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

// Hauteur (px) sous laquelle la fiche passager se place, pour ne pas cacher la consigne du GPS natif.
// Ajuste cette valeur si la fiche chevauche la consigne ou laisse un trou.
const NAV_BAR_OFFSET = 150;

// Haut de l’écran, sous l’encoche (même valeur que la fiche passager dans styles.css).
const TOP = "max(36px, calc(env(safe-area-inset-top, 0px) + 14px))";

/** Prochaine manœuvre située devant le chauffeur sur le tracé. */
function nextManeuver(steps, geometry, position) {
  if (!steps?.length || !geometry || !position) return null;
  const here = projectRoute(geometry, position);
  if (!here) return null;
  return (
    steps.find((step) => {
      const at = projectRoute(geometry, { lng: step.location[0], lat: step.location[1] });
      return at && at.index + at.t > here.index + here.t;
    }) || null
  );
}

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

  const [detailsOpen, setDetailsOpen] = useState(false);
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

  const [nativeNav, setNativeNav] = useState(false);
  const [nativeFailed, setNativeFailed] = useState(false);
  const barRef = useRef(null);
  const dockRef = useRef(null);
  const tLat = target?.lat;
  const tLng = target?.lng;
  const oLat = currentPosition?.lat;
  const oLng = currentPosition?.lng;
  const haveOrigin = Number.isFinite(oLat) && Number.isFinite(oLng);
  useEffect(() => setNativeFailed(false), [ride?.id]);
  const nativePending = NATIVE_NAV && moving && !nativeFailed && !nativeNav;
  const originRef = useRef(null);
  originRef.current = haveOrigin ? { lat: oLat, lng: oLng } : null;

  // Zone laissée au guidage natif : sous la fiche passager, au-dessus du volet du bas.
  // Le guidage natif prend tout l'écran de la page ; la fiche passager et le volet du bas sont posés par-dessus.
  const measure = () => ({ top: 0, bottom: 0 });

  useEffect(() => {
    if (!NATIVE_NAV || nativeFailed || !moving || !ride?.id || !Number.isFinite(tLat) || !originRef.current)
      return undefined;
    let cancelled = false;
    const origin = originRef.current;
    const closed = StrasDriveNavigation.addListener("closed", () => {
      if (cancelled) return;
      setNativeNav(false);
      setNativeFailed(true); // le chauffeur a fermé le guidage : retour à la carte web
    });
    // "layout" n'existe que dans la version de l'app qui sait intégrer le guidage.
    // Une ancienne version l'ignore : on garde alors la carte web au lieu d'ouvrir une page à part.
    StrasDriveNavigation.layout(measure())
      .then(() =>
        StrasDriveNavigation.start({
          originLat: origin.lat,
          originLng: origin.lng,
          destinationLat: tLat,
          destinationLng: tLng,
          embedded: true,
          ...measure(),
        }),
      )
      .then(() => {
        if (cancelled) StrasDriveNavigation.stop().catch(() => {});
        else setNativeNav(true);
      })
      .catch(() => {
        if (!cancelled) setNativeFailed(true);
      });
    return () => {
      cancelled = true;
      setNativeNav(false);
      StrasDriveNavigation.stop().catch(() => {});
      closed.then((h) => h.remove()).catch(() => {});
    };
  }, [ride?.id, status, tLat, tLng, moving, nativeFailed, haveOrigin]); // eslint-disable-line react-hooks/exhaustive-deps

  // Le volet du bas change de taille (détails, minuteur, boutons) : on ajuste la zone native.
  useEffect(() => {
    if (!nativeNav) return undefined;
    document.documentElement.classList.add("native-nav");
    const update = () => StrasDriveNavigation.layout(measure()).catch(() => {});
    const observer = new ResizeObserver(update);
    if (dockRef.current) observer.observe(dockRef.current);
    if (barRef.current) observer.observe(barRef.current);
    window.addEventListener("resize", update);
    update();
    return () => {
      document.documentElement.classList.remove("native-nav");
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [nativeNav]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const maneuver = moving && !nativeNav ? nextManeuver(route?.steps, geometry, position) : null;
  const ManeuverIcon = maneuver?.modifier?.includes("left")
    ? CornerUpLeft
    : maneuver?.modifier?.includes("right")
      ? CornerUpRight
      : ArrowUp;
  const cash = ride.payment?.method === "cash";
  const PaymentIcon = cash ? Banknote : CreditCard;
  const stage =
    status === "accepted" ? "Vers la prise en charge" : status === "arrived" ? "Passager prévenu" : "Course en cours";

  return (
    <div className="drv-active-ride-page">
      <style>{`html.native-nav, html.native-nav body, html.native-nav :has(.drv-active-ride-page), html.native-nav .drv-active-ride-page { background: transparent !important; }`}</style>
      {!nativeNav && !nativePending && (
        <div style={{ position: "absolute", inset: 0 }}>
          <MapView
            center={currentPosition || undefined}
            zoom={16}
            userPosition={currentPosition || undefined}
            followPosition={moving ? position || undefined : undefined}
            navigationMode={moving}
            pickup={status !== "in_progress" ? ride.pickup : undefined}
            dropoff={status === "in_progress" ? ride.dropoff : undefined}
            routeGeometry={geometry}
          />
        </div>
      )}

      {maneuver && (
        <div
          role="status"
          style={{
            position: "absolute",
            top: TOP,
            left: 12,
            right: 12,
            zIndex: 21,
            height: 92,
            display: "flex",
            alignItems: "center",
            gap: 14,
            padding: "0 16px",
            borderRadius: 18,
            background: "#fff",
            color: "#111827",
            boxShadow: "0 8px 24px #0008",
          }}
        >
          <div style={{ textAlign: "center", minWidth: 62 }}>
            <ManeuverIcon size={38} strokeWidth={3} aria-hidden="true" />
            <div className="mono-nums" style={{ fontSize: 15, fontWeight: 700 }}>
              {formatDistance(roadDistanceMeters(position, { lng: maneuver.location[0], lat: maneuver.location[1] }))}
            </div>
          </div>
          <strong style={{ fontSize: 19, lineHeight: 1.2, maxHeight: 69, overflow: "hidden" }}>
            {maneuver.instruction}
          </strong>
        </div>
      )}

      <div
        ref={barRef}
        className="drv-top-passenger-bar"
        style={
          nativeNav
            ? { top: `calc(env(safe-area-inset-top, 0px) + ${NAV_BAR_OFFSET}px)` }
            : maneuver
              ? { top: `calc(${TOP} + 100px)` }
              : undefined
        }
      >
        <PassengerInfo ride={ride} />
        <div className="drv-client-actions">
          <button type="button" className="drv-circle-btn" onClick={openChat} aria-label="Chat avec le passager">
            <MessageCircle size={20} />
          </button>
          <button
            type="button"
            className="drv-circle-btn"
            onClick={() => setWaybillOpen(true)}
            aria-label="Bon de course"
          >
            <FileText size={20} />
          </button>
        </div>
      </div>

      {!nativeNav && !nativePending && <SpeedLimitBadge position={position} />}

      <div className="drv-ride-dock" ref={dockRef}>
        <div className="drv-mid-actions-bar">
          <RidePauseButton key={ride.id} rideId={ride.id} />
          {status !== "in_progress" && (
            <button type="button" className="drv-action-pill drv-cancel-pill" onClick={() => setCancelOpen(true)}>
              <X size={16} /> Annuler
            </button>
          )}
        </div>

        <div className="drv-bottom-sheet is-minimal">
          <div className="drv-sheet-header">
            <div>
              <strong className="drv-sheet-earnings mono-nums">{money(ride.fare?.driverEarnings)}</strong>
              <span className="drv-sheet-stage">{stage}</span>
            </div>
            <PaymentIcon
              size={28}
              color="#34d399"
              role="img"
              aria-label={cash ? "Paiement en espèces" : "Paiement par carte"}
            />
            <button
              type="button"
              className="drv-sheet-toggle"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((v) => !v)}
            >
              Détails {detailsOpen ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          </div>

          <p className="drv-sheet-address text-center">{target?.address}</p>

          {moving && route?.durationSeconds > 0 && (
            <div className="drv-sheet-summary">
              <span>
                {formatDistance(route.distanceMeters || 0)} · {formatDuration(route.durationSeconds)}
              </span>
              <span>Arrivée {arrivalClock(route.durationSeconds)}</span>
            </div>
          )}

          {detailsOpen && (
            <div className="drv-sheet-details">
              <p className="drv-sheet-address">Destination : {ride.dropoff?.address}</p>
              {radars?.count > 0 && <p className="drv-sheet-radar-pill has-radars">Radars : {radars.count}</p>}
              <div className="flex gap-2 items-center">
                <ExternalNavigationButton destination={target} />
                <RideSafety ride={ride} />
              </div>
            </div>
          )}

          {status === "arrived" && (
            <PickupWaitingTimer
              arrivedAt={ride.arrived_at}
              rate={ride.fare?.pickupWaitingRate || 0}
              onNoShow={() => handleCancel("rider_no_show")}
              disabled={actionBusy}
            />
          )}

          <div className="drv-sheet-actions mt-2">
            {status === "accepted" && arrivalNotice && <p role="alert">{arrivalNotice}</p>}
            {status === "accepted" && (
              <button
                type="button"
                className="btn btn-primary btn-full drv-arrival-button"
                onClick={handleArrive}
                disabled={actionBusy}
              >
                <Flag size={18} /> Je suis arrivé
              </button>
            )}
            {status === "arrived" && (
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => setPinOpen(true)}
                disabled={actionBusy}
              >
                <KeyRound size={18} /> Saisir le PIN pour démarrer
              </button>
            )}
            {status === "in_progress" && <FinishRideButton onConfirm={handleComplete} disabled={actionBusy} />}
          </div>

          <DriverNextRideCard ride={nextRide} />
        </div>
      </div>

      <MessageAlert
        message={chatOpen ? null : lastMsg}
        fromLabel="Passager"
        count={unread}
        onOpen={openChat}
        onDismiss={() => setLastMsg(null)}
      />

      <Modal open={pinOpen} onClose={() => setPinOpen(false)} title="PIN du passager">
        <p className="small muted mb-4">Demandez au passager son PIN à 4 chiffres.</p>
        <input
          className="input text-center mono-nums"
          value={pinValue}
          onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
          inputMode="numeric"
          maxLength={4}
          aria-label="PIN du passager"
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

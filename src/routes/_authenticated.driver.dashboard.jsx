import { Capacitor, registerPlugin } from "@capacitor/core";
import SpeedLimitBadge from "@/components/driver/SpeedLimitBadge";
import { publishRefresh } from "@/lib/live-refresh";
import PickupWaitingTimer from "@/components/ride/PickupWaitingTimer";
import { ADVANCE_REFUSAL } from "@/lib/cancellation-rules";
import CloseControl from "@/components/ui/CloseControl";
import { ShieldAlert } from "lucide-react";
import RidePauseButton from "@/components/driver/RidePauseButton";
import FinishRideButton from "@/components/driver/FinishRideButton";
import DriverNextRideCard from "@/components/driver/DriverNextRideCard";
import RideSafety from "@/components/ride/RideSafety";
import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import { apiFetch as fetch } from "@/lib/archive-fetch";
("use client");

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/lib/archive-navigation";
import {
  Navigation,
  Radar,
  MessageCircle,
  X,
  KeyRound,
  Flag,
  Phone,
  FileText,
  ChevronUp,
  ChevronDown,
  CreditCard,
  Banknote,
} from "lucide-react";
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
import { money, VEHICLE_LABELS } from "@/components/ui/bits";
import { useDriverActivity } from "@/context/DriverActivityProvider";
import { formatDistance, formatDuration, roadDistanceMeters, etaMinutes as etaFor } from "@/lib/utils/geo";
import { playSound } from "@/lib/sounds";
import ExternalNavigationButton from "@/components/driver/ExternalNavigationButton";
import { useLiveRoute } from "@/hooks/useLiveRoute";
import useRouteRadars from "@/hooks/useRouteRadars";
import { routeQualityLabel } from "@/lib/vtc-routing";
import { drawableRoute, arrivalClock } from "@/lib/utils/route-display";

const StrasDriveNavigation = registerPlugin("StrasDriveNavigation");

function DriverDashboard() {
  const toast = useToast();
  const [waybillOpen, setWaybillOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [lastMsg, setLastMsg] = useState(null);
  const [pinValue, setPinValue] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [arrivalNotice, setArrivalNotice] = useState("");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [customReason, setCustomReason] = useState("");

  const [receipt, setReceipt] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [unread, setUnread] = useState(0);

  const onEvent = useCallback((type, payload) => {
    if (type === "NEW_MESSAGE") {
      setUnread((count) => count + 1);
      whenChatMessageReady(payload.message, { role: "driver" })
        .then((ready) => {
          setLastMsg(ready);
          playSound("message");
        })
        .catch(() => {});
    }
  }, []);

  const {
    online,
    ride,
    nextRide,
    offer,
    loading,
    busy,
    isConnected,
    profile,
    position,
    goOnline,
    goOffline,
    arrive,
    start,
    complete,
    cancelTrip,
  } = useDriverActivity({ onEvent });

  // Availability and incoming offers are owned by the persistent app provider.
  const { position: idlePosition } = useGeolocation({ watch: false });
  const currentPosition = position || idlePosition;
  const reloadDestination = () => {};

  async function handleToggle() {
    try {
      if (online) await goOffline();
      else {
        await goOnline();
      }
    } catch (err) {
      if (err.code === "NO_VEHICLE") {
        toast("Ajoutez d’abord les informations de votre véhicule", "error", 5000);
      } else {
        toast(err.message, "error", 5000);
      }
    }
  }

  async function run(fn, success) {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await fn();
      if (success) toast(success, "success");
    } catch (err) {
      toast(err.message, "error", 4000);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleStart() {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await start(pinValue);
      setPinOpen(false);
      setPinValue("");
      toast("Course démarrée", "success");
    } catch (err) {
      toast(err.message, "error", 4000);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleArrive() {
    if (actionBusy || !ride) return;
    if (position) {
      const problem = pickupZoneProblem(position, ride.pickup, ARRIVAL_ZONE_METERS);
      if (problem) {
        setArrivalNotice(problem);
        return;
      }
    }
    setActionBusy(true);
    try {
      if (!navigator.geolocation) throw new Error("Position GPS introuvable — activez la localisation");
      const location = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(
          (fix) => resolve({ lat: fix.coords.latitude, lng: fix.coords.longitude }),
          () => reject(new Error("Position GPS introuvable — activez la localisation et réessayez.")),
          { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
        ),
      );
      const problem = pickupZoneProblem(location, ride.pickup, ARRIVAL_ZONE_METERS);
      if (problem) {
        setArrivalNotice(problem);
        return;
      }
      const res = await fetch("/api/drivers/location", { method: "POST", body: JSON.stringify(location) });
      const data = await res.json();
      if (!res.ok || data.ignored) throw new Error(data.error || "Impossible de transmettre votre position.");
      await arrive();
      toast("Le passager a été informé de votre arrivée", "success");
    } catch (error) {
      if (/GPS|localisation|prise en charge/i.test(error.message || "")) setArrivalNotice(error.message);
      else toast(error.message || "Impossible de signaler votre arrivée", "error", 4000);
    } finally {
      setActionBusy(false);
    }
  }

  async function handleComplete() {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      const finished = await complete();
      setReceipt(finished);
      return true;
    } catch (err) {
      toast(err.message, "error", 4000);
      return false;
    } finally {
      setActionBusy(false);
    }
  }

  const liveRoute = useLiveRoute(ride?.id, ride?.status);
  const driverRoute = useMemo(
    () =>
      drawableRoute(liveRoute?.status === ride?.status ? liveRoute?.geometry : null, liveRoute?.source) ||
      (ride?.status === "in_progress" ? drawableRoute(ride.route?.geometry, ride.route?.source) : undefined),
    [liveRoute, ride?.status, ride?.route],
  );
  const routeRadars = useRouteRadars(ride?.id, ride?.status, driverRoute, position);
  const liveLeg = useMemo(() => {
    if (!ride || (ride.status !== "accepted" && ride.status !== "in_progress")) return null;
    const label = ride.status === "in_progress" ? "jusqu’à destination" : "jusqu’au point de prise en charge";
    if (liveRoute?.status === ride.status) {
      return {
        meters: liveRoute.distanceMeters,
        minutes: Math.max(1, Math.round(liveRoute.durationSeconds / 60)),
        seconds: liveRoute.durationSeconds,
        label,
        quality: routeQualityLabel(liveRoute),
        approximate: liveRoute.approximate,
      };
    }
    if (!position) return null;
    const target = ride.status === "in_progress" ? ride.dropoff : ride.pickup;
    const meters = roadDistanceMeters(position, { lat: target.lat, lng: target.lng });
    return {
      meters,
      minutes: etaFor(meters),
      seconds: etaFor(meters) * 60,
      label,
      quality: "Calcul de l’itinéraire…",
      approximate: true,
    };
  }, [ride, position, liveRoute]);

  const legTarget = ride
    ? ride.status === "in_progress"
      ? { lat: ride.dropoff.lat, lng: ride.dropoff.lng }
      : ride.status === "accepted"
        ? { lat: ride.pickup.lat, lng: ride.pickup.lng }
        : null
    : null;
  const navigating = Boolean(legTarget);
  const { position: navigationFix } = useGeolocation({ watch: navigating || ride?.status === "arrived", maxAge: 0 });
  const nativeNavigation = Capacitor.getPlatform() === "ios" && Capacitor.isPluginAvailable("StrasDriveNavigation");
  const navigationLegKey = legTarget && ride ? ride.id + ":" + ride.status : null;
  const launchedLeg = useRef(null);
  const nativeQueue = useRef(Promise.resolve());
  const openNativeNavigation = useCallback(() => {
    const fix = navigationFix || position;
    if (!nativeNavigation || !legTarget || !fix) return;
    const coordinates = [fix.lat, fix.lng, legTarget.lat, legTarget.lng].map(Number);
    if (!coordinates.every(Number.isFinite)) return;
    launchedLeg.current = navigationLegKey;
    nativeQueue.current = nativeQueue.current
      .catch(() => {})
      .then(async () => {
        await StrasDriveNavigation.stop();
        await StrasDriveNavigation.start({
          originLat: coordinates[0],
          originLng: coordinates[1],
          destinationLat: coordinates[2],
          destinationLng: coordinates[3],
        });
      })
      .catch(() => toast("Navigation Mapbox indisponible. Réessayez.", "error"));
  }, [nativeNavigation, navigationFix, position, legTarget, navigationLegKey, toast]);

  // Arrêt propre du GPS natif plein écran pour garder la carte encastrée dans le cockpit
  useEffect(() => {
    if (!nativeNavigation) return;
    if (!navigationLegKey && launchedLeg.current) {
      launchedLeg.current = null;
      nativeQueue.current = nativeQueue.current
        .catch(() => {})
        .then(() => StrasDriveNavigation.stop())
        .catch(() => {});
    }
  }, [nativeNavigation, navigationLegKey]);

  useEffect(
    () => () => {
      if (nativeNavigation)
        nativeQueue.current = nativeQueue.current
          .catch(() => {})
          .then(() => StrasDriveNavigation.stop())
          .catch(() => {});
    },
    [nativeNavigation],
  );
  const needsVehicle = profile && !profile.vehicle?.plate;
  const center = currentPosition || { lat: 48.5734, lng: 7.7521 };

  const [togglingPet, setTogglingPet] = useState(false);
  const acceptsPet = (profile?.acceptsClasses || []).includes("pet");

  async function handleTogglePet() {
    setTogglingPet(true);
    const current = profile?.acceptsClasses || [];
    const next = acceptsPet ? current.filter((c) => c !== "pet") : [...current, "pet"];
    try {
      const res = await fetch("/api/drivers/me/classes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acceptsClasses: next }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "Erreur de mise à jour", "error");
      else {
        toast(
          next.includes("pet")
            ? "StrasDrive Pet activé : vous recevrez les courses avec animaux"
            : "StrasDrive Pet désactivé",
          "success",
        );
        if (!data.offline && navigator.onLine !== false) window.location.reload();
      }
    } catch {
      toast("Erreur de connexion", "error");
    } finally {
      setTogglingPet(false);
    }
  }
  const [togglingCash, setTogglingCash] = useState(false);
  const acceptsCash = profile?.tripPrefs?.acceptCash !== false;

  async function handleToggleCash() {
    setTogglingCash(true);
    const next = !acceptsCash;
    try {
      const res = await fetch("/api/drivers/me/preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripPrefs: { acceptCash: next } }),
      });
      const data = await res.json();
      if (!res.ok) toast(data.error || "Erreur de mise à jour", "error");
      else {
        toast(next ? "Paiements en espèces activés" : "Paiements en espèces désactivés", "success");
        if (profile?.tripPrefs) profile.tripPrefs.acceptCash = next;
      }
    } catch {
      toast("Erreur de connexion", "error");
    } finally {
      setTogglingCash(false);
    }
  }

  const destination = profile?.destination;

  return (
    <>
      {profile?.isReportSuspended && !ride ? (
        <section className="driver-suspension-screen" role="status">
          <ShieldAlert size={48} aria-hidden="true" />
          <h1>Compte chauffeur suspendu</h1>
          <p>Votre activité chauffeur est suspendue à cause de plusieurs signalements. Contactez l’assistance.</p>
          <Link href="/contact?topic=driver_support" className="btn btn-primary btn-full">
            Contacter l’assistance
          </Link>
          <Link href="/dashboard" className="btn btn-secondary btn-full">
            Passer en mode passager
          </Link>
          {ride && ["accepted", "arrived"].includes(ride.status) && (
            <button className="btn btn-secondary btn-full" onClick={() => setCancelOpen(true)}>
              Annuler la course en attente
            </button>
          )}
          {ride?.status === "in_progress" && <FinishRideButton onConfirm={handleComplete} disabled={actionBusy} />}
        </section>
      ) : ride ? (
        <div className="drv-active-ride-page">
          {/* 1. Carte de course encastrée avec suivi et navigation active */}
          <div className="map-fill" style={{ position: "absolute", inset: 0 }}>
            <MapView
              center={center}
              zoom={16.8}
              userPosition={(navigating ? navigationFix || position : position) || undefined}
              driverPosition={position || undefined}
              pickup={ride ? { lat: ride.pickup.lat, lng: ride.pickup.lng } : undefined}
              dropoff={
                ride && ride.status === "in_progress" ? { lat: ride.dropoff.lat, lng: ride.dropoff.lng } : undefined
              }
              destination={destination?.target}
              routeGeometry={driverRoute}
              fit={!navigating}
              fitTo={[position, ride.status === "in_progress" ? ride.dropoff : ride.pickup].filter(Boolean)}
              navigationMode={navigating}
              followPosition={navigating ? navigationFix || position : undefined}
            />
          </div>

          {/* 2. Tout en haut : Fiche passager */}
          <div className="drv-top-passenger-bar">
            <PassengerInfo key={ride.id} ride={ride} />

            <div className="drv-client-actions">
              {ride.rider?.phone && (
                <a href={`tel:${ride.rider.phone}`} className="drv-circle-btn is-call" title="Appeler">
                  <Phone size={18} />
                </a>
              )}
              <button
                className={`drv-circle-btn ${unread > 0 ? "has-unread" : ""}`}
                onClick={() => {
                  setChatOpen(true);
                  setUnread(0);
                  setLastMsg(null);
                }}
                title="Message"
              >
                <MessageCircle size={18} />
                {unread > 0 && <span className="drv-badge-dot" />}
              </button>
              <button className="drv-circle-btn" onClick={() => setWaybillOpen(true)} title="Feuille de route légale">
                <FileText size={18} />
              </button>
            </div>
          </div>

          {/* 3. Au-dessus du volet bas : Pause 2 min et Annuler */}
          <div className="drv-ride-dock">
            <div
              className="drv-mid-actions-bar"
              style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}
            >
              {["accepted", "arrived", "in_progress"].includes(ride.status) && (
                <SpeedLimitBadge key={ride.id} position={navigationFix} />
              )}
              <div
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 8, marginLeft: "auto" }}
              >
                {ride.status !== "in_progress" && (
                  <button className="drv-action-pill drv-cancel-pill" onClick={() => setCancelOpen(true)}>
                    <X size={16} />
                    <span>Annuler</span>
                  </button>
                )}
                <RidePauseButton key={ride.id} rideId={ride.id} />
              </div>
            </div>

            {/* 4. Tout en bas : Volet rétractable d'informations centré */}
            <div className="drv-bottom-sheet is-minimal">
              <DriverNextRideCard ride={nextRide} />
              <div className="drv-sheet-header">
                <div>
                  <span className="drv-sheet-stage">
                    {ride.status === "accepted"
                      ? "Vers le passager"
                      : ride.status === "arrived"
                        ? "Passager prévenu"
                        : "Course en cours"}
                  </span>
                  <strong className="drv-sheet-earnings mono-nums">{money(ride.fare?.driverEarnings)}</strong>
                  {ride.payment?.method === "cash" ? (
                    <span
                      className="drv-payment-icon drv-payment-icon--cash"
                      role="img"
                      aria-label="Paiement en espèces"
                      title="Espèces"
                    >
                      <Banknote size={20} aria-hidden="true" />
                    </span>
                  ) : (
                    <span
                      className="drv-payment-icon drv-payment-icon--card"
                      role="img"
                      aria-label="Paiement par carte"
                      title="Carte bancaire"
                    >
                      <CreditCard size={20} aria-hidden="true" />
                    </span>
                  )}
                </div>
                <button
                  className="drv-sheet-toggle"
                  aria-expanded={detailsOpen}
                  aria-controls="active-ride-details"
                  onClick={() => setDetailsOpen(!detailsOpen)}
                >
                  Détails {detailsOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                </button>
              </div>
              <p className="drv-sheet-address">
                {ride.status === "in_progress" ? ride.dropoff?.address : ride.pickup?.address}
              </p>

              {nativeNavigation && navigating && (
                <button type="button" className="drv-sheet-toggle" onClick={openNativeNavigation}>
                  Ouvrir la navigation Mapbox
                </button>
              )}
              {navigating && (
                <div className="drv-sheet-summary">
                  {liveLeg && (
                    <span>
                      {formatDuration(liveLeg.seconds)} · {formatDistance(liveLeg.meters)}
                      {liveLeg.approximate ? " · estimé" : ""}
                    </span>
                  )}
                  <span className={`drv-sheet-radar-pill ${routeRadars.count > 0 ? "has-radars" : ""}`} role="status">
                    <Radar size={15} aria-hidden="true" />
                    {routeRadars.count == null
                      ? routeRadars.loading
                        ? "Radars…"
                        : "Radars indisponibles"
                      : `${routeRadars.count} radar${routeRadars.count > 1 ? "s" : ""}`}
                  </span>
                </div>
              )}
              {navigating && (!position || !driverRoute) && (
                <p className="drv-sheet-route-status" role="status">
                  {!position
                    ? "En attente du GPS…"
                    : liveRoute?.approximate
                      ? "Itinéraire indisponible · nouvelle tentative…"
                      : "Calcul du trajet…"}
                </p>
              )}

              {/* Volet dépliable avec tous les détails */}
              {detailsOpen && (
                <div className="drv-sheet-details" id="active-ride-details">
                  <RideSafety ride={ride} />
                  <div className="flex justify-between items-center mb-2 text-sm text-muted">
                    <span>Prise en charge :</span>
                    <span className="text-white truncate max-w-[220px]">{ride.pickup?.address}</span>
                  </div>
                  <div className="flex justify-between items-center mb-2 text-sm text-muted">
                    <span>Destination :</span>
                    <span className="text-white truncate max-w-[220px]">{ride.dropoff?.address}</span>
                  </div>
                  <div className="flex justify-between items-center mb-2 text-sm text-muted">
                    <span>Mode de règlement :</span>
                    {ride.payment?.method === "cash" ? (
                      <span
                        className="drv-payment-icon drv-payment-icon--cash"
                        role="img"
                        aria-label="Paiement en espèces"
                        title="Espèces"
                      >
                        <Banknote size={20} aria-hidden="true" />
                      </span>
                    ) : (
                      <span
                        className="drv-payment-icon drv-payment-icon--card"
                        role="img"
                        aria-label="Paiement par carte"
                        title="Carte bancaire"
                      >
                        <CreditCard size={20} aria-hidden="true" />
                      </span>
                    )}
                  </div>
                  {ride.payment?.method === "cash" && (
                    <div className="drv-cash-alert mb-3">
                      <span>Espèces à encaisser :</span>
                      <strong>{money(ride.fare?.total)}</strong>
                    </div>
                  )}
                </div>
              )}

              <div className="drv-sheet-actions">
                {legTarget && <ExternalNavigationButton key={`${ride.id}:${ride.status}`} destination={legTarget} />}

                {/* Bouton d'action principal */}
                {ride.status === "accepted" && (
                  <button
                    className="btn btn-primary btn-lg btn-full drv-arrival-button"
                    onClick={handleArrive}
                    disabled={actionBusy}
                  >
                    <Flag size={18} /> Je suis arrivé
                  </button>
                )}
                {ride.status === "arrived" && (
                  <PickupWaitingTimer
                    arrivedAt={ride.arrived_at}
                    rate={ride.fare?.pickupWaitingRate || 0}
                    onNoShow={() => run(() => cancelTrip("rider_no_show"), "Course annulée pour absence du passager")}
                    disabled={actionBusy}
                  />
                )}
                {ride.status === "arrived" && (
                  <button
                    className="btn btn-primary btn-lg btn-full"
                    onClick={() => setPinOpen(true)}
                    disabled={actionBusy}
                  >
                    <KeyRound size={18} /> Saisir le PIN pour démarrer
                  </button>
                )}
                {ride.status === "in_progress" && <FinishRideButton onConfirm={handleComplete} disabled={actionBusy} />}
              </div>
            </div>
          </div>

          <MessageAlert
            message={chatOpen ? null : lastMsg}
            fromLabel="Passager"
            count={unread}
            onOpen={() => {
              setChatOpen(true);
              setUnread(0);
              setLastMsg(null);
            }}
            onDismiss={() => setLastMsg(null)}
          />

          <Modal open={pinOpen} onClose={() => setPinOpen(false)} title="Code PIN passager">
            <p className="small muted mb-4">Demandez au passager son code à 4 chiffres.</p>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={4}
              value={pinValue}
              onChange={(e) => setPinValue(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="0000"
              className="text-center font-mono text-2xl tracking-widest mb-4"
              autoFocus
            />
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-primary flex-1"
                disabled={pinValue.length !== 4 || actionBusy}
                onClick={handleStart}
              >
                Valider
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setPinOpen(false)}>
                Fermer
              </button>
            </div>
          </Modal>

          <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Annuler la course">
            <p className="small muted mb-4">Choisissez un motif d'annulation :</p>
            <div className="flex flex-col gap-2 mb-4">
              {["Passager introuvable", "Véhicule en panne", "Urgence personnelle", "Autre"].map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`drv-cancel-choice ${cancelReason === r ? "selected" : ""}`}
                  onClick={() => setCancelReason(r)}
                >
                  {r}
                </button>
              ))}
            </div>
            {cancelReason === "Autre" && (
              <textarea
                className="textarea mb-4"
                rows={2}
                placeholder="Précisez la raison…"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
              />
            )}
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-danger flex-1"
                disabled={!cancelReason || (cancelReason === "Autre" && !customReason.trim()) || actionBusy}
                onClick={() => {
                  const finalReason = cancelReason === "Autre" ? customReason.trim() : cancelReason;
                  run(() => cancelTrip(finalReason), "Course annulée");
                  setCancelOpen(false);
                }}
              >
                Confirmer l'annulation
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setCancelOpen(false)}>
                Retour
              </button>
            </div>
          </Modal>

          <ChatSheet
            rideId={ride.id}
            role="driver"
            messages={ride.messages || []}
            open={chatOpen}
            onClose={() => setChatOpen(false)}
            counterpartName="Passager"
          />
        </div>
      ) : (
        <DriverHome
          loading={loading}
          online={online}
          waiting={!offer}
          busy={busy}
          isConnected={isConnected}
          needsVehicle={needsVehicle}
          position={currentPosition}
          center={center}
          onToggle={handleToggle}
          acceptsPet={acceptsPet}
          togglingPet={togglingPet}
          onTogglePet={handleTogglePet}
          acceptsCash={acceptsCash}
          togglingCash={togglingCash}
          onToggleCash={handleToggleCash}
          onWaybill={() => setWaybillOpen(true)}
          destination={destination}
          reloadDestination={() => reloadDestination()}
        />
      )}

      <Waybill open={waybillOpen} onClose={() => setWaybillOpen(false)} />

      {receipt && (
        <Modal open={Boolean(receipt)} onClose={() => setReceipt(null)} title="Course terminée">
          <div className="text-center py-4">
            <p className="text-3xl font-extrabold text-gold mono-nums mb-1">{money(receipt.fare?.driverEarnings)}</p>
            <p className="small muted mb-6">Gain net pour cette course</p>
            <button type="button" className="btn btn-primary btn-full" onClick={() => setReceipt(null)}>
              Continuer
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export const Route = createFileRoute("/_authenticated/driver/dashboard")({
  head: () => ({
    meta: [
      { title: "Conduire · StrasDrive" },
      { name: "description", content: "StrasDrive — conduire, service de mise en relation VTC et tarifs en euros." },
      { property: "og:title", content: "Conduire · StrasDrive" },
      {
        property: "og:description",
        content: "StrasDrive — conduire, service de mise en relation VTC et tarifs en euros.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <DriverLayout>
      <DriverDashboard />
    </DriverLayout>
  ),
});

import TripCard from "@/components/ride/TripCard";
import StopCheck from "@/components/ride/StopCheck";
import RideDispute from "@/components/ride/RideDispute";
import CancellationPolicyNotice from "@/components/ride/CancellationPolicyNotice";
import ActiveRidePanel from "@/components/ride/ActiveRidePanel";
import { createFileRoute } from "@tanstack/react-router";
import RiderLayout from "@/components/RiderLayout";
import UnpaidBalanceCard from "@/components/ride/UnpaidBalanceCard";
import { apiFetch as fetch } from "@/lib/archive-fetch";
("use client");

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { haversineDistance } from "@/lib/utils/geo";
import {
  Wallet,
  Car,
  PawPrint,
  Users,
  Banknote,
  CreditCard,
  Star,
  ChevronRight,
} from "lucide-react";
import Link, { useRouter, useSearchParams } from "@/lib/archive-navigation";
import MapView from "@/components/ArchiveMap";
import { NoDriverBadge, TripPage, VoyagerPanel, useRiderPlaces } from "@/components/rider/Voyager";
import ChatSheet from "@/components/ride/ChatSheet";
import MessageAlert from "@/components/ride/MessageAlert";
import { whenChatMessageReady } from "@/lib/chat-media-cache";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { StarPicker, money } from "@/components/ui/bits";
import useRiderRide from "@/hooks/useRiderRide";
import { paymentMethodLabel } from "@/lib/vtc-pricing";
import FavoriteQuoteRow from "@/components/private-clients/FavoriteQuoteRow";
import FavoriteRideChoice from "@/components/private-clients/FavoriteRideChoice";
import { readPendingClaim } from "@/lib/private-client-claim";
import { playSound } from "@/lib/sounds";
import useVisualViewport from "@/hooks/useVisualViewport";
import useGeolocation from "@/hooks/useGeolocation";
import { useLiveRoute } from "@/hooks/useLiveRoute";
import { riderTripActivity } from "@/lib/live-activity";
import { syncLiveActivity, stopLiveActivity } from "@/lib/live-activity-native";
import { routeQualityLabel } from "@/lib/vtc-routing";
import { readRideDraft, clearRideDraft, saveRideDraft } from "@/lib/ride-draft";
import { drawableRoute, arrivalClock } from "@/lib/utils/route-display";
import { vibrate, setAppBadge } from "@/lib/native-device";
import {
  formatDistance,
  formatDuration,
  roadDistanceMeters,
  etaMinutes as etaFor,
} from "@/lib/utils/geo";
const VEHICLE_META = {
  economy: { name: "Go", icon: Car, blurb: "Des courses au quotidien à prix avantageux" },
  comfort: { name: "Comfort", icon: Star, blurb: "Voitures récentes, plus d’espace pour les jambes" },
  pet: { name: "Pet", icon: PawPrint, blurb: "Voyagez sereinement avec votre animal de compagnie" },
  xl: { name: "XL", icon: Users, blurb: "Jusqu’à 8 passagers" },
};
const CANCEL_REASONS = [
  "Le chauffeur met trop de temps",
  "Réservation faite par erreur",
  "Mes plans ont changé",
  "J’ai trouvé un autre moyen de transport",
];

function RiderDashboard() {
  const toast = useToast();
  const bookingPanelRef = useRef(null);
  const { position: gpsPosition } = useGeolocation({ watch: false });
  const [locatedPosition, setGeo] = useState(null);
  const geo = locatedPosition || gpsPosition;
  const locationRequestRef = useRef(0);

  const router = useRouter();
  const wantsFavorite = useSearchParams().get("favorite") === "1";
  const { places, save: savePlace } = useRiderPlaces();
  const [planning, setPlanning] = useState(false);
  const [settingPlace, setSettingPlace] = useState(null);
  // Booking form state
  const [pickup, setPickup] = useState(null); // {address, lat, lng}
  const [dropoff, setDropoff] = useState(null);
  const [paymentMethod, setPaymentMethod] = useState("card"); // 'card' | 'cash'
  const [pickupText, setPickupText] = useState("");
  const [dropoffText, setDropoffText] = useState("");
  const [estimate, setEstimate] = useState(null); // {route, estimates}
  const [estimating, setEstimating] = useState(false);
  const [vehicleType, setVehicleType] = useState("economy");
  // True only when the rider explicitly picks her favorite driver; any other row means ordinary dispatch.
  const [favoriteSelected, setFavoriteSelected] = useState(false);
  const [pendingClaim, setPendingClaim] = useState(null);
  useEffect(() => {
    setPendingClaim(readPendingClaim());
  }, []);
  const [booking, setBooking] = useState(false);
  const [availability, setAvailability] = useState(null); // {economy:{count,etaMinutes},…}
  const [chatOpen, setChatOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelPolicy, setCancelPolicy] = useState(null);
  const [rating, setRating] = useState(0);
  const [ratingComment, setRatingComment] = useState("");
  const [ratingOutside, setRatingOutside] = useState(false);
  const [submittingRating, setSubmittingRating] = useState(false);
  const [unread, setUnread] = useState(0);
  useEffect(() => { setAppBadge(unread); }, [unread]); // pastille sur l'icône = messages non lus
  const [lastMsg, setLastMsg] = useState(null);
  const [searchFocused, setSearchFocused] = useState(false);
  const blurTimerRef = useRef(null);
  const onSearchFocus = useCallback((focused) => {
    clearTimeout(blurTimerRef.current);
    if (focused) setSearchFocused(true);
    else blurTimerRef.current = setTimeout(() => setSearchFocused(false), 150);
  }, []);
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 900px)");
    const update = () => setIsPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  const vv = useVisualViewport(isPhone);
  useEffect(
    () => () => {
      locationRequestRef.current += 1;
      clearTimeout(blurTimerRef.current);
    },
    [],
  );
  const keyboardOpen = Boolean(vv && window.innerHeight - vv.height > 150);
  const chatOpenRef = useRef(false);
  useEffect(() => {
    chatOpenRef.current = chatOpen;
  }, [chatOpen]);

  const onRideEvent = useCallback(
    (type, data) => {
      const sound = {
        accepted: "driver-found",
        arrived: "arrived",
        started: "started",
        "driver-cancelled": "cancelled",
        "no-drivers": "cancelled",
        completed: "completed",
      }[type];
      if (sound) playSound(sound);
      if (type === "accepted") toast("Chauffeur trouvé — il est en route !", "success");
      if (type === "arrived") toast("Votre chauffeur est arrivé", "success", 5000);
      if (type === "started") toast("Course démarrée — bon trajet", "info");
      if (type === "no-drivers")
        toast("Aucun chauffeur disponible pour le moment. Veuillez réessayer dans quelques instants.", "error", 5000);
      if (type === "driver-cancelled") toast("Le chauffeur a annulé — nous vous en cherchons un autre…", "info", 5000);
      if (type === "message" && data?.from === "driver") {
        whenChatMessageReady(data.rideId, data).then(() => {
          playSound("message");
          if (chatOpenRef.current) return;
          setUnread((u) => u + 1);
          setLastMsg(data);
          vibrate([120, 60, 120]);
        });
      }
    },
    [toast],
  );

  const {
    phase,
    ride,
    driverPosition,
    etaMinutes,
    completedRide,
    clearCompleted,
    loadingActive,
    book,
    adoptRide,
    cancel,
    rate,
  } = useRiderRide({ onEvent: onRideEvent });

  const draftRestored = useRef(false);
  useEffect(() => {
    if (loadingActive || draftRestored.current) return;
    draftRestored.current = true;
    if (phase !== "idle") return;
    const draft = readRideDraft();
    if (!draft) return;
    setPickup(draft.pickup);
    setDropoff(draft.dropoff);
    setPickupText(draft.pickupText);
    setDropoffText(draft.dropoffText);
    clearRideDraft();
  }, [loadingActive, phase]);

  // Pickup location is requested only by the explicit location button.
  const [locating, setLocating] = useState(false);
  // Le départ est la position du client ; il peut toujours la changer.
  const hereRef = useRef(null); // départ rempli tout seul : { lat, lng, at }
  const followsMe = () => Boolean(pickup && hereRef.current && pickup.lat === hereRef.current.lat && pickup.lng === hereRef.current.lng);
  function startFromHere() {
    if (pickup && !(followsMe() && Date.now() - hereRef.current.at > 60000)) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    const requestId = ++locationRequestRef.current;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        if (requestId !== locationRequestRef.current) return;
        const lat = coords.latitude;
        const lng = coords.longitude;
        let address = "Position actuelle";
        try {
          const res = await fetch(`/api/geo/search?reverse=1&lat=${lat}&lng=${lng}`);
          address = (await res.json()).results?.[0]?.address || address;
        } catch {
          /* adresse générique */
        }
        if (requestId !== locationRequestRef.current) return;
        setGeo({ lat, lng });
        hereRef.current = { lat, lng, at: Date.now() };
        setPickup({ address, lat, lng });
        setPickupText(address);
        setLocating(false);
      },
      () => {
        if (requestId !== locationRequestRef.current) return;
        setLocating(false);
        // Sans position, le client écrit son départ.
        setPlanning(true);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 },
    );
  }
  function goTo(place) {
    setDropoff({ address: place.address, lat: place.lat, lng: place.lng });
    setDropoffText(place.address);
    startFromHere();
  }
  function openTrip() {
    setPlanning(true);
    startFromHere();
  }
  function bookLater() {
    saveRideDraft({ pickup, dropoff, pickupText, dropoffText });
    router.push("/transport");
  }

  // ── Un chauffeur peut-il venir ? (au repos, toutes les 10 s) ──
  useEffect(() => {
    const around = pickup || geo;
    if (phase !== "idle" || !around) {
      setAvailability(null);
      return undefined;
    }
    let timer;
    let stopped = false;
    async function load() {
      try {
        const res = await fetch(`/api/drivers/nearby?lat=${around.lat}&lng=${around.lng}`);
        if (res.ok) {
          const data = await res.json();
          if (!stopped) {
            setAvailability(data.availability || null);
          }
        }
      } catch {
        /* ignore */
      }
      timer = setTimeout(load, 10000);
    }
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [phase, pickup?.lat, pickup?.lng, geo?.lat, geo?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Fare estimate when both points set ──
  useEffect(() => {
    if (!pickup || !dropoff) {
      setEstimate(null);
      return undefined;
    }
    let ignore = false;
    setEstimating(true);
    (async () => {
      try {
        const res = await fetch("/api/rides/estimate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            pickup: { lat: pickup.lat, lng: pickup.lng },
            dropoff: { lat: dropoff.lat, lng: dropoff.lng },
          }),
        });
        const data = await res.json();
        if (ignore) return;
        if (res.ok && data?.estimates) {
          setEstimate(data);
          setPlanning(false);
          const free = data.favorite?.status === "available" && Boolean(data.favorite?.fare);
          if (!free) setFavoriteSelected(false);
          else if (wantsFavorite) setFavoriteSelected(true);
        } else {
          setEstimate(null);
          toast(data?.error || "Impossible d’estimer le tarif — réessayez dans un instant", "error");
        }
      } catch {
        if (!ignore) toast("Impossible d’estimer le tarif — vérifiez votre connexion", "error");
      } finally {
        if (!ignore) setEstimating(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [pickup?.lat, pickup?.lng, dropoff?.lat, dropoff?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // Page rouverte ailleurs : le départ suit le client au lieu de rester à l’ancien endroit.
  const followRef = useRef(() => {});
  followRef.current = () => { if (phase === "idle" && followsMe() && Date.now() - hereRef.current.at > 60000) startFromHere(); };
  useEffect(() => {
    const back = () => { if (!document.hidden) followRef.current(); };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);
  /** Vrai si le client n’a pas bougé depuis que le départ a été rempli tout seul. */
  const stillHere = () => new Promise((resolve) => navigator.geolocation.getCurrentPosition(
    ({ coords }) => resolve(haversineDistance(coords.latitude, coords.longitude, pickup.lat, pickup.lng) * 1000 <= Math.max(150, (coords.accuracy || 0) * 2)),
    () => resolve(true), { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }));

  // ── Book ──
  async function handleBook() {
    if (!pickup || !dropoff || booking) return;
    if (followsMe() && Date.now() - hereRef.current.at > 60000) {
      setBooking(true);
      const same = await stillHere();
      setBooking(false);
      if (!same) { startFromHere(); toast("Votre position a changé : le départ est corrigé. Vérifiez le prix, puis commandez.", "info", 6000); return; }
    }
    const bookedType = favoriteChosen ? estimate.favorite.vehicleType : vehicleType;
    setBooking(true);
    try {
      await book({ pickup, dropoff, vehicleType: bookedType, paymentMethod, favorite: Boolean(favoriteChosen) });
      setUnread(0);
      setLastMsg(null);
      toast("Recherche d’un chauffeur en cours…", "success");
    } catch (err) {
      toast(err.message, "error", 5000);
    } finally {
      setBooking(false);
    }
  }

  async function handleCancel(reason) {
    setCancelling(true);
    try {
      if (cancelPolicy?.enabled) await cancel(reason, Math.round(cancelPolicy.fee * 100));
      else await cancel(reason);
      setCancelOpen(false);
      toast("Course annulée", "info");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setCancelling(false);
    }
  }

  const saveFavorite = useCallback(async (driverId, { confirmReplacement, expectedDriverId }) => {
    const res = await fetch("/api/riders/me/favorite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ driverId, confirmReplacement, expectedDriverId }),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || "Impossible de modifier votre chauffeur favori.");
    return data;
  }, []);

  async function handleRate() {
    if (!completedRide || !rating || submittingRating) return;
    setSubmittingRating(true);
    try {
      await rate(completedRide.id, rating, ratingComment, ratingOutside);
      toast("Merci pour votre avis !", "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      setSubmittingRating(false);
      clearCompleted();
      setRating(0);
      setRatingComment("");
    }
  }

  // Live distance + ETA: traffic-aware route from the server (Google Routes, shared with the driver),
  // with a rough estimate from the driver's GPS until the first answer arrives.
  const liveRoute = useLiveRoute(phase === "active" ? ride?.id : null, ride?.status);
  useEffect(() => {
    if (loadingActive) return;
    const activity = riderTripActivity(ride, liveRoute);
    if (activity) void syncLiveActivity(activity);
    else void stopLiveActivity("rider_trip");
  }, [loadingActive, ride?.id, ride?.status, liveRoute?.status, liveRoute?.durationSeconds]);
  const liveTrip = useMemo(() => {
    if (phase !== "active" || !ride || (ride.status !== "accepted" && ride.status !== "in_progress")) return null;
    const toDestination = ride.status === "in_progress";
    if (liveRoute) {
      return {
        meters: liveRoute.distanceMeters,
        minutes: Math.max(1, Math.round(liveRoute.durationSeconds / 60)),
        seconds: liveRoute.durationSeconds,
        toDestination,
        quality: routeQualityLabel(liveRoute),
        approximate: liveRoute.approximate,
      };
    }
    if (!driverPosition) return null;
    const target = toDestination ? ride.dropoff : ride.pickup;
    const meters = roadDistanceMeters(driverPosition, { lat: target.lat, lng: target.lng });
    return {
      meters,
      minutes: etaFor(meters),
      seconds: etaFor(meters) * 60,
      toDestination,
      quality: "Calcul de l’itinéraire…",
      approximate: true,
    };
  }, [phase, ride, driverPosition, liveRoute]);

  const favoriteChosen = favoriteSelected && estimate?.favorite?.status === "available" && estimate.favorite.fare;
  const selectedFare = favoriteChosen ? estimate.favorite.fare : estimate?.estimates?.[vehicleType];
  const [callRequest, setCallRequest] = useState(0);
  const [payOpen, setPayOpen] = useState(false);
  // L'état du favori change pendant que le client choisit : libre, en course ou hors ligne, et ses minutes.
  const favoriteId = estimate?.favorite?.id;
  useEffect(() => {
    if (!favoriteId || phase !== "idle" || !pickup) return undefined;
    let stopped = false;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/riders/me/favorite/location?lat=${pickup.lat}&lng=${pickup.lng}`);
        const live = await res.json();
        if (stopped || !res.ok || live.driverId !== favoriteId) return;
        setEstimate((current) => current?.favorite?.id === favoriteId
          ? { ...current, favorite: { ...current.favorite, status: live.availability || "offline", etaMinutes: live.etaMinutes ?? (live.availability === "available" ? current.favorite.etaMinutes : null) } } : current);
        if (live.availability !== "available") setFavoriteSelected(false);
      } catch {
        /* réseau coupé : dernier état gardé */
      }
    }, 8000);
    return () => { stopped = true; clearInterval(timer); };
  }, [favoriteId, phase, pickup?.lat, pickup?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  const choosing = phase === "idle" && Boolean(estimate) && !estimating && !searchFocused;
  const surge = selectedFare?.surgeMultiplier > 1;
  const selectedAvailability = availability?.[vehicleType];
  const noDriverForSelected = !favoriteChosen && selectedAvailability != null && selectedAvailability.count === 0;

  const mapProps = useMemo(() => {
    if (phase === "active" && ride) {
      const beforePickup = ride.status !== "in_progress";
      const p = { lat: ride.pickup.lat, lng: ride.pickup.lng };
      return {
        pickup: p,
        dropoff: { lat: ride.dropoff.lat, lng: ride.dropoff.lng },
        routeGeometry:
          drawableRoute(liveRoute?.geometry) ||
          (ride.status === "in_progress" ? drawableRoute(ride.route?.geometry) : undefined),
        driverPosition,
        // Une fois à bord, le client est dans la voiture : son bonhomme disparaît.
        userPosition: beforePickup ? geo || undefined : undefined,
        fit: true,
        // Before pickup, zoom on the driver coming to the rider
        fitTo: beforePickup && driverPosition ? [p, driverPosition] : undefined,
        fitKey: `${ride.status}|${driverPosition ? "d" : "-"}`,
      };
    }
    if (phase === "searching" && ride) {
      return {
        pickup: { lat: ride.pickup.lat, lng: ride.pickup.lng },
        dropoff: { lat: ride.dropoff.lat, lng: ride.dropoff.lng },
        routeGeometry: drawableRoute(ride.route?.geometry),
        userPosition: geo || undefined,
        fit: true,
        fitKey: `searching|${ride.id}`,
      };
    }
    return {
      pickup: pickup ? { lat: pickup.lat, lng: pickup.lng } : undefined,
      dropoff: dropoff ? { lat: dropoff.lat, lng: dropoff.lng } : undefined,
      routeGeometry: drawableRoute(estimate?.route?.geometry),
      // Choix du véhicule : seulement le départ et l’arrivée sur la carte.
      userPosition: choosing ? undefined : geo || undefined,
      followPosition: !pickup && geo ? geo : undefined,
      fit: Boolean(pickup),
      fitTo: pickup
        ? [
            pickup,
            dropoff,
            ...(dropoff && drawableRoute(estimate?.route?.geometry)
              ? estimate.route.geometry.map(([lng, lat]) => ({ lat, lng }))
              : []),
          ].filter(Boolean)
        : undefined,
      fitKey: `${pickup?.lat},${pickup?.lng}|${dropoff?.lat},${dropoff?.lng}|${estimate ? "r" : "-"}`,
    };
  }, [phase, ride, driverPosition, pickup, dropoff, estimate, geo, liveRoute, choosing]);

  const closeEstimate = () => {
    clearTimeout(blurTimerRef.current);
    document.activeElement?.blur?.();
    setSearchFocused(false);
    setDropoff(null);
    setDropoffText("");
    setEstimate(null);
    setEstimating(false);
  };
  const editTrip = () => {
    setEstimate(null);
    setEstimating(false);
    setFavoriteSelected(false);
    setPlanning(true);
  };

  const center = geo || { lat: 48.5734, lng: 7.7521 };

  return (
    <div className={`ride-page rider-workspace ${phase === "active" ? "rider-active-trip" : ""}`}>
      <div className="map-fill">
        <MapView center={center} zoom={13} {...mapProps} />
      </div>
      {phase === "idle" && !choosing && !loadingActive && <NoDriverBadge availability={availability} />}
      {phase === "idle" && planning && !loadingActive && (
        <TripPage
          from={{ text: pickupText, point: pickup }}
          to={{ text: dropoffText, point: dropoff }}
          onFrom={({ text, point }) => { locationRequestRef.current += 1; setLocating(false); setPickupText(text); setPickup(point); }}
          onTo={({ text, point }) => { setDropoffText(text); setDropoff(point); }}
          onClose={() => { setPlanning(false); setDropoff(null); setDropoffText(""); }}
          onLater={bookLater}
          places={places}
          onSavePlace={savePlace}
          setting={settingPlace}
          onSetting={setSettingPlace}
          geo={geo}
          estimating={estimating || (locating && Boolean(dropoff))}
          notify={(message) => toast(message, "error", 5000)}
        />
      )}
      {choosing && <TripCard pickup={pickupText} dropoff={dropoffText} onEdit={editTrip} onClose={closeEstimate} disabled={booking} />}
      {(phase === "searching" || phase === "active") && ride && <TripCard pickup={ride.pickup?.address} dropoff={ride.dropoff?.address} />}

      <div
        className={`ride-panel rider-trip-panel ${searchFocused ? "is-editing" : ""} ${choosing ? "is-choosing" : ""}`}
        ref={bookingPanelRef}
        style={
          phase === "active" && vv
            ? {
                "--rider-visible-height": `${vv.height}px`,
                "--rider-visible-top": `${vv.top}px`,
              }
            : vv
              ? {
                  position: "fixed",
                  top: "auto",
                  bottom: keyboardOpen
                    ? Math.max(0, window.innerHeight - vv.top - vv.height) + 12
                    : "calc(86px + env(safe-area-inset-bottom))",
                  maxHeight: Math.max(120, vv.height - (keyboardOpen ? 24 : 106)),
                  zIndex: 45,
                }
              : undefined
        }
      >
        {phase === "idle" && <UnpaidBalanceCard />}
        {/* ── IDLE: booking form ── */}
        {phase === "idle" && !loadingActive && !choosing && (
          <VoyagerPanel
            places={places}
            busy={Boolean(dropoff) && (locating || estimating)}
            onSearch={openTrip}
            onGo={goTo}
            onSetPlace={(key) => { setSettingPlace(key); openTrip(); }}
          />
        )}
        {phase === "idle" && !loadingActive && (choosing || pendingClaim) && (
          <div className="card card-pad animate-in rider-booking-card">
            {pendingClaim && (
              <Link href="/join" className="booking-notice tiny mb-3" style={{ display: "block", fontWeight: 600 }}>
                Invitation de {pendingClaim.driver?.name || "votre chauffeur"} en attente — touchez pour l’ajouter en
                favori
              </Link>
            )}
            {choosing && (
              <>
                <div className="rider-choice-scroll">
                  <FavoriteQuoteRow
                    favorite={estimate.favorite}
                    selected={Boolean(favoriteChosen)}
                    onSelect={() => setFavoriteSelected((selected) => !selected)}
                  />
                  <div className="rider-vehicle-list" role="radiogroup" aria-label="Choisir un véhicule">
                    {["economy", "comfort", "pet", "xl"].filter((type) => estimate.estimates[type]).map((type) => {
                      const fare = estimate.estimates[type];
                      const Meta = VEHICLE_META[type];
                      const avail = availability?.[type];
                      const free = !avail || avail.count > 0;
                      return (
                        <button
                          key={type}
                          type="button"
                          role="radio"
                          aria-checked={!favoriteChosen && vehicleType === type}
                          className={`rider-vehicle-line${free ? "" : " is-empty"}`}
                          onClick={() => {
                            setFavoriteSelected(false);
                            setVehicleType(type);
                          }}
                        >
                          <Meta.icon size={24} aria-hidden="true" />
                          <span>
                            <strong>{Meta.name}</strong>
                            <small>
                              {!avail ? Meta.blurb : !free ? "Aucun chauffeur disponible" : avail.etaMinutes ? `${avail.etaMinutes} min` : "Disponible"}
                            </small>
                          </span>
                          <span className="rider-vehicle-price mono-nums">
                            <strong>{money(fare.total)}</strong>
                            {fare.discount > 0 && !fare.priceEndingDiscount && <s>{money(fare.originalTotal)}</s>}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Trajet, attente et remise : tout ce qu'il faut savoir avant de payer, en petit. */}
                  <div className="rider-choice-details">
                    <p>
                      {formatDistance(estimate.route.distanceMeters)} · {estimate.route.approximate ? "~" : ""}
                      {formatDuration(estimate.route.durationSeconds)} de trajet · arrivée vers{" "}
                      {arrivalClock(estimate.route.durationSeconds)}
                      {estimate.route.approximate ? ` (${routeQualityLabel(estimate.route)})` : ""}
                    </p>
                    {surge && <p>Forte demande : tarif × {selectedFare.surgeMultiplier}</p>}
                    {selectedFare?.discount > 0 && (
                      <p className="is-strong">
                        {selectedFare.priceEndingDiscount > 0
                          ? "Ajustement du prix"
                          : `Remise de ${Math.round(selectedFare.discountRate * 100)} %`}{" "}
                        : −{money(selectedFare.discount)}
                      </p>
                    )}
                    {selectedFare?.driverFloorSupplement > 0 && (
                      <p>Inclut le complément de rémunération minimale du chauffeur : +{money(selectedFare.driverFloorSupplement)}</p>
                    )}
                  </div>
                </div>

                {/* Paiement sur une ligne ; un appui montre carte et espèces. */}
                <button type="button" className="rider-pay-line" aria-expanded={payOpen} onClick={() => setPayOpen((open) => !open)}>
                  {paymentMethod === "cash" ? <Banknote size={20} color="#3fbf87" /> : paymentMethod === "wallet" ? <Wallet size={20} /> : <CreditCard size={20} color="#20c6ff" />}
                  <span>{paymentMethod === "cash" ? "Espèces, au chauffeur" : paymentMethod === "wallet" ? "Solde" : "Carte bancaire"}</span>
                  <ChevronRight size={18} className={payOpen ? "is-open" : ""} aria-hidden="true" />
                </button>
                {payOpen && (
                  <div className="rider-payment-options" role="radiogroup" aria-label="Mode de paiement">
                    {[
                      { id: "card", icon: CreditCard, label: "Carte bancaire", detail: "Apple Pay · Google Pay" },
                      { id: "cash", icon: Banknote, label: "Espèces", detail: "Règlement au chauffeur" },
                      // Reste d'une ancienne recharge, proposé seulement s'il couvre la course.
                      ...(estimate.remaining >= (selectedFare?.total || Infinity) ? [{ id: "wallet", icon: Wallet, label: "Solde", detail: `Il vous reste ${money(estimate.remaining)}` }] : []),
                    ].map(({ id, icon: Icon, label, detail }) => (
                      <button
                        key={id}
                        type="button"
                        role="radio"
                        aria-checked={paymentMethod === id}
                        onClick={() => {
                          setPaymentMethod(id);
                          setPayOpen(false);
                        }}
                        className={`rider-payment-option rider-payment-option--${id}`}
                      >
                        <span className="rider-payment-option-title">
                          <Icon size={18} /> {label}
                        </span>
                        <span className="rider-payment-detail">{detail}</span>
                      </button>
                    ))}
                  </div>
                )}

                <button
                  className="btn btn-primary btn-lg btn-full rider-book-button"
                  onClick={handleBook}
                  disabled={booking || noDriverForSelected}
                >
                  {booking ? (
                    <span className="spinner" />
                  ) : noDriverForSelected ? (
                    <>Aucun chauffeur disponible</>
                  ) : paymentMethod === "card" ? (
                    <>
                      <CreditCard size={18} />
                      <span>Payer et réserver</span>
                      <span className="booking-button-amount">{money(selectedFare?.total || 0)}</span>
                    </>
                  ) : (
                    <>
                      <span>Commander et payer</span>
                      <span className="booking-button-amount">{money(selectedFare?.total || 0)}</span>
                    </>
                  )}
                </button>
                <p className="tiny muted text-center rider-legal-line">
                  Prix TTC garanti avant commande ·{" "}
                  <Link href="/terms" style={{ textDecoration: "underline" }}>
                    Conditions d’annulation applicables
                  </Link>
                </p>
              </>
            )}
          </div>
        )}

        {/* ── SEARCHING ── */}
        {phase === "searching" && (
          <div className="card animate-in rider-search-card">
            {/* Place du chauffeur : sa photo, son nom et sa voiture arrivent ici dès qu'il accepte. */}
            <div className="rider-driver-slot" aria-hidden="true">
              <i className="is-round" />
              <span><i style={{ width: 120 }} /><i style={{ width: 76 }} /></span>
              <i className="is-plate" />
            </div>
            <h3 role="status">Recherche en cours</h3>
            <button type="button" className="rider-search-cancel" onClick={() => setCancelOpen(true)}>Annuler</button>
          </div>
        )}

        {/* ── ACTIVE ── */}
        {phase === "active" && ride && (
          <ActiveRidePanel
            ride={ride}
            liveTrip={liveTrip}
            etaMinutes={etaMinutes}
            unread={unread}
            cancelling={cancelling}
            onChat={() => {
              setChatOpen(true);
              setUnread(0);
              setLastMsg(null);
            }}
            onCall={() => setCallRequest((count) => count + 1)}
            onCancel={() => setCancelOpen(true)}
          />
        )}

        {loadingActive && (
          <div className="card card-pad">
            <div className="skeleton" style={{ height: 22, width: "55%", marginBottom: 12 }} />
            <div className="skeleton" style={{ height: 46, marginBottom: 10 }} />
            <div className="skeleton" style={{ height: 46 }} />
          </div>
        )}
      </div>

      {phase === "active" && ride && !chatOpen && (
        <MessageAlert
          message={lastMsg}
          count={unread}
          fromLabel={ride.driver?.name || "Votre chauffeur"}
          onOpen={() => {
            setChatOpen(true);
            setUnread(0);
            setLastMsg(null);
          }}
          onDismiss={() => setLastMsg(null)}
        />
      )}

      {/* Chat */}
      {phase === "active" && ride && (
        <ChatSheet
          callRequest={callRequest}
          rideId={ride.id}
          role="rider"
          messages={ride.messages || []}
          open={chatOpen}
          onClose={() => setChatOpen(false)}
          counterpartName={ride.driver?.name}
        />
      )}

      {phase === "active" && <StopCheck ride={ride} role="rider" />}
      {/* Cancel confirm */}
      <Modal open={cancelOpen} onClose={() => setCancelOpen(false)} title="Annuler cette course ?">
        <CancellationPolicyNotice rideId={ride?.id} open={cancelOpen} onPolicy={setCancelPolicy} />
        {!cancelPolicy?.enabled && ride?.status === "arrived" && (
          <p className="small mb-3">
            Des frais d’annulation tardive peuvent s’appliquer : 3,00 € selon les conditions de la course.
          </p>
        )}
        <div className="flex-col gap-2">
          {CANCEL_REASONS.map((r) => (
            <button
              key={r}
              className="vehicle-row"
              onClick={() => handleCancel(r)}
              disabled={cancelling || !cancelPolicy}
            >
              <span className="small">{r}</span>
            </button>
          ))}
          <button
            className="btn btn-danger btn-full mt-2"
            onClick={() => handleCancel("")}
            disabled={cancelling || !cancelPolicy}
          >
            {cancelling ? <span className="spinner" /> : "Annuler sans motif"}
          </button>
          <button className="btn btn-ghost btn-full" onClick={() => setCancelOpen(false)}>
            {" "}
            Conserver ma course{" "}
          </button>
        </div>
      </Modal>

      {/* Receipt + rating */}
      <Modal
        open={Boolean(completedRide)}
        onClose={() => {
          clearCompleted();
        }}
        title="Course terminée"
      >
        {completedRide && (
          <div className="flex-col gap-4">
            <RideDispute key={completedRide.id} ride={completedRide} ask />
            <div className="card card-pad" style={{ background: "var(--ink-50)", border: "none" }}>
              <div className="flex items-center justify-between small">
                <span className="muted">Prise en charge + distance + durée</span>
                <span className="mono-nums">
                  {money(
                    (completedRide.fare?.baseFare || 0) +
                      (completedRide.fare?.distanceFare || 0) +
                      (completedRide.fare?.timeFare || 0),
                  )}
                </span>
              </div>
              {completedRide.fare?.minimumFareSupplement > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">Application du prix minimum</span>
                  <span className="mono-nums">{money(completedRide.fare.minimumFareSupplement)}</span>
                </div>
              )}
              {completedRide.fare?.supplement > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">Supplément</span>
                  <span className="mono-nums">{money(completedRide.fare.supplement)}</span>
                </div>
              )}
              {completedRide.fare?.surgeFare > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">Majoration ({completedRide.fare.surgeMultiplier}×)</span>
                  <span className="mono-nums">{money(completedRide.fare.surgeFare)}</span>
                </div>
              )}
              <div className="flex items-center justify-between small mt-1">
                <span className="muted">Frais de réservation</span>
                <span className="mono-nums">{money(completedRide.fare?.bookingFee)}</span>
              </div>
              {completedRide.fare?.driverFloorSupplement > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">Complément rémunération minimale chauffeur</span>
                  <span className="mono-nums">{money(completedRide.fare.driverFloorSupplement)}</span>
                </div>
              )}
              {completedRide.fare?.pickupWaiting?.amount > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">Attente à la prise en charge</span>
                  <span className="mono-nums">{money(completedRide.fare.pickupWaiting.amount)}</span>
                </div>
              )}
              {completedRide.fare?.discount > 0 && (
                <div className="flex items-center justify-between small mt-1">
                  <span className="muted">
                    {completedRide.fare.priceEndingDiscount > 0
                      ? "Ajustement du prix"
                      : `Remise (${Math.round((completedRide.fare.discountRate || 0) * 100)} %)`}
                  </span>
                  <span className="mono-nums">−{money(completedRide.fare.discount)}</span>
                </div>
              )}
              <div
                className="flex items-center justify-between mt-2"
                style={{ borderTop: "1px solid var(--border)", paddingTop: 10, fontWeight: 700 }}
              >
                <span>{`Total (${paymentMethodLabel(completedRide.payment?.method)})`}</span>
                <span className="mono-nums">{money(completedRide.fare?.total)}</span>
              </div>
            </div>

            <div className="text-center">
              <p className="small muted mb-2">
                Comment s’est passée votre course{completedRide.driver ? ` avec ${completedRide.driver.name}` : ""} ?
              </p>
              <StarPicker value={rating} onChange={setRating} />
              {completedRide.driver?.id && (
                <div className="mt-3 flex justify-center">
                  <FavoriteRideChoice driver={completedRide.driver} onSave={saveFavorite} />
                </div>
              )}
              {rating > 0 && rating < 5 && (
                <label className="flex items-center gap-3 mt-3 text-left">
                  <input type="checkbox" checked={ratingOutside} onChange={(e) => setRatingOutside(e.target.checked)} style={{ width: 20, height: 20, accentColor: "#3fbf87" }} />
                  <span><strong className="small">Pas la faute du chauffeur</strong><br /><span className="tiny muted">Bouchons, météo, prix… : sa note ne baissera pas.</span></span>
                </label>
              )}
              {rating > 0 && (
                <textarea
                  className="input mt-3"
                  placeholder="Laisser un commentaire (facultatif)"
                  value={ratingComment}
                  onChange={(e) => setRatingComment(e.target.value)}
                  maxLength={500}
                  rows={2}
                />
              )}
            </div>

            <button
              className="btn btn-primary btn-full"
              onClick={
                rating > 0
                  ? handleRate
                  : () => {
                      clearCompleted();
                    }
              }
              disabled={submittingRating}
            >
              {submittingRating ? <span className="spinner" /> : rating > 0 ? "Envoyer la note" : "Terminé"}
            </button>
          </div>
        )}
      </Modal>
    </div>
  );
}

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Réserver une course · StrasDrive" },
      {
        name: "description",
        content: "StrasDrive — réserver une course, service de mise en relation VTC et tarifs en euros.",
      },
      { property: "og:title", content: "Réserver une course · StrasDrive" },
      {
        property: "og:description",
        content: "StrasDrive — réserver une course, service de mise en relation VTC et tarifs en euros.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => (
    <RiderLayout>
      <RiderDashboard />
    </RiderLayout>
  ),
});

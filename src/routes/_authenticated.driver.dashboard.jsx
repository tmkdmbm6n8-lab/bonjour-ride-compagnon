import StopCheck from "@/components/ride/StopCheck";
import { Capacitor, registerPlugin } from "@capacitor/core";
import PickupWaitingTimer from "@/components/ride/PickupWaitingTimer";
import { ADVANCE_REFUSAL, advanceCashAllowed } from "@/lib/cancellation-rules";
import StopRequest from "@/components/driver/StopRequest";
import RidePauseButton from "@/components/driver/RidePauseButton";
import FinishRideButton from "@/components/driver/FinishRideButton";
import DriverNextRideCard from "@/components/driver/DriverNextRideCard";
import RideSafety from "@/components/ride/RideSafety";
import { createFileRoute } from "@tanstack/react-router";
import DriverLayout from "@/components/DriverLayout";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/lib/archive-navigation";
import { vibrate, keepScreenAwake, setAppBadge, noteCompletedRide } from "@/lib/native-device";
import {
  MessageCircle,
  KeyRound,
  Flag,
  FileText,
  ChevronUp,
  ChevronDown,
  CreditCard,
  Banknote,
  X,
  LocateFixed,
  Navigation,
} from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import useGeolocation from "@/hooks/useGeolocation";

import ChatSheet from "@/components/ride/ChatSheet";
import MessageAlert from "@/components/ride/MessageAlert";
import { whenChatMessageReady } from "@/lib/chat-media-cache";
import Waybill from "@/components/driver/Waybill";
import DriverHome from "@/components/driver/DriverHome";
import PassengerInfo from "@/components/driver/PassengerInfo";
import { pickupZoneProblem, ARRIVAL_ZONE_METERS } from "@/lib/vtc-dispatch";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { money, Avatar } from "@/components/ui/bits";
import { passengerDisplayName } from "@/lib/passenger-name";
import { useDriverActivity } from "@/context/DriverActivityProvider";
import { formatDistance, formatDuration } from "@/lib/utils/geo";
import { playSound } from "@/lib/sounds";
import MapView from "@/components/maps/MapView";
import WebRideBanner, { WebSpeedLimit } from "@/components/driver/WebRideBanner";
import { guidanceAt, locate, prepareRoute } from "@/lib/web-guidance";
import NavAppIcon from "@/components/driver/NavAppIcon";
import { NAV_APPS, getNavApp, openNavigation } from "@/lib/navigation";
import ExternalNavigationButton from "@/components/driver/ExternalNavigationButton";
import { useLiveRoute } from "@/hooks/useLiveRoute";
import { arrivalClock, remainingRoute } from "@/lib/utils/route-display";
import { radarsOnRoute } from "@/lib/route-radars";

// Navigation : uniquement le SDK Mapbox natif (iOS), affiché derrière la page web qui reste par-dessus.
const StrasDriveNavigation = registerPlugin("StrasDriveNavigation");
const NATIVE_NAV = Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";

// Hauteur (px) sous laquelle la fiche passager se place, pour ne pas cacher la consigne du GPS natif.
// Ajuste cette valeur si la fiche chevauche la consigne ou laisse un trou.
const NAV_BAR_OFFSET = 150;

function DriverDashboard() {
  const toast = useToast();
  const [waybillOpen, setWaybillOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [pinValue, setPinValue] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [unread, setUnread] = useState(0);
  useEffect(() => { setAppBadge(unread); }, [unread]); // pastille sur l'icône = messages non lus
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
            vibrate([120, 60, 120]);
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
    stopAction,
    start,
    complete,
    cancelTrip,
    setProfile,
  } = useDriverActivity({ onEvent });

  // Availability and incoming offers are owned by the persistent app provider.
  const { position: idlePosition } = useGeolocation({ watch: false });

  const [detailsOpen, setDetailsOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [banner, setBanner] = useState(null);
  const topRef = useRef(null);
  const [toggling, setToggling] = useState(null); // "pet" | "cash"

  const status = ride?.status;
  const moving = status === "accepted" || status === "arrived" || status === "in_progress"; // le guidage reste affiché une fois arrivé
  const currentPosition = position || idlePosition;
  // L'écran reste allumé pendant toute la course.
  useEffect(() => {
    if (!moving) return undefined;
    keepScreenAwake(true);
    return () => keepScreenAwake(false);
  }, [moving]);
  // Arrêts en route : la voiture va au prochain, y attend, puis repart.
  const riding = status === "in_progress";
  const stopHere = riding ? ride.stops?.find((stop) => stop.arrivedAt && !stop.leftAt) : null;
  const stopNext = riding && !stopHere ? ride.stops?.find((stop) => !stop.arrivedAt) : null;
  const liveRoute = useLiveRoute(ride?.id, status, JSON.stringify(ride?.stops || []));
  const askedStop = ride?.stopRequest?.id;
  useEffect(() => { if (askedStop) { playSound("message"); vibrate([120, 60, 120]); } }, [askedStop]);
  const handleStop = (body) => stopAction(body).catch((err) => toast(err.message, "error", 5000));
  const route = liveRoute || (status === "in_progress" ? ride?.route : null);
  const target = riding ? stopHere || stopNext || ride?.dropoff : ride?.pickup;
  // Site seulement : consigne, limitation et reste à faire, calculés ici (l'app a son guidage natif).
  const webRoute = useMemo(() => (NATIVE_NAV ? null : prepareRoute(route)), [route]);
  const webDone = useRef({ route: null, done: 0 });
  const guide = useMemo(() => {
    if (!webRoute) return null;
    if (webDone.current.route !== webRoute) webDone.current = { route: webRoute, done: 0 };
    const place = locate(webRoute, currentPosition, webDone.current.done);
    if (place) webDone.current.done = place.done;
    return guidanceAt(webRoute, place);
  }, [webRoute, currentPosition]);
  const [recenter, setRecenter] = useState(0);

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
      else await goOnline();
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
    if (problem) {
      toast(problem, "info", 4500);
      return;
    }
    run(arrive, "Le passager est prévenu de votre arrivée");
  }

  async function handleStart() {
    const ok = await run(() => start(pinValue), "Course démarrée");
    if (ok) {
      document.activeElement?.blur?.();
      setPinOpen(false);
      setPinValue("");
    }
  }

  async function handleComplete() {
    return run(async () => { setReceipt(await complete()); noteCompletedRide(); });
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
    <Modal
      portal
      sheetOnMobile={false}
      open={Boolean(receipt)}
      onClose={() => setReceipt(null)}
      title="Course terminée"
    >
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
  const [freeCam, setFreeCam] = useState(false); // le chauffeur a touché la carte : caméra libre
  const recenterRef = useRef(null);
  const unmountingRef = useRef(false);
  const [restartTick, setRestartTick] = useState(0);
  // Quitter l'onglet de course ne coupe pas le guidage : on le masque, il se réaffiche au retour.
  useEffect(() => {
    unmountingRef.current = false;
    return () => {
      unmountingRef.current = true;
    };
  }, []);
  // Plus de course : on s'assure qu'aucun guidage ne reste actif.
  useEffect(() => {
    if (!ride) StrasDriveNavigation.stop().catch(() => {});
  }, [ride?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [slot, setSlot] = useState(null); // emplacement libre au-dessus du bouton du son (donné par le guidage natif)
  const barRef = useRef(null);
  const dockRef = useRef(null);
  const tLat = target?.lat;
  const tLng = target?.lng;
  const oLat = currentPosition?.lat;
  const oLng = currentPosition?.lng;
  const haveOrigin = Number.isFinite(oLat) && Number.isFinite(oLng);
  useEffect(() => setNativeFailed(false), [ride?.id]);
  // Déjà sur place (< 50 m) : le SDK afficherait aussitôt « You have arrived » en plein écran.
  const alreadyThere =
    haveOrigin &&
    Number.isFinite(tLat) &&
    Number.isFinite(tLng) &&
    Math.hypot((oLat - tLat) * 111320, (oLng - tLng) * 111320 * Math.cos((tLat * Math.PI) / 180)) < 50;
  const originRef = useRef(null);
  originRef.current = haveOrigin ? { lat: oLat, lng: oLng } : null;

  // Zone laissée au guidage natif : sous la fiche passager, au-dessus du volet du bas.
  // Le guidage natif occupe tout l'écran de la page ; la fiche passager et le volet du bas sont posés par-dessus.
  // focus = haut du volet du bas : la caméra place le curseur dans la zone visible au-dessus.
  const [finishOpen, setFinishOpen] = useState(false);
  const blocked =
    detailsOpen || infoOpen || pinOpen || cancelOpen || waybillOpen || chatOpen || finishOpen || !!receipt;
  const blockedRef = useRef(false);
  blockedRef.current = blocked;
  const measure = () => {
    // Boutons web posés sur la carte (recentrer, chat, pause) : le toucher doit leur rester.
    const holes = Array.from(document.querySelectorAll("[data-hole]")).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        x: Math.round(r.left) - 4,
        y: Math.round(r.top) - 4,
        w: Math.round(r.width) + 8,
        h: Math.round(r.height) + 8,
      };
    });
    return {
      top: 0,
      bottom: 0,
      bannerBottom: topRef.current ? Math.round(topRef.current.getBoundingClientRect().bottom) + 6 : 0,
      focus: dockRef.current ? Math.round(dockRef.current.getBoundingClientRect().top) - 8 : 0,
      interactive: !blockedRef.current,
      holes,
    };
  };
  // Radars : récupérés auprès du serveur, puis gardés seulement s'ils sont sur le chemin restant.
  const [radarCameras, setRadarCameras] = useState([]);
  useEffect(() => {
    if ((NATIVE_NAV && !nativeNav) || !ride?.id || !["accepted", "in_progress"].includes(status)) {
      setRadarCameras([]);
      return undefined;
    }
    let stopped = false;
    let timer;
    const load = async () => {
      let delay = 15000;
      try {
        const response = await apiFetch(`/api/rides/${ride.id}/radars`);
        const result = await response.json();
        if (!stopped && response.ok && result.available) {
          setRadarCameras(
            (result.cameras || []).filter(
              (c) => c.kind === "radar" && Number.isFinite(c.lat) && Number.isFinite(c.lng),
            ),
          );
          delay = 60000;
        }
      } catch {
        /* nouvel essai plus tard */
      }
      if (!stopped) timer = setTimeout(load, delay);
    };
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
      setRadarCameras([]);
    };
  }, [nativeNav, ride?.id, status]);
  const radarLat = currentPosition ? Math.round(currentPosition.lat * 2000) : 0;
  const radarLng = currentPosition ? Math.round(currentPosition.lng * 2000) : 0;
  useEffect(() => {
    if (!nativeNav) return;
    const geometry = route?.geometry;
    let list = radarCameras;
    if (geometry?.length >= 2) {
      const ahead = currentPosition ? remainingRoute(geometry, currentPosition, 0).geometry : geometry;
      list = radarsOnRoute(radarCameras, ahead);
    }
    StrasDriveNavigation.setRadars({ radars: list.map((c) => ({ id: String(c.id), lat: c.lat, lng: c.lng })) }).catch(
      () => {},
    );
    return () => {};
  }, [nativeNav, radarCameras, route?.geometry, radarLat, radarLng]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!nativeNav) return undefined;
    return () => {
      StrasDriveNavigation.setRadars({ radars: [] }).catch(() => {});
    };
  }, [nativeNav]);
  useEffect(() => {
    if (nativeNav) StrasDriveNavigation.layout(measure()).catch(() => {});
  }, [nativeNav, blocked, freeCam, slot, detailsOpen]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const moved = StrasDriveNavigation.addListener("userMoved", (e) => {
      if (cancelled) return;
      if (e && e.w) setSlot(e);
      setFreeCam(true);
    });
    const suspendedListener = StrasDriveNavigation.addListener("suspended", () => {
      if (cancelled) return;
      setNativeNav(false);
      setFreeCam(false);
    });
    const resumeListener = StrasDriveNavigation.addListener("resume", () => {
      if (!cancelled) setRestartTick((t) => t + 1);
    });
    const bannerListener = StrasDriveNavigation.addListener("banner", (e) => {
      if (!cancelled && e) setBanner(e);
    });
    const slotListener = StrasDriveNavigation.addListener("slot", (e) => {
      if (!cancelled && e && e.w) setSlot(e);
    });
    const startTimer = setTimeout(() => {
      if (cancelled) return;
      toast("Le GPS natif ne répond pas (délai dépassé)", "error", 8000);
      setNativeFailed(true);
    }, 15000);
    StrasDriveNavigation.layout(measure())
      .then(() =>
        StrasDriveNavigation.start({
          originLat: origin.lat,
          originLng: origin.lng,
          destinationLat: tLat,
          destinationLng: tLng,
          embedded: true,
          key: `${ride.id}:${tLat},${tLng}`,
          ...measure(),
        }),
      )
      .then(() => {
        clearTimeout(startTimer);
        if (cancelled) StrasDriveNavigation.stop().catch(() => {});
        else setNativeNav(true);
      })
      .catch((err) => {
        clearTimeout(startTimer);
        if (cancelled) return;
        toast(`GPS natif indisponible : ${err?.message || err}`, "error", 8000); // diagnostic
        setNativeFailed(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(startTimer);
      setNativeNav(false);
      setFreeCam(false);
      if (unmountingRef.current) StrasDriveNavigation.hide().catch(() => {});
      else StrasDriveNavigation.stop().catch(() => {});
      closed.then((h) => h.remove()).catch(() => {});
      moved.then((h) => h.remove()).catch(() => {});
      slotListener.then((h) => h.remove()).catch(() => {});
      bannerListener.then((h) => h.remove()).catch(() => {});
      suspendedListener.then((h) => h.remove()).catch(() => {});
      resumeListener.then((h) => h.remove()).catch(() => {});
    };
  }, [ride?.id, tLat, tLng, moving, nativeFailed, haveOrigin, restartTick]); // eslint-disable-line react-hooks/exhaustive-deps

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
          destination={profile?.destination}
          reloadDestination={reloadDestination}
        />
        {receiptModal}
      </>
    );

  const navApp = getNavApp();
  const cash = ride.payment?.method === "cash";
  const PaymentIcon = cash ? Banknote : CreditCard;
  const payColor = cash ? "#3fbf87" : "#20c6ff";
  const stage =
    status === "accepted" ? "Vers la prise en charge" : status === "arrived" ? "Passager prévenu" : stopHere ? "À l’arrêt" : stopNext ? "Vers l’arrêt" : "Course en cours";

  return (
    <div className="drv-active-ride-page">
      <style>{`html.native-nav, html.native-nav body, html.native-nav :has(.drv-active-ride-page), html.native-nav .drv-active-ride-page { background: transparent !important; } html.native-nav .drv-active-ride-page { bottom: 0 !important; } html.native-nav .drv-ride-dock .drv-bottom-sheet { padding-bottom: calc(78px + env(safe-area-inset-bottom, 0px) + 12px) !important; background-color: #000000 !important; } html.native-nav .drv-ride-dock .drv-bottom-sheet.drv-b { padding: 10px 14px calc(78px + env(safe-area-inset-bottom, 0px) + 10px) !important; border-radius: 24px 24px 0 0 !important; } .drv-b-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; } .drv-b-eta { display: flex; flex-direction: column; line-height: 1.15; } .drv-b-eta strong { font-size: 26px; font-weight: 800; color: #fff; } .drv-b-eta span { font-size: 13px; color: #a4a9b4; } .drv-b-price { display: flex; align-items: center; gap: 8px; } .drv-b-price strong { font-size: 20px; font-weight: 800; color: #ffffff; } .drv-b-toggle { width: 30px; height: 30px; border-radius: 50%; background: #1a1a1d; border: 0; color: #a4a9b4; display: grid; place-items: center; padding: 0; } .drv-b .drv-sheet-address { margin: 4px 0 8px; font-size: 13px; color: #a4a9b4; text-align: left; } .drv-b-actions { display: flex; gap: 8px; align-items: center; } .drv-b-actions > :first-child:not(.drv-b-cancel) { flex: 1; } .drv-b-arrive { flex: 1; height: 44px; border-radius: 12px; background: #ffffff; border: 1px solid #ffffff; color: #000000; font-weight: 700; font-size: 15px; display: flex; align-items: center; justify-content: center; gap: 8px; } .drv-b-actions .btn-success { background: #ffffff; border-color: #ffffff; color: #000000; box-shadow: none; } .drv-b-cancel { width: 44px; height: 44px; border-radius: 50%; background: #1a1a1d; border: 1px solid #2f2f33; color: #ff5c5c; display: grid; place-items: center; padding: 0; flex: 0 0 auto; } .drv-b-top { position: absolute; top: 0; left: 0; right: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: calc(env(safe-area-inset-top, 0px) + 12px) 14px 14px; background: #000000; border-radius: 0 0 26px 26px; } .drv-b-top-main { display: flex; align-items: center; gap: 12px; min-width: 0; } .drv-b-arrow { width: 38px; height: 38px; object-fit: contain; flex: 0 0 auto; } .drv-b-turn { display: flex; flex-direction: column; min-width: 0; line-height: 1.2; } .drv-b-turn strong { font-size: 19px; font-weight: 800; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .drv-b-turn span { font-size: 16px; font-weight: 800; color: #ffffff; } .drv-b-top-actions { display: flex; align-items: center; gap: 8px; flex: 0 0 auto; } .drv-b-round, .drv-b-avatar { position: relative; width: 42px; height: 42px; border-radius: 50%; padding: 0; display: grid; place-items: center; color: #fff; } .drv-b-round { background: #1a1a1d; border: 1.5px solid #2f2f33; } .drv-b-avatar { background: #1a1a1d; border: 1.5px solid #2f2f33; overflow: hidden; } .drv-b-badge { position: absolute; top: -3px; right: -3px; min-width: 16px; height: 16px; border-radius: 8px; background: #ff5c5c; color: #fff; font-size: 10px; font-weight: 700; display: grid; place-items: center; } .drv-b-actions .drv-b-pause, .drv-b-actions .drv-b-cancel { width: 44px; height: 44px; flex: 0 0 44px; } .drv-b-pause { border-radius: 50%; background: #1a1a1d; border: 1px solid #2f2f33; color: #ffffff; display: grid; place-items: center; padding: 0; font-size: 11px; font-weight: 700; } .drv-b-arrive { height: 44px !important; }`}</style>
      {/* Site : carte avec le trajet et la position en direct (le guidage avec consignes n'existe que dans l'app). */}
      {!NATIVE_NAV && (
        <div className="drv-ride-map">
          <MapView
            center={currentPosition || target || undefined}
            zoom={15.5}
            pickup={status === "in_progress" ? undefined : ride.pickup}
            stops={riding ? ride.stops?.filter((stop) => !stop.leftAt) : undefined}
            dropoff={status === "in_progress" ? ride.dropoff : undefined}
            routeGeometry={route?.geometry}
            userPosition={currentPosition || undefined}
            followPosition={currentPosition || undefined}
            navigationMode
            hideUser
            radars={radarCameras}
            recenterKey={recenter}
          />
        </div>
      )}
      {!NATIVE_NAV && (
        <WebRideBanner
          next={status === "arrived" || stopHere ? null : guide?.next}
          stage={status === "accepted" ? "En route vers le passager" : status === "arrived" ? "Arrivé chez le passager" : stage}
          target={stopNext ? "Arrivée à l’arrêt" : status === "in_progress" ? "Arrivée à destination" : "Arrivée chez le passager"}
          rider={ride.rider}
          unread={unread}
          onChat={openChat}
          onProfile={() => setInfoOpen(true)}
          onRecenter={() => setRecenter((n) => n + 1)}
        />
      )}
      {NATIVE_NAV && nativeFailed && (
        <div role="alert" style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", padding: 24, textAlign: "center" }}>
          <div>
            <p className="small muted mb-3">La navigation n’est pas disponible pour le moment.</p>
            <button type="button" className="btn btn-secondary" onClick={() => setNativeFailed(false)}>
              Relancer la navigation
            </button>
          </div>
        </div>
      )}

      {nativeNav && (
        <div className="drv-b-top" ref={topRef}>
          <div className="drv-b-top-main">
            {banner?.arrow ? (
              <img className="drv-b-arrow" src={banner.arrow} alt="" />
            ) : (
              <Navigation size={30} color="#fff" />
            )}
            <div className="drv-b-turn">
              <strong>{banner?.street || stage}</strong>
              {banner?.distance && <span>{banner.distance}</span>}
            </div>
          </div>
          <div className="drv-b-top-actions">
            <button
              data-hole
              type="button"
              className="drv-b-round"
              aria-label="Chat avec le passager"
              onClick={openChat}
            >
              <MessageCircle size={20} />
              {unread > 0 && <span className="drv-b-badge">{unread}</span>}
            </button>
            <button
              data-hole
              type="button"
              className="drv-b-avatar"
              aria-label="Informations du passager"
              onClick={() => setInfoOpen(true)}
            >
              <Avatar name={passengerDisplayName(ride.rider?.name)} src={ride.rider?.avatar} />
            </button>
          </div>
        </div>
      )}
      <PassengerInfo ride={ride} hideButton open={infoOpen} onClose={() => setInfoOpen(false)} />

      {nativeNav &&
        !blocked &&
        (() => {
          const w = slot ? slot.w : 49;
          const x = slot ? slot.x : typeof window !== "undefined" ? window.innerWidth - w - 10 : 300;
          const y = slot ? slot.y : 168;
          const base = {
            position: "absolute",
            left: x,
            width: w,
            height: w,
            borderRadius: "50%",
            display: "grid",
            placeItems: "center",
            padding: 0,
            zIndex: 25,
            color: "#fff",
          };
          const navy = { ...base, background: "#141416", border: "1.5px solid #2f2f33" };
          return (
            <>
              <button
                ref={recenterRef}
                data-hole
                type="button"
                aria-label="Recentrer la carte"
                onClick={() => {
                  setFreeCam(false);
                  StrasDriveNavigation.recenter().catch(() => {});
                }}
                style={{ ...navy, top: y }}
              >
                <LocateFixed size={22} />
              </button>
            </>
          );
        })()}

      <div className="drv-ride-dock" ref={dockRef}>
        {!NATIVE_NAV && status !== "arrived" && <WebSpeedLimit limit={guide?.limit} speed={currentPosition?.speed} />}
        {navApp && (
          <button data-hole type="button" className="drv-nav-app" aria-label={`Ouvrir le trajet dans ${NAV_APPS[navApp]}`} onClick={() => openNavigation(navApp, target)}>
            <NavAppIcon app={navApp} />
          </button>
        )}
        <div className="drv-bottom-sheet is-minimal drv-b">
          <div className="drv-b-header">
            <div className="drv-b-eta">
              {(status === "accepted" || (status === "in_progress" && !stopHere)) && route?.durationSeconds > 0 ? (
                <>
                  <strong>{formatDuration(guide ? guide.seconds : route.durationSeconds)}</strong>
                  <span>
                    {formatDistance(guide ? guide.meters : route.distanceMeters || 0)} · {arrivalClock(guide ? guide.seconds : route.durationSeconds)}
                  </span>
                </>
              ) : (
                <strong style={{ fontSize: 16 }}>{stage}</strong>
              )}
            </div>
            <div className="drv-b-price">
              <strong className="mono-nums">{money(ride.fare?.driverEarnings)}</strong>
              <PaymentIcon
                size={22}
                color={payColor}
                role="img"
                aria-label={cash ? "Paiement en espèces" : "Paiement par carte"}
              />
              <button
                type="button"
                className="drv-b-toggle"
                aria-label="Détails"
                aria-expanded={detailsOpen}
                onClick={() => setDetailsOpen((v) => !v)}
              >
                {detailsOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
              </button>
            </div>
          </div>

          <p className="drv-sheet-address">{target?.address}</p>

          {detailsOpen && (
            <div className="drv-sheet-details">
              <div className="drv-detail-row">
                <div className="drv-detail-addresses">
                  <p><small>Prise en charge</small>{ride.pickup?.address}</p>
                  {(ride.stops || []).map((stop) => <p key={stop.index}><small>{stop.leftAt ? "Arrêt fait" : "Arrêt"}</small>{stop.address}</p>)}
                  <p><small>Dépôt</small>{ride.dropoff?.address}</p>
                  {!navApp && !nativeNav && <ExternalNavigationButton destination={target} />}
                </div>
                <div className="drv-detail-tiles">
                  <button type="button" className="drv-detail-tile" onClick={() => setWaybillOpen(true)}><FileText size={21} />Feuille de route</button>
                  <RideSafety ride={ride} label="Sécurité" className="drv-detail-tile" />
                </div>
              </div>
            </div>
          )}

          {status === "arrived" && (
            <PickupWaitingTimer
              arrivedAt={ride.arrived_at}
              rate={ride.fare?.pickupWaitingRate || 0}
              payColor={payColor}
              onNoShow={() => handleCancel("rider_no_show")}
              disabled={actionBusy}
            />
          )}

          {stopHere && <PickupWaitingTimer key={stopHere.index} arrivedAt={stopHere.arrivedAt} rate={ride.fare?.pickupWaitingRate || 0} payColor={payColor} freeSeconds={180} title="Arrêt en cours" />}
          <StopRequest key={ride.stopRequest?.id} request={ride.stopRequest} onAnswer={handleStop} />

          <div className="drv-b-actions">
            {(stopHere || stopNext) && (
              <button type="button" className="drv-b-arrive" onClick={() => handleStop(stopHere ? { action: "leave", index: stopHere.index } : { action: "arrive", index: stopNext.index })} disabled={actionBusy}>
                {stopHere ? <><Navigation size={16} /> Repartir</> : <><Flag size={16} /> Arrivé à l’arrêt</>}
              </button>
            )}
            {status === "accepted" && (
              <button type="button" className="drv-b-arrive" onClick={handleArrive} disabled={actionBusy}>
                <Flag size={16} /> Je suis arrivé
              </button>
            )}
            {status === "arrived" && (
              <button type="button" className="drv-b-arrive" onClick={() => setPinOpen(true)} disabled={actionBusy}>
                <KeyRound size={16} /> Saisir le PIN pour démarrer
              </button>
            )}
            {status === "in_progress" && (
              <FinishRideButton onConfirm={handleComplete} disabled={actionBusy} onOpenChange={setFinishOpen} compact={Boolean(stopHere || stopNext)} />
            )}
            {/* Pause : seulement avant que le client soit à bord. */}
            {status !== "in_progress" && <RidePauseButton key={ride.id} rideId={ride.id} compact className="drv-b-pause" />}
            {status !== "in_progress" && (
              <button
                type="button"
                className="drv-b-cancel"
                aria-label="Annuler la course"
                onClick={() => setCancelOpen(true)}
              >
                <X size={18} />
              </button>
            )}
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

      <Modal
        portal
        keyboardSafe
        sheetOnMobile={false}
        open={pinOpen}
        onClose={() => setPinOpen(false)}
        title="PIN du passager"
      >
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

      <Modal
        portal
        keyboardSafe
        sheetOnMobile={false}
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Annuler cette course ?"
      >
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
      <StopCheck ride={ride} role="driver" />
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

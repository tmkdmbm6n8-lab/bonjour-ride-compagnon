import { useState } from "react";
import { ChevronDown, ChevronUp, Clock, MessageCircle, Phone, Plus, Route as RouteIcon, X } from "lucide-react";
import DriverBadge from "@/components/driver/DriverBadge";
import Modal from "@/components/ui/Modal";
import RideSafety from "@/components/ride/RideSafety";
import ReportDriverButton from "@/components/ride/ReportDriverButton";
import { Avatar, money } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { paymentMethodLabel } from "@/lib/vtc-pricing";
import { formatDistance, formatDuration } from "@/lib/utils/geo";
import { arrivalClock } from "@/lib/utils/route-display";

const TITLES = { queued: "Chauffeur réservé", accepted: "En route", arrived: "Votre chauffeur est là", in_progress: "Vers la destination" };
const STEPS = { queued: 0, accepted: 1, arrived: 2, in_progress: 3 };

/** Course acceptée : étapes, chauffeur, prix et actions ; le reste s'ouvre avec la flèche. */
export default function ActiveRidePanel({ ride, liveTrip, etaMinutes, unread, cancelling, onChat, onCall, onCancel, onAddStop, onCancelStop }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [badge, setBadge] = useState(false);
  const { status, driver, route = {} } = ride;
  const step = STEPS[status] ?? 0;
  const wait = status === "queued" ? ride.chaining?.estimatedPickupWaitSeconds : null;
  const minutes = wait > 0
    ? `${Math.max(1, Math.round(wait / 60))} min`
    : liveTrip ? `${liveTrip.approximate ? "~" : ""}${liveTrip.minutes} min` : status === "accepted" && etaMinutes ? `~${etaMinutes} min` : "";
  const total = step === 3 ? route.distanceMeters || 1 : 3000;
  const part = liveTrip ? Math.min(96, Math.max(8, 100 - (liveTrip.meters / total) * 100)) : 8;
  const hasPin = (status === "accepted" || status === "arrived") && ride.pin;
  const vehicle = driver?.vehicle || {};
  const stops = ride.stops || [], atStop = step === 3 && stops.some((stop) => stop.arrivedAt && !stop.leftAt), toStop = step === 3 && !atStop && stops.some((stop) => !stop.arrivedAt);
  return (
    <div className="card animate-in rider-live-card">
      <div className="rider-live-steps" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <i key={i}><b style={{ width: `${i < step ? 100 : i > step ? 0 : step === 1 || step === 3 ? part : 100}%` }} /></i>
        ))}
      </div>
      <div className="rider-live-title" role="status"><strong>{atStop ? "Arrêt en cours" : toStop ? "Vers l’arrêt" : TITLES[status]}</strong><span>{atStop ? "" : minutes}</span></div>
      {status === "queued" && <p className="rider-live-note">Il termine une course à proximité, puis il vient vers vous.</p>}
      {driver && (
        <div className="rider-live-driver">
          {driver.badge ? <button type="button" className="rider-badge-face" aria-label={`Distinction ${driver.badge.name}`} onClick={() => setBadge(true)}><Avatar name={driver.name} src={driver.avatar} size="lg" /><i><DriverBadge badge={driver.badge} size={26} /></i></button> : <Avatar name={driver.name} src={driver.avatar} size="lg" />}
          <div>
            <strong>{driver.name}</strong>
            <span>★ {Number(driver.rating || 5).toFixed(2).replace(".", ",")}{driver.ratingCount === 0 ? " · Nouveau" : driver.badge ? ` · ${driver.badge.name}` : ""}</span>
          </div>
          <div className="rider-live-car">
            {vehicle.plate && <b className="rider-plate">{vehicle.plate}</b>}
            <small>{[vehicle.make, vehicle.model, vehicle.color].filter(Boolean).join(" ")}</small>
          </div>
        </div>
      )}
      <Modal open={badge && Boolean(driver?.badge)} onClose={() => setBadge(false)} title="" portal>{driver?.badge && <div className="rider-badge-info"><DriverBadge badge={driver.badge} size={110} /><h2>{driver.badge.name}</h2><p>{driver.name} a reçu plus de {driver.badge.threshold.toLocaleString("fr-FR")} étoiles de ses passagers.</p></div>}</Modal>
      <div className="rider-live-price"><span>Prix de la course · {paymentMethodLabel(ride.payment?.method)}</span><strong className="mono-nums">{money(ride.fare?.total)}</strong></div>
      {ride.stopRequest && (
        <div className="rider-stop-wait" role="status">
          <span className="spinner" aria-hidden="true" />
          <div><strong>Demande envoyée au chauffeur</strong><small>{String(ride.stopRequest.address).split(",")[0]} · nouveau prix {money(ride.stopRequest.total)}</small></div>
          <button type="button" onClick={onCancelStop}>Annuler</button>
        </div>
      )}
      <div className="rider-live-actions">
        {hasPin ? (
          <button
            type="button"
            className="rider-live-pill"
            aria-label={`Code ${ride.pin}, appuyer pour copier`}
            onClick={() => {
              navigator.clipboard?.writeText(ride.pin);
              toast("Code copié", "info", 1500);
            }}
          >
            Code <b>{ride.pin}</b>
          </button>
        ) : <RideSafety ride={ride} label="Sécurité" className="rider-live-pill is-safety" />}
        {status !== "queued" && (
          <>
            <button type="button" className={`rider-live-round${unread > 0 ? " is-unread" : ""}`} onClick={onChat} aria-label={unread > 0 ? `${unread} nouveaux messages` : "Message au chauffeur"}>
              <MessageCircle size={20} />{unread > 0 && <em>{Math.min(9, unread)}</em>}
            </button>
            <button type="button" className="rider-live-round" onClick={onCall} aria-label="Appeler le chauffeur"><Phone size={20} /></button>
          </>
        )}
        <button type="button" className="rider-live-round" aria-expanded={open} aria-label={open ? "Fermer les détails" : "Voir les détails"} onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronDown size={20} /> : <ChevronUp size={20} />}
        </button>
      </div>
      {open && (
        <div className="rider-live-more">
          <p><RouteIcon size={19} aria-hidden="true" /><span>Trajet</span><small>{formatDistance(route.distanceMeters || 0)} · {route.approximate ? "~" : ""}{formatDuration(route.durationSeconds || 0)}</small></p>
          {liveTrip && !atStop && <p><Clock size={19} aria-hidden="true" /><span>{!liveTrip.toDestination ? "Chauffeur là" : toStop ? "Arrivée à l’arrêt" : "Arrivée à destination"}</span><small>vers {arrivalClock(liveTrip.seconds)}{liveTrip.approximate ? " environ" : ""}</small></p>}
          {hasPin && <RideSafety ride={ride} label="Sécurité" className="rider-live-line" />}
          {onAddStop && status !== "queued" && stops.length < 2 && !ride.stopRequest && <button type="button" onClick={onAddStop}><Plus size={19} aria-hidden="true" /><span>Ajouter un arrêt</span></button>}
          <ReportDriverButton key={ride.id} ride={ride} label="Signaler un problème" className="rider-live-line" />
          {status !== "in_progress" && (
            <button type="button" className="rider-live-line is-danger" onClick={onCancel} disabled={cancelling}>
              <X size={19} aria-hidden="true" /><span>Annuler la course</span>{status === "arrived" && <small>3,00 € de frais</small>}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

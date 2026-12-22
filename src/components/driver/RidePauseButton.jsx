import { useEffect, useRef, useState } from "react";
import { Hand } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";

/** One non-reusable two-minute pause per ride on this browser; no fare or ride-status changes. */
/** Prévient le passager via le chat de la course (une seule fois, au début de la pause). */
function notifyRider(rideId) {
  apiFetch(`/api/rides/${rideId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      text: "Votre chauffeur a mis la course en pause pendant 2 minutes maximum. Il reprend ensuite la route.",
    }),
  }).catch(() => {});
}

export default function RidePauseButton({ rideId, compact = false, style = undefined, className = undefined }) {
  const key = `strasdrive:ride-pause:${rideId}`;
  const [pause, setPause] = useState(() => {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return Number.isFinite(value?.startedAt) ? value : null;
    } catch {
      return null;
    }
  });
  const ref = useRef(pause);
  const [now, setNow] = useState(Date.now);
  const seconds = pause && !pause.stopped ? Math.max(0, Math.ceil((pause.startedAt + 120000 - now) / 1000)) : 0;
  useEffect(() => {
    if (!seconds) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [Boolean(seconds)]);
  function press() {
    const current = ref.current;
    if (current && (current.stopped || Date.now() >= current.startedAt + 120000)) return;
    const next = current ? { ...current, stopped: true } : { startedAt: Date.now(), stopped: false };
    ref.current = next;
    if (!current) notifyRider(rideId);
    setPause(next);
    setNow(Date.now());
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* Keep the one-use state in memory if storage is unavailable. */
    }
  }
  if (compact) {
    const used = Boolean(pause) && !seconds;
    return (
      <button
        type="button"
        className={className}
        aria-pressed={seconds > 0}
        aria-label={seconds ? "Arrêter la pause" : used ? "Pause utilisée" : "Pause de 2 minutes"}
        disabled={used}
        onClick={press}
        style={{
          ...style,
          opacity: used ? 0.5 : 1,
          borderColor: seconds ? "#ffffff" : undefined,
          color: seconds ? "#ffffff" : style?.color,
          fontSize: 11,
          fontWeight: 700,
        }}
      >
        {seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : <Hand size={22} />}
      </button>
    );
  }
  return (
    <button
      type="button"
      className={`drv-action-pill drv-pause-pill ${seconds ? "is-active" : ""}`}
      aria-pressed={seconds > 0}
      disabled={Boolean(pause) && !seconds}
      onClick={press}
      title={
        pause && !seconds
          ? "La pause de cette course a déjà été utilisée."
          : "Une seule pause de deux minutes. L’arrêter annule le temps restant."
      }
    >
      <Hand size={16} />
      <span>
        {seconds
          ? `Arrêter · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
          : pause
            ? "Pause utilisée"
            : "Pause · 2 min"}
      </span>
    </button>
  );
}

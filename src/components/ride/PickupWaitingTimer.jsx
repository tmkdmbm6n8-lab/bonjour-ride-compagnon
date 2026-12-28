import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { FREE_WAIT_SECONDS, MAX_PAID_WAIT_SECONDS, pickupWaiting } from "@/lib/ride-waiting";
import { money } from "@/components/ui/bits";

export default function PickupWaitingTimer({ arrivedAt, rate = 0, payColor = "#3fbf87", onNoShow, disabled, freeSeconds = FREE_WAIT_SECONDS, title = "Attente du passager" }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const wait = pickupWaiting(arrivedAt, now, rate, freeSeconds);
  const billable = rate > 0;
  const free = billable && wait.seconds < freeSeconds;
  const ready = wait.seconds >= freeSeconds + MAX_PAID_WAIT_SECONDS;
  const stages = [
    { label: "Gratuite", color: "#ffffff", progress: Math.min(1, wait.seconds / freeSeconds) },
    { label: "Payante", color: payColor, progress: wait.billableSeconds / MAX_PAID_WAIT_SECONDS },
    { label: "Délai terminé", color: payColor, progress: ready ? 1 : 0 },
  ];
  const elapsedClock = `${String(Math.floor(wait.seconds / 60)).padStart(2, "0")}:${String(wait.seconds % 60).padStart(2, "0")}`;
  return (
    <div className="pickup-wait-timer" style={{ border: "none", padding: 0, background: "transparent" }}>
      <details style={{ background: "transparent", color: "#ffffff", borderRadius: 0, padding: "4px 0", minWidth: 0 }}>
        <summary style={{ display: "grid", gap: 8, cursor: "pointer", listStyle: "none" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <strong style={{ flex: 1, fontSize: 14, lineHeight: 1.2 }}>
              {ready
                ? onNoShow
                  ? "Annulation possible"
                  : "Attente terminée"
                : billable && !free
                  ? "Attente payante"
                  : title}
            </strong>
            <time className="mono-nums" style={{ fontSize: 16, whiteSpace: "nowrap" }}>
              {elapsedClock}
            </time>
            <ChevronRight size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          </div>
          {billable && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
              {stages.map(({ label, color, progress }) => (
                <div
                  key={label}
                  role="progressbar"
                  aria-label={label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(progress * 100)}
                  style={{ height: 4, borderRadius: 99, background: "#43454b", overflow: "hidden" }}
                >
                  <div style={{ height: "100%", width: `${progress * 100}%`, background: color, borderRadius: 99 }} />
                </div>
              ))}
            </div>
          )}
        </summary>
        {billable && (
          <div style={{ display: "grid", gap: 6, marginTop: 10, fontSize: 12 }}>
            <span>{freeSeconds / 60} min gratuites · 5 min payantes</span>
            {ready && !onNoShow && freeSeconds === FREE_WAIT_SECONDS && (
              <span>Attente maximale facturée atteinte. Compensation non disponible pour cette course.</span>
            )}
            <div className="flex items-center justify-between" style={{ gap: 8 }}>
              <span>{money(rate / 100)} / min</span>
              <strong>{money(wait.cents / 100)}</strong>
            </div>
          </div>
        )}
      </details>
      {onNoShow && ready && (
        <button type="button" className="btn btn-secondary btn-full" onClick={onNoShow} disabled={disabled}>
          Annuler et recevoir la compensation
        </button>
      )}
    </div>
  );
}

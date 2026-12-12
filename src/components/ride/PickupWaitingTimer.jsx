import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { FREE_WAIT_SECONDS, MAX_PAID_WAIT_SECONDS, pickupWaiting } from "@/lib/ride-waiting";
import { money } from "@/components/ui/bits";

export default function PickupWaitingTimer({ arrivedAt, rate = 0, onNoShow, disabled }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return (
    <div className="pickup-wait-timer">
      <details style={{ background: "var(--surface-2, #202229)", borderRadius: 12, padding: "10px 12px", minWidth: 0 }}>
        <summary style={{ display: "grid", gap: 8, cursor: "pointer", listStyle: "none" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <strong style={{ flex: 1, fontSize: 14, lineHeight: 1.2 }}>{ready && onNoShow ? "Annulation possible" : billable && !free ? "Attente payante" : "Attente du passager"}</strong>
            <time className="mono-nums" style={{ fontSize: 16, whiteSpace: "nowrap" }}>{elapsedClock}</time>
            <ChevronRight size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
          </div>
          {billable && <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 6 }}>
            {stages.map(({ label, color, progress }) => (
              <div key={label} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} style={{ height: 4, borderRadius: 99, background: "#393b42", overflow: "hidden" }}>
                <div style={{ height: "100%", width: `${progress * 100}%`, background: color, borderRadius: 99 }} />
              </div>
            ))}
          </div>}
        </summary>
        {billable && <div style={{ display: "grid", gap: 6, marginTop: 10, fontSize: 12 }}>
          <span>2 min gratuites · 5 min payantes · annulation selon éligibilité après 7 min</span>
          <div className="flex items-center justify-between" style={{ gap: 8 }}>
            <span>{money(rate / 100)} / min</span><strong>{money(wait.cents / 100)}</strong>
          </div>
        </div>}
      </details>
      {onNoShow && ready && (
        <button type="button" className="btn btn-secondary btn-full" onClick={onNoShow} disabled={disabled}>
          Annuler et recevoir la compensation
        </button>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { Clock, Coins, ShieldCheck } from "lucide-react";
import { FREE_WAIT_SECONDS, MAX_PAID_WAIT_SECONDS, pickupWaiting } from "@/lib/ride-waiting";
import { money } from "@/components/ui/bits";

export default function PickupWaitingTimer({ arrivedAt, rate = 0, onNoShow, disabled }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const wait = pickupWaiting(arrivedAt, now, rate);
  const billable = rate > 0;
  const free = billable && wait.seconds < FREE_WAIT_SECONDS;
  const seconds = free ? FREE_WAIT_SECONDS - wait.seconds : billable ? wait.billableSeconds : wait.seconds;
  const clock = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const ready = wait.seconds >= FREE_WAIT_SECONDS + MAX_PAID_WAIT_SECONDS;
  const phase = ready ? 2 : wait.seconds >= FREE_WAIT_SECONDS ? 1 : 0;
  const stages = [
    { label: "Gratuite", Icon: Clock, color: "#dfbc79", progress: Math.min(1, wait.seconds / FREE_WAIT_SECONDS) },
    { label: "Payante", Icon: Coins, color: "#e99a46", progress: wait.billableSeconds / MAX_PAID_WAIT_SECONDS },
    { label: "Annulation", Icon: ShieldCheck, color: "#4ade80", progress: ready && onNoShow ? 1 : 0 },
  ];
  const ActiveIcon = stages[phase].Icon;
  const elapsedClock = `${String(Math.floor(wait.seconds / 60)).padStart(2, "0")}:${String(wait.seconds % 60).padStart(2, "0")}`;
  return (
    <div className="pickup-wait-timer">
      {billable ? (
        <div style={{ color: "inherit", minWidth: 0, display: "grid", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
            <ActiveIcon size={18} style={{ flexShrink: 0 }} color={ready && !onNoShow ? "#a6aab5" : stages[phase].color} aria-hidden="true" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <strong style={{ fontSize: 14, lineHeight: 1.25 }}>{ready ? (onNoShow ? "Annulation autorisée" : "Attente terminée") : free ? "Attente gratuite" : "Attente payante"}</strong>
              <div style={{ color: "#a6aab5", fontSize: 12 }}>En attente du passager</div>
            </div>
            <time className="mono-nums" style={{ fontSize: 22, fontWeight: 700, whiteSpace: "nowrap", flexShrink: 0 }}>{elapsedClock}</time>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
            {stages.map(({ label, Icon, color, progress }, i) => (
              <div key={label} style={{ minWidth: 0, display: "grid", gap: 4 }}>
                <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} style={{ height: 5, borderRadius: 99, background: "#30333c", overflow: "hidden" }}>
                  <div style={{ height: "100%", width: `${progress * 100}%`, background: color, borderRadius: 99 }} />
                </div>
                <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: 3, fontSize: 11, color: i <= phase && (i !== 2 || onNoShow) ? color : "#a6aab5" }}>
                  <Icon size={11} style={{ flexShrink: 0 }} aria-hidden="true" />{label}
                </div>
              </div>
            ))}
          </div>
          {ready && onNoShow && <div style={{ color: "#86efac", fontSize: 12 }}>Annulation possible. Dédommagement selon éligibilité.</div>}
        </div>
      ) : (
        <div className="flex items-center justify-between">
          <strong>Temps d’attente</strong>
          <time className="mono-nums">{clock}</time>
        </div>
      )}
      {billable && <>
      <div className="flex items-center justify-between small" style={{ gap: 8, fontSize: 12, minWidth: 0 }}>
        <span>{money(rate / 100)} / min après 2 min</span>
        <strong>{money(wait.cents / 100)}</strong>
      </div>
      </>}
      {onNoShow && ready && (
        <button type="button" className="btn btn-secondary btn-full" onClick={onNoShow} disabled={disabled}>
          Annuler et recevoir la compensation
        </button>
      )}
    </div>
  );
}

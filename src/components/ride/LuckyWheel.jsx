import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";

const SPIN_MS = 5600;

function useCountdown(target) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!target) return undefined;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [target]);
  if (!target) return null;
  const left = Math.max(0, Date.parse(target) - now);
  const h = Math.floor(left / 3600000), m = Math.floor((left % 3600000) / 60000), s = Math.floor((left % 60000) / 1000);
  return { done: left === 0, label: `${h} h ${String(m).padStart(2, "0")} min ${String(s).padStart(2, "0")} s` };
}

const CELL = 42;
function Wheel({ segments, winningIndex, rotation, spinning }) {
  const count = Math.max(2, Number(segments) || 2);
  const target = Math.max(0, Math.round(rotation));
  const slices = useMemo(() => Array.from({ length: Math.max(count * 5 + 12, 32) }, (_, i) => i), [count]);
  return (
    <div aria-hidden="true" style={{ position: "relative", height: 46, overflow: "hidden", borderRadius: 9, background: "#0c0d10", margin: "8px 0" }}>
      <div style={{ position: "absolute", left: "50%", top: 5, display: "flex", transform: `translateX(${-target * CELL - CELL / 2}px)`, transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(.12,.72,.12,1)` : "none" }}>
        {slices.map(i => {
          const win = i % count === winningIndex;
          return <div key={i} style={{ flex: `0 0 ${CELL}px`, width: CELL, padding: "0 2px", boxSizing: "border-box" }}>
            <div style={{ height: 36, display: "grid", placeItems: "center", transform: "skewX(-12deg)", borderRadius: 5, background: win ? "#eab308" : "#25262c", color: win ? "#171717" : "#777", fontWeight: 700, fontSize: 17 }}>{win ? "★" : "×"}</div>
          </div>;
        })}
      </div>
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "linear-gradient(90deg,#0c0d10 0%,transparent 23%,transparent 77%,#0c0d10 100%)" }} />
      <div style={{ position: "absolute", top: 0, bottom: 0, left: "50%", width: 2, background: "#fde68a", transform: "translateX(-50%)", pointerEvents: "none" }} />
    </div>
  );
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 48 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.6, dur: 1.8 + Math.random() * 1.4,
    color: ["#eab308", "#fde68a", "#fafaf9", "#ca8a04"][i % 4], rot: Math.random() * 360,
  })), []);
  return (
    <div className="lucky-confetti" aria-hidden="true">
      {bits.map((b, i) => (
        <span key={i} style={{ left: `${b.left}%`, background: b.color, animationDelay: `${b.delay}s`, animationDuration: `${b.dur}s`, transform: `rotate(${b.rot}deg)` }} />
      ))}
    </div>
  );
}

export default function LuckyWheel({ pickup, dropoff, vehicleType, fareTotal, onResult }) {
  const [status, setStatus] = useState(null);
  const [spin, setSpin] = useState(null);
  const [rotation, setRotation] = useState(3);
  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const tripKey = `${pickup?.lat},${pickup?.lng}|${dropoff?.lat},${dropoff?.lng}|${vehicleType}`;

  useEffect(() => {
    let ignore = false;
    setError("");
    if (!spinning) { setSpin(null); setRotation(3); setRevealed(false); onResult?.(null); }
    (async () => {
      try {
        const res = await apiFetch("/api/lucky-wheel/status", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pickup, dropoff, vehicleType, fareTotal }),
        });
        const data = await res.json();
        if (ignore || !res.ok) return;
        setStatus(data);
        if (data.spin) {
          setRotation(data.spin.segments * 3 + data.spin.landedIndex);
          setSpin(data.spin);
          setRevealed(true);
          onResult?.(data.spin.won ? data.spin : null);
        }
      } catch { /* la roue reste masquée hors connexion */ }
    })();
    return () => { ignore = true; };
  }, [tripKey]);

  const countdown = useCountdown(!spin && status?.nextAvailableAt ? status.nextAvailableAt : null);
  if (!status?.enabled) return null;

  async function play() {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      const res = await apiFetch("/api/lucky-wheel/spin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pickup, dropoff, vehicleType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "La roue est indisponible.");
      const s = data.spin;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      setSpin(s);
      setSpinning(!reduce);
      if (reduce) setRotation(s.segments * 3 + s.landedIndex);
      else requestAnimationFrame(() => requestAnimationFrame(() => setRotation(s.segments * 3 + s.landedIndex)));
      setTimeout(() => {
        setSpinning(false);
        setRevealed(true);
        setStatus((st) => ({ ...st, state: s.won ? "won_pending" : "lost_pending", nextAvailableAt: s.nextAvailableAt }));
        onResult?.(s.won ? s : null);
        busy.current = false;
      }, reduce ? 1200 : SPIN_MS + 100);
    } catch (e) {
      setError(e.message);
      busy.current = false;
    }
  }

  const segments = spin?.segments || status.segments;
  const canPlay = !spin && status.state === "available" && !status.reason;
  const preview = spin ? spin.winningIndex : 0;

  return (
    <section className="lucky-card mt-3" aria-label="Roue de la chance" style={{ padding: 10, minHeight: 0 }}>
      {revealed && spin?.won && <Confetti />}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><strong style={{ fontSize: 14 }}>Votre course offerte ?</strong><span style={{ color: "#eab308", fontSize: 11 }}>{status.testForceWin ? "Gain garanti · test" : `1 chance sur ${segments}`}</span></div>
      <Wheel segments={segments} winningIndex={preview} rotation={rotation} spinning={spinning} />
      {revealed && spin?.won && (
        <div className="lucky-result lucky-result--win" role="status">
          <strong>Félicitations ! Course offerte.</strong>
          <span className="mono-nums"><s>{money(spin.fareTotal)}</s> <b>{money(0)}</b></span>
        </div>
      )}
      {revealed && spin && !spin.won && (
        <p className="lucky-result" role="status">Pas gagné cette fois. À votre prochaine course !</p>
      )}
      {!spin && canPlay && (
        <button type="button" className="btn btn-primary btn-full mt-2 lucky-play" onClick={play} disabled={spinning} style={{ minHeight: 36, padding: "7px 10px", fontSize: 13 }}>
          Tenter ma chance
        </button>
      )}
      {!spin && !canPlay && (
        <p className="tiny muted text-center mt-2" role="status">
          {status.state === "never" ? "Vous avez déjà gagné une course offerte."
            : countdown && !countdown.done ? `Prochaine participation dans ${countdown.label}`
              : status.state === "in_ride" ? "Disponible après votre course en cours."
                : status.reason || "Vous avez déjà participé."}
        </p>
      )}
      {error && <p className="tiny text-center mt-2" style={{ color: "var(--danger, #dc2626)" }}>{error}</p>}
    </section>
  );
}

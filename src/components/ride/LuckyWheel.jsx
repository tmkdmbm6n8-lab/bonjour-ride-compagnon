import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/components/ui/bits";

// Roue de la chance : le résultat vient toujours du serveur, l'animation ne fait que le représenter.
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

function arc(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1},${y1} Z`;
}

function Wheel({ segments, winningIndex, rotation, spinning }) {
  const step = (2 * Math.PI) / segments;
  const slices = useMemo(() => Array.from({ length: segments }, (_, i) => i), [segments]);
  return (
    <div className="lucky-wheel-frame">
      <span className="lucky-wheel-pointer" aria-hidden="true" />
      <svg viewBox="0 0 200 200" className="lucky-wheel-svg" aria-hidden="true"
        style={{ transform: `rotate(${rotation}deg)`, transition: spinning ? `transform ${SPIN_MS}ms cubic-bezier(0.12, 0.72, 0.12, 1)` : "none" }}>
        {slices.map((i) => {
          const win = i === winningIndex;
          const mid = (i + 0.5) * step;
          return (
            <g key={i}>
              <path d={arc(100, 100, 96, i * step, (i + 1) * step)}
                fill={win ? "url(#luckyGold)" : i % 2 ? "#1c1917" : "#292524"} stroke="#0c0a09" strokeWidth="0.6" />
              {(win || segments <= 36) && (
                <text x={100 + 72 * Math.sin(mid)} y={100 - 72 * Math.cos(mid)} fill={win ? "#0c0a09" : "#a8a29e"}
                  fontSize={win ? 11 : segments > 24 ? 5 : 7} fontWeight="700" textAnchor="middle" dominantBaseline="central"
                  transform={`rotate(${(mid * 180) / Math.PI} ${100 + 72 * Math.sin(mid)} ${100 - 72 * Math.cos(mid)})`}>
                  {win ? "★" : "✕"}
                </text>
              )}
            </g>
          );
        })}
        <defs>
          <linearGradient id="luckyGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fde68a" /><stop offset="1" stopColor="#ca8a04" />
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r="96" fill="none" stroke="#ca8a04" strokeWidth="3" />
        <circle cx="100" cy="100" r="15" fill="#0c0a09" stroke="#ca8a04" strokeWidth="2.5" />
      </svg>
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
  const [rotation, setRotation] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const tripKey = `${pickup?.lat},${pickup?.lng}|${dropoff?.lat},${dropoff?.lng}|${vehicleType}`;

  useEffect(() => {
    let ignore = false;
    setError("");
    if (!spinning) { setSpin(null); setRevealed(false); onResult?.(null); }
    (async () => {
      try {
        const res = await fetch("/api/lucky-wheel/status", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pickup, dropoff, vehicleType, fareTotal }),
        });
        const data = await res.json();
        if (ignore || !res.ok) return;
        setStatus(data);
        if (data.spin) {
          const step = 360 / data.spin.segments;
          setRotation(360 * 2 - (data.spin.landedIndex + 0.5) * step);
          setSpin(data.spin);
          setRevealed(true);
          onResult?.(data.spin.won ? data.spin : null);
        }
      } catch { /* la roue reste masquée hors connexion */ }
    })();
    return () => { ignore = true; };
  }, [tripKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const countdown = useCountdown(!spin && status?.nextAvailableAt ? status.nextAvailableAt : null);
  if (!status?.enabled) return null;

  async function play() {
    if (busy.current) return;
    busy.current = true;
    setError("");
    try {
      const res = await fetch("/api/lucky-wheel/spin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pickup, dropoff, vehicleType }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "La roue est indisponible.");
      const s = data.spin;
      const step = 360 / s.segments;
      const jitter = (Math.random() - 0.5) * step * 0.6;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      setSpin(s);
      setSpinning(true);
      requestAnimationFrame(() => setRotation((r) => r - (r % 360) + 360 * (reduce ? 1 : 7) - (s.landedIndex + 0.5) * step + jitter));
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
    <section className="lucky-card mt-3" aria-label="Roue de la chance">
      {revealed && spin?.won && <Confetti />}
      <h3 className="lucky-title">Tentez de gagner votre course !</h3>
      <p className="tiny lucky-sub">1 case gagnante sur {segments} · chaque case a la même chance</p>
      <Wheel segments={segments} winningIndex={preview} rotation={rotation} spinning={spinning} />
      {revealed && spin?.won && (
        <div className="lucky-result lucky-result--win" role="status">
          <strong>Félicitations ! StrasDrive vous offre votre course.</strong>
          <span className="mono-nums"><s>{money(spin.fareTotal)}</s> <b>{money(0)}</b></span>
        </div>
      )}
      {revealed && spin && !spin.won && (
        <p className="lucky-result" role="status">Pas de chance cette fois-ci ! Retentez votre chance lors de votre prochaine course.</p>
      )}
      {!spin && canPlay && (
        <button type="button" className="btn btn-primary btn-full mt-2 lucky-play" onClick={play} disabled={spinning}>
          Lancer la roue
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

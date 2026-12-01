import { useEffect, useMemo, useRef, useState } from "react";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";

const SPIN_MS = 500;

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

function Notes({ segments, spin, selected, spinning, revealed, canPlay, onSelect }) {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const n = Math.max(1, Number(segments) || 1);
  const gap = n > 60 ? 2 : 4;
  let best = { w: 0, rows: 1 };
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows);
    const w = Math.min(110, (width - (cols - 1) * gap) / cols, (130 - (rows - 1) * gap) / (rows * 47 / 90));
    if (w > best.w) best = { w, rows };
  }
  const base = Math.floor(n / best.rows), extra = n % best.rows;
  let index = 0;
  return <div ref={ref} style={{ height: 130, margin: "8px 0", display: "flex", flexDirection: "column", justifyContent: "center", gap, overflow: "hidden" }}>
    {width > 0 && Array.from({ length: best.rows }, (_, row) => {
      const count = base + (row >= Math.floor((best.rows - extra) / 2) && row < Math.floor((best.rows - extra) / 2) + extra ? 1 : 0);
      return <div key={row} style={{ display: "flex", justifyContent: "center", gap, flexShrink: 0 }}>
        {Array.from({ length: count }, () => {
          const i = index++;
          const open = revealed && spin && (!spin.won || i === selected);
          const win = open && i === spin.winningIndex;
          const fg = win ? "#151515" : "#eab308";
          return <button key={i} type="button" aria-label={`Billet ${i + 1}${open ? win ? ", gagnant" : ", perdant" : ""}`} disabled={!canPlay || spinning} onClick={() => onSelect(i)} style={{ width: best.w, flex: "0 0 auto", padding: 0, border: 0, borderRadius: 4, background: "transparent", opacity: open && !win ? .5 : 1, boxShadow: win ? "0 0 9px #eab30888" : "none", animation: spinning && i === selected ? "sd-note-flip 500ms ease" : open ? "sd-note-reveal 350ms ease both" : undefined, animationDelay: open && !spin.won ? `${Math.min(25, 800 / n) * i}ms` : undefined }}>
            <svg viewBox="0 0 90 47" width="100%" style={{ display: "block" }} aria-hidden="true">
              <rect x="1" y="1" width="88" height="45" rx="4" fill={win ? "#eab308" : "#25262a"} stroke={open && !win ? "#555" : "#eab308"} />
              <rect x="5" y="5" width="80" height="37" rx="2" fill="none" stroke={fg} opacity=".45" />
              <path d="M7 10L23 38M12 7L28 38M67 8L83 36M62 8L78 39" stroke={fg} opacity=".13" />
              <ellipse cx="45" cy="24" rx="17" ry="15" fill="none" stroke={fg} opacity=".5" />
              <text x="8" y="12" fill={fg} fontSize="5.5" fontWeight="700">STRASDRIVE</text>
              <text x="45" y="30" textAnchor="middle" fill={open && !win ? "#888" : fg} fontSize={open ? 17 : 23} fontWeight="800">{open ? win ? "0 €" : "×" : "€"}</text>
              <text x="81" y="39" textAnchor="end" fill={fg} fontSize="6">{String(i + 1).padStart(3, "0")}</text>
              <text x="8" y="39" fill={fg} fontSize="5.5">{open ? win ? "GAGNANT" : "PERDU" : "EURO"}</text>
            </svg>
          </button>;
        })}
      </div>;
    })}
    <style>{`@keyframes sd-note-flip { 0%,100% { transform: rotateY(0); } 50% { transform: rotateY(90deg); } } @keyframes sd-note-reveal { from { transform: rotateY(90deg); } to { transform: rotateY(0); } } @media (prefers-reduced-motion: reduce) { .lucky-card button { animation: none !important; } }`}</style>
  </div>;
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
  const [selected, setSelected] = useState(null);
  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const tripKey = `${pickup?.lat},${pickup?.lng}|${dropoff?.lat},${dropoff?.lng}|${vehicleType}`;

  useEffect(() => {
    let ignore = false;
    setError("");
    if (!spinning) { setSpin(null); setSelected(null); setRevealed(false); onResult?.(null); }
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
          setSelected(data.spin.landedIndex);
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

  async function play(index) {
    if (busy.current) return;
    busy.current = true;
    setSelected(index);
    setSpinning(true);
    setError("");
    try {
      const res = await apiFetch("/api/lucky-wheel/spin", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pickup, dropoff, vehicleType, selectedIndex: index, expectedSegments: status.segments }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "La roue est indisponible.");
      const s = data.spin;
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      setSpin(s);
      setSelected(s.landedIndex);
      setTimeout(() => {
        setSpinning(false);
        setRevealed(true);
        setStatus((st) => ({ ...st, state: s.won ? "won_pending" : "lost_pending", nextAvailableAt: s.nextAvailableAt }));
        onResult?.(s.won ? s : null);
        busy.current = false;
      }, reduce ? 0 : SPIN_MS + 100);
    } catch (e) {
      setError(e.message);
      setSpinning(false);
      busy.current = false;
    }
  }

  const segments = spin?.segments || status.segments;
  const canPlay = !spin && status.state === "available" && !status.reason;

  return (
    <section className="lucky-card mt-3" aria-label="Billets de la chance" style={{ padding: 10, minHeight: 0 }}>
      {revealed && spin?.won && <Confetti />}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><strong style={{ fontSize: 14 }}>Votre course offerte ?</strong><span style={{ color: "#eab308", fontSize: 11 }}>{status.testForceWin ? "Gain garanti · test" : `1 chance sur ${segments}`}</span></div>
      <Notes segments={segments} spin={spin} selected={selected} spinning={spinning} revealed={revealed} canPlay={canPlay} onSelect={play} />
      {revealed && spin?.won && (
        <div className="lucky-result lucky-result--win" role="status">
          <strong>Félicitations ! Course offerte.</strong>
          <span className="mono-nums"><s>{money(spin.fareTotal)}</s> <b>{money(0)}</b></span>
        </div>
      )}
      {revealed && spin && !spin.won && (
        <p className="lucky-result" role="status">Le billet gagnant était le n° {spin.winningIndex + 1}.</p>
      )}
      {!revealed && (canPlay || spinning) && <p className="tiny muted text-center" role="status">{spinning ? "Vérification du billet…" : "Choisissez votre billet"}</p>}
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

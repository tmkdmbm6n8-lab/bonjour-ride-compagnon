import { useEffect, useLayoutEffect, useRef } from "react";
import { CalendarDays } from "lucide-react";

const pad = (n) => String(n).padStart(2, "0");
const HOURS = Array.from({ length: 24 }, (_, i) => pad(i)), MINUTES = Array.from({ length: 12 }, (_, i) => pad(i * 5));
const ROW = 46, TURNS = 20;
const useFirstLayout = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** Roulette sans fin : la valeur du milieu est grande et blanche, ses voisines petites et grises. */
function Wheel({ values, index, label, onPick }) {
  const box = useRef(null), state = useRef({ current: index, moving: false, timer: 0, frame: 0 }), pick = useRef(onPick);
  pick.current = onPick;
  const count = values.length, home = count * (TURNS / 2);

  const paint = () => {
    const node = box.current;
    if (!node) return;
    const at = node.scrollTop / ROW, middle = Math.round(at);
    for (let i = middle - 3; i <= middle + 3; i++) {
      const row = node.children[i];
      if (!row) continue;
      const far = Math.abs(i - at);
      row.style.transform = `scale(${1 - Math.min(far, 1) * 0.5})`;
      row.style.opacity = far < 1 ? 1 - far * 0.62 : Math.max(0, 0.38 - (far - 1) * 0.38);
    }
    const value = middle % count;
    if (state.current.moving && value !== state.current.current) { state.current.current = value; pick.current(value); }
  };
  const place = (value) => { if (box.current) { box.current.scrollTop = (home + value) * ROW; paint(); } };
  useFirstLayout(() => { place(state.current.current); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Valeur changée ailleurs (vol choisi) : la roulette la rejoint, sauf si le doigt est dessus.
  useEffect(() => {
    if (state.current.moving || index === state.current.current) return;
    state.current.current = index;
    place(index);
  }, [index]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const held = state.current; return () => { clearTimeout(held.timer); cancelAnimationFrame(held.frame); }; }, []);

  const start = () => { state.current.moving = true; };
  function scrolled() {
    cancelAnimationFrame(state.current.frame);
    state.current.frame = requestAnimationFrame(paint);
    clearTimeout(state.current.timer);
    // Arrêt : la roulette repart du centre de sa bande, sans que cela se voie.
    state.current.timer = setTimeout(() => { state.current.moving = false; place(state.current.current); }, 140);
  }
  const turn = (lines) => { start(); box.current?.scrollBy({ top: lines * ROW, behavior: "smooth" }); };
  return <div className="rp-wheel" ref={box} role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={Number(values[index])} aria-valuetext={values[index]} aria-valuemin={0} aria-valuemax={Number(values[count - 1])}
    onPointerDown={start} onPointerUp={scrolled} onPointerCancel={scrolled} onTouchStart={start} onWheel={start} onScroll={scrolled}
    onKeyDown={(e) => { const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (step) { e.preventDefault(); turn(step); } }}>
    {Array.from({ length: count * TURNS }, (_, i) => <span key={i} onClick={() => turn(i - Math.round(box.current.scrollTop / ROW))}>{values[i % count]}</span>)}
  </div>;
}

/** Heures et minutes (« 07:30 ») en grand, à faire défiler au doigt. */
export function HourWheel({ value, onChange, label = "Heure" }) {
  const [hour, minute] = value.split(":").map(Number);
  const now = useRef([hour, minute]);
  now.current = [hour, minute];
  const set = (h, m) => { now.current = [h, m]; onChange(`${pad(h)}:${pad(m)}`); };
  return <div className="rp-wheels" role="group" aria-label={label}>
    <Wheel values={HOURS} index={hour} label="Heure" onPick={(h) => set(h, now.current[1])} /><b aria-hidden="true">:</b>
    <Wheel values={MINUTES} index={Math.floor(minute / 5)} label="Minutes" onPick={(i) => set(now.current[0], i * 5)} />
  </div>;
}

const key = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const cap = (text) => text.replace(/^./, (c) => c.toUpperCase());

/** Cinq prochains jours, puis « Autre » qui ouvre le calendrier. */
export function DayTiles({ value, onChange }) {
  const field = useRef(null);
  const days = Array.from({ length: 5 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
  const chosen = new Date(`${value}T12:00:00`), other = !days.some((d) => key(d) === value);
  return <div className="rp-days">
    {days.map((d, i) => <button key={key(d)} type="button" aria-pressed={key(d) === value} onClick={() => onChange(key(d))}><small>{i === 0 ? "Auj." : cap(d.toLocaleDateString("fr-FR", { weekday: "short" }))}</small><b>{d.getDate()}</b></button>)}
    <button type="button" aria-pressed={other} aria-label="Choisir une autre date" onClick={() => { try { field.current.showPicker(); } catch { field.current.focus(); field.current.click(); } }}>
      {other ? <><small>{cap(chosen.toLocaleDateString("fr-FR", { month: "short" }))}</small><b>{chosen.getDate()}</b></> : <><CalendarDays size={20} /><small>Autre</small></>}
    </button>
    <input ref={field} type="date" tabIndex={-1} aria-hidden="true" min={key(new Date())} value={value} onChange={(e) => e.target.value && onChange(e.target.value)} />
  </div>;
}

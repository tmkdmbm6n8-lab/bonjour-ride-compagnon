import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import RideDispute from "@/components/ride/RideDispute";
import { Avatar, StarPicker, money } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/archive-fetch";
import { RATE_IDLE_MS } from "@/lib/ride-tips";
import "@/styles/ride-end.css";

const STEP = 68;

/** Barre à faire défiler : 0 € au départ, un euro à la fois. */
function TipRoll({ max, value, onChange }) {
  const box = useRef(null);
  const go = (n) => box.current?.scrollTo({ left: n * STEP, behavior: "smooth" });
  function keys(event) {
    const next = { ArrowRight: value + 1, ArrowUp: value + 1, ArrowLeft: value - 1, ArrowDown: value - 1, Home: 0, End: max }[event.key];
    if (next == null) return;
    event.preventDefault(); go(Math.max(0, Math.min(max, next)));
  }
  return <div className="re-tip">
    <small>Pourboire</small>
    <div className="re-roll">
      <i aria-hidden="true" />
      <div ref={box} role="slider" tabIndex={0} aria-label="Pourboire en euros" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value} euro${value > 1 ? "s" : ""}`} onKeyDown={keys}
        onScroll={(e) => onChange(Math.max(0, Math.min(max, Math.round(e.currentTarget.scrollLeft / STEP))))}>
        {Array.from({ length: max + 1 }, (_, n) => <b key={n} data-away={Math.min(3, Math.abs(n - value))} onClick={() => go(n)}>{n} €</b>)}
      </div>
    </div>
    <small>Faites glisser</small>
  </div>;
}

/**
 * Fin de course : note, puis pourboire si la carte n'est pas encore débitée. Sans aucun geste, la page se ferme seule ;
 * le débit, lui, ne dépend jamais d'elle (voir ride-tips.server.js). `remind` : rappel du lendemain, sans pourboire.
 */
export default function RideEnd({ ride, remind = false, onClose }) {
  const toast = useToast();
  const [tip, setTip] = useState(null), [amount, setAmount] = useState(0);
  const [stars, setStars] = useState(0), [comment, setComment] = useState(""), [outside, setOutside] = useState(false), [busy, setBusy] = useState(false);
  const touched = useRef(false), timer = useRef(0), leaving = useRef(false);
  const open = !remind && tip?.open === true;
  const name = ride.driver?.name || "votre chauffeur";

  const finish = useCallback(async (body) => {
    const res = await apiFetch(`/api/rides/${ride.id}/finish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Impossible d’envoyer. Réessayez.");
    return data;
  }, [ride.id]);
  const leave = useCallback((body) => {
    if (leaving.current) return;
    leaving.current = true;
    // Même sans réponse, le serveur débite la course seule : la page n'attend pas.
    finish(body).catch(() => {});
    onClose();
  }, [finish, onClose]);
  const wait = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(() => leave({ tip: 0 }), RATE_IDLE_MS); }, [leave]);

  useEffect(() => { wait(); return () => clearTimeout(timer.current); }, [wait]);
  useEffect(() => {
    if (remind) return;
    let alive = true;
    apiFetch(`/api/rides/${ride.id}`).then((res) => res.json()).then((data) => { if (alive) setTip(data.ride?.tip || null); }).catch(() => {});
    return () => { alive = false; };
  }, [ride.id, remind]);
  function touch() {
    wait();
    if (touched.current || !open) return;
    touched.current = true;
    finish({ touch: true }).catch(() => { touched.current = false; });
  }
  async function send() {
    if (busy || leaving.current) return;
    setBusy(true); clearTimeout(timer.current);
    try {
      const done = await finish({ tip: open ? amount : 0, closed: true, ...(stars ? { rating: stars, comment, outside } : {}) });
      if (done.refused) toast("Votre banque a refusé le pourboire. Seule la course est débitée.", "error");
      else if (done.late) toast("Le délai est passé : seule la course est débitée.", "error");
      else if (stars || done.tip) toast(done.tip ? `Merci ! ${name} reçoit ${money(done.tip)}.` : "Merci pour votre avis !", "success");
      leaving.current = true; onClose();
    } catch (error) { toast(error.message, "error"); setBusy(false); wait(); }
  }
  const total = (Number(ride.fare?.total) || 0) + (open ? amount : 0);
  return createPortal(
    <div className="re-page" role="dialog" aria-modal="true" aria-label="Course terminée" onPointerDown={touch} onKeyDown={touch}>
      <button type="button" className="re-x" aria-label="Fermer" onClick={() => leave({ tip: 0, closed: true })}><X size={24} /></button>
      <div className="re-mid">
        {!remind && <RideDispute ride={{ ...ride, status: "completed" }} ask />}
        <div className="re-face"><Avatar name={name} src={ride.driver?.avatar} size="lg" /></div>
        <h2>Votre course avec {name}</h2>
        <div className="re-stars"><StarPicker value={stars} onChange={setStars} size={36} /></div>
        {stars > 0 && stars < 5 && <div className="re-why">
          <label><input type="checkbox" checked={outside} onChange={(e) => setOutside(e.target.checked)} /><span><b>Pas la faute du chauffeur</b><small>Bouchons, météo, prix… : sa note ne baissera pas.</small></span></label>
          <textarea placeholder="Un commentaire (facultatif)" value={comment} maxLength={500} rows={2} onChange={(e) => setComment(e.target.value)} />
        </div>}
        {open && <TipRoll max={tip.max} value={amount} onChange={setAmount} />}
      </div>
      <button type="button" className="re-send" disabled={busy || (remind && !stars)} onClick={send}>{busy ? <span className="spinner" /> : remind ? "Envoyer la note" : `Valider · ${money(total)}`}</button>
    </div>, document.body);
}

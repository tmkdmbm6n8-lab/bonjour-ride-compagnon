import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import Modal from "@/components/ui/Modal";
import PlaceSearch from "@/components/maps/PlaceSearch";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";

export async function askStop(rideId, body) {
  const res = await apiFetch(`/api/rides/${rideId}/stop`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible. Réessayez.");
  return data;
}

/** Une adresse d'arrêt à choisir ; la fenêtre ne s'occupe pas de la suite. */
export function StopSearch({ onPick, bias }) {
  const [text, setText] = useState("");
  return <PlaceSearch value={text} onChangeText={setText} onSelect={({ address, lat, lng }) => { setText(address); onPick({ address, lat, lng }); }} placeholder="Adresse de l’arrêt" icon={MapPin} bias={bias} autoFocus />;
}

/** Ajouter un arrêt pendant la course : l'adresse, le nouveau prix, puis la demande part au chauffeur. */
export default function AddStop({ ride, open, onClose, onRide }) {
  const [stop, setStop] = useState(null);
  const [quote, setQuote] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const asked = useRef(0);
  useEffect(() => { if (!open) { asked.current++; setStop(null); setQuote(null); setBusy(false); setError(""); } }, [open]);
  async function price(place) {
    const turn = ++asked.current;
    setStop(place); setQuote(null); setError(""); setBusy(true);
    try { const data = await askStop(ride.id, { action: "quote", stop: place }); if (turn === asked.current) setQuote(data.quote); }
    catch (err) { if (turn === asked.current) setError(err.message); }
    if (turn === asked.current) setBusy(false);
  }
  async function send() {
    setBusy(true); setError("");
    try {
      const data = await askStop(ride.id, { action: "request", stop, total: quote.total });
      if (data.changed) { setQuote(data.quote); setError("Le prix vient de changer. Vérifiez-le, puis touchez encore une fois."); }
      else { onRide(data.ride); onClose(); }
    } catch (err) { setError(err.message); }
    setBusy(false);
  }
  return (
    <Modal portal keyboardSafe sheetOnMobile={false} open={open} onClose={onClose} title="Ajouter un arrêt">
      <div className="ride-add-stop">
        <StopSearch onPick={price} bias={ride.dropoff} />
        {quote && (
          <>
            <dl>
              <dt>Supplément</dt><dd>+{money(quote.extra)}</dd>
              <dt>Temps en plus</dt><dd>+{Math.max(1, quote.minutes)} min</dd>
              <dt className="is-total">Nouveau prix</dt><dd className="is-total">{money(quote.total)}</dd>
            </dl>
            <p className="small muted">3 minutes d’attente offertes à l’arrêt. Votre chauffeur doit accepter ; sinon, le prix ne change pas.</p>
          </>
        )}
        {error && <p role="alert" className="small ride-add-error">{error}</p>}
        {busy && !quote && <span className="spinner" role="status" aria-label="Calcul du prix" />}
        {quote && <button type="button" className="btn btn-primary btn-full" onClick={send} disabled={busy}>{busy ? <span className="spinner" /> : "Demander au chauffeur"}</button>}
      </div>
    </Modal>
  );
}

const ANSWERS = {
  accepted: "Arrêt ajouté. Le nouveau prix est affiché.",
  declined: "Votre chauffeur ne peut pas faire cet arrêt. Le prix ne change pas.",
  payment: "Paiement refusé : l’arrêt n’est pas ajouté.",
};
/** Réponse du chauffeur : dite une seule fois. */
export function useStopAnswer(answer, tell) {
  useEffect(() => {
    if (!answer?.id) return;
    try {
      if (localStorage.getItem("strasdrive.stop.answer") === answer.id) return;
      localStorage.setItem("strasdrive.stop.answer", answer.id);
    } catch { /* navigation privée : la réponse peut être redite */ }
    tell(ANSWERS[answer.state] || ANSWERS.declined, answer.state === "accepted" ? "success" : "info");
  }, [answer?.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

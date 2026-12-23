import { useEffect, useState } from "react";
import { MessageSquareWarning } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { apiFetch } from "@/lib/archive-fetch";
import { DISPUTE_REASONS, awayLabel } from "@/lib/ride-disputes";

/** Litige d'une course terminée. `ask` : demande d'abord si la fin loin de l'arrivée prévue est normale. */
export default function RideDispute({ ride, ask = false }) {
  const meters = ride.fare?.endCheck?.meters;
  const [dispute, setDispute] = useState(undefined);
  const [open, setOpen] = useState(false);
  const [normal, setNormal] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let ignore = false;
    apiFetch(`/api/rides/${ride.id}/dispute`)
      .then(async (res) => { const data = await res.json(); if (!ignore) setDispute(res.ok ? data.dispute : null); })
      .catch(() => { if (!ignore) setDispute(null); });
    return () => { ignore = true; };
  }, [ride.id]);
  if (ride.status !== "completed" || dispute === undefined) return null;
  function start(first = "") {
    setReason(first); setDetails(""); setError(""); setOpen(true);
  }
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      const res = await apiFetch(`/api/rides/${ride.id}/dispute`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason, details }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Le litige n’a pas pu être ouvert. Réessayez.");
      setDispute(data.dispute); setSent(true);
    } catch (err) { setError(err.message || "Vérifiez votre connexion puis réessayez."); }
    finally { setBusy(false); }
  }
  return (
    <>
      {dispute ? (
        !ask && <p className="ride-dispute-state" role="status">{dispute.status === "resolved" ? "Litige clos." : "Litige en cours."} Les réponses sont dans Menu → Assistance.</p>
      ) : meters && !normal ? (
        <div className="ride-end-check" role="status">
          <strong>Course terminée au bon endroit ?</strong>
          <p>Elle a été terminée à {awayLabel(meters)} de l’arrivée prévue.</p>
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => setNormal(true)}>Oui, c’est normal</button>
            <button type="button" className="btn btn-primary" onClick={() => start("wrong_end")}>Non, ouvrir un litige</button>
          </div>
        </div>
      ) : (
        !ask && <button type="button" className="btn btn-secondary btn-full" onClick={() => start()}><MessageSquareWarning size={17} aria-hidden="true" /> Ouvrir un litige</button>
      )}
      <Modal portal keyboardSafe sheetOnMobile={false} open={open} onClose={() => { if (!busy) setOpen(false); }} closable={!busy} title="Ouvrir un litige">
        {sent ? (
          <div role="status">
            <p>Votre litige est ouvert. L’assistant automatique vous répond dans Menu → Assistance, et un responsable reprend si une décision est nécessaire.</p>
            <button type="button" className="btn btn-primary btn-full mt-4" onClick={() => setOpen(false)}>Fermer</button>
          </div>
        ) : (
          <form onSubmit={submit} className="driver-report-form">
            <fieldset disabled={busy} className="driver-report-reasons">
              <legend>Que s’est-il passé ?</legend>
              {DISPUTE_REASONS.map(([value, label]) => (
                <label key={value} className="driver-report-reason"><input type="radio" name="ride-dispute-reason" required value={value} checked={reason === value} onChange={() => setReason(value)} /><span>{label}</span></label>
              ))}
            </fieldset>
            <label className="small" htmlFor={`dispute-${ride.id}`}>{reason === "other" ? "Expliquez le problème (10 caractères minimum)" : "Expliquez le problème (facultatif)"}</label>
            <textarea id={`dispute-${ride.id}`} className="input" rows={3} maxLength={2000} value={details} onChange={(e) => setDetails(e.target.value)} disabled={busy} />
            {error && <p role="alert" className="small">{error}</p>}
            <button type="submit" className="btn btn-primary btn-full" disabled={busy || !reason || (reason === "other" && details.trim().length < 10)}>{busy ? "Envoi…" : "Envoyer le litige"}</button>
          </form>
        )}
      </Modal>
    </>
  );
}

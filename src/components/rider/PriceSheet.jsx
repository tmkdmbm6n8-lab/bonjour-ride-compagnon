import ErrorCard from "@/components/ui/ErrorCard";
import { useEffect, useState } from "react";
import { Banknote, CreditCard } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";

const CLASSES = [["economy", "Go", "Le trajet du quotidien"], ["comfort", "Comfort", "Plus d’espace, voiture récente"], ["pet", "Pet", "Avec votre animal"], ["xl", "XL", "Jusqu’à 8 passagers"]];

/** Prix par gamme, moyen de paiement et confirmation d'une réservation ou d'un trajet récurrent. */
export default function PriceSheet({ open, onClose, pickup, dropoff, summary, confirmLabel, onConfirm }) {
  const [estimates, setEstimates] = useState(null);
  const [vehicle, setVehicle] = useState("economy");
  const [payment, setPayment] = useState("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || !pickup || !dropoff) return undefined;
    let ignore = false;
    setEstimates(null); setError("");
    apiFetch("/api/rides/estimate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pickup: { lat: pickup.lat, lng: pickup.lng }, dropoff: { lat: dropoff.lat, lng: dropoff.lng } }) })
      .then(async (res) => { const data = await res.json(); if (!res.ok || !data.estimates) throw new Error(data.error || "Prix indisponible"); if (!ignore) setEstimates(data.estimates); })
      .catch((e) => { if (!ignore) setError(e.message || "Prix indisponible. Réessayez."); });
    return () => { ignore = true; };
  }, [open, pickup, dropoff]);
  async function confirm() {
    setBusy(true); setError("");
    try { await onConfirm({ vehicleType: vehicle, paymentMethod: payment, estimatedPrice: estimates[vehicle].total }); }
    catch (e) { setError(e.message || "Enregistrement impossible. Réessayez."); }
    finally { setBusy(false); }
  }
  return (
    <Modal portal open={open} onClose={() => { if (!busy) onClose(); }} title="Votre prix" maxWidth={480}>
      <div className="rp-modal">
        {summary && <p style={{ margin: "0 0 12px", color: "#a4a9b4", fontSize: 14.5 }}>{summary}</p>}
        {!estimates && !error && <p className="rp-empty">Calcul du prix…</p>}
        {estimates && <div className="rp-box">
          {CLASSES.filter(([type]) => estimates[type]).map(([type, name, text]) => (
            <button key={type} type="button" className="rp-row" aria-pressed={vehicle === type} onClick={() => setVehicle(type)}>
              <span className="rp-grow"><b>{name}</b><small>{text}</small></span>
              <b>{money(estimates[type].total)}</b>
              <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: "50%", border: vehicle === type ? "7px solid #fff" : "2px solid #55585f" }} />
            </button>
          ))}
        </div>}
        <div className="rp-seg" style={{ marginTop: 12 }}>
          <button type="button" aria-pressed={payment === "cash"} onClick={() => setPayment("cash")}><Banknote size={17} />Espèces</button>
          <button type="button" aria-pressed={payment === "card"} onClick={() => setPayment("card")}><CreditCard size={17} />Carte</button>
        </div>
        <small>Prix estimé aujourd’hui. {payment === "card" ? "Votre carte est vérifiée 10 minutes avant le départ." : "Vous payez le chauffeur à la fin de la course."}</small>
        {error && <ErrorCard text={error} />}
        <button type="button" className="rp-btn white" disabled={busy || !estimates} onClick={confirm}>{busy ? "Enregistrement…" : confirmLabel}</button>
      </div>
    </Modal>
  );
}

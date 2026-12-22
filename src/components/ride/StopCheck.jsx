import { useState } from "react";
import Modal from "@/components/ui/Modal";
import Link from "@/lib/archive-navigation";
import ReportDriverButton from "@/components/ride/ReportDriverButton";
import { apiFetch } from "@/lib/archive-fetch";
import { shareRideText } from "@/lib/ride-documents";

/** Voiture arrêtée depuis quelques minutes : « Tout va bien ? », avec les secours à portée de main. */
export default function StopCheck({ ride, role }) {
  const check = ride?.fare?.stopCheck;
  const [closed, setClosed] = useState("");
  // Demande d’aide envoyée : la fenêtre reste ouverte pendant le signalement.
  const [helping, setHelping] = useState("");
  const [note, setNote] = useState("");
  const answer = (value) => apiFetch(`/api/rides/${ride.id}/stop-check`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: check.id, answer: value }),
  }).catch(() => {});
  if (!check || closed === check.id || (check.answered && helping !== check.id)) return null;
  async function share() {
    const text = shareRideText(ride);
    try {
      if (navigator.share) await navigator.share({ title: "Mon trajet StrasDrive", text });
      else { await navigator.clipboard.writeText(text); setNote("Trajet copié. Envoyez-le à la personne de votre choix."); }
    } catch { /* Partage annulé. */ }
  }
  return (
    <Modal portal keyboardSafe sheetOnMobile={false} open onClose={() => setClosed(check.id)} title="Tout va bien ?">
      <div className="ride-stop-check">
        <p className="small">La voiture est arrêtée depuis quelques minutes. {role === "driver" ? "Le client" : "Le chauffeur"} ne verra pas votre réponse.</p>
        <button type="button" className="btn btn-primary btn-full" onClick={() => { void answer("ok"); setClosed(check.id); }}>Tout va bien</button>
        <a href="tel:112" className="btn btn-full is-danger">Appeler les secours · 112</a>
        <a href="tel:17" className="btn btn-full is-danger">Police ou gendarmerie · 17</a>
        <a href="sms:114" className="btn btn-secondary btn-full">Écrire au 114 par SMS</a>
        <button type="button" className="btn btn-secondary btn-full" onClick={share}>Partager mon trajet</button>
        <div onClickCapture={() => { if (helping !== check.id) { setHelping(check.id); void answer("help"); } }}>
          {role === "driver"
            ? <Link href={`/contact?topic=safety&ride=${encodeURIComponent(ride.id)}`} className="btn btn-secondary btn-full">Signaler un problème</Link>
            : <ReportDriverButton ride={ride} label="Signaler un problème" className="btn btn-secondary btn-full" />}
        </div>
        {note && <p role="status" className="small">{note}</p>}
      </div>
    </Modal>
  );
}

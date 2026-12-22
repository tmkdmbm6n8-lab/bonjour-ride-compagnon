import useSosSettings from "@/hooks/useSosSettings";
import { useState } from "react";
import { ShieldCheck, Share2 } from "lucide-react";
import Modal from "@/components/ui/Modal";
import Link from "@/lib/archive-navigation";
import { shareRideText } from "@/lib/ride-documents";

export default function RideSafety({ ride, label = "", className = "" }) {
  const [open, setOpen] = useState(false);
  const sos = useSosSettings(open);
  const [message, setMessage] = useState("");
  const [copyText, setCopyText] = useState("");
  async function share() {
    const text = shareRideText(ride);
    setMessage("");
    try {
      if (navigator.share) await navigator.share({ title: "Mon trajet StrasDrive", text });
      else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setMessage("Résumé copié. Envoyez-le à la personne de votre choix.");
      } else setCopyText(text);
    } catch (err) {
      if (err.name !== "AbortError") {
        setCopyText(text);
        setMessage("Vous pouvez copier le résumé ci-dessous.");
      }
    }
  }
  return (
    <>
      <button
        type="button"
        className={className || "btn ride-safety-button"}
        aria-label="Sécurité et assistance"
        title="Sécurité et assistance"
        onClick={() => {
          setMessage("");
          setCopyText("");
          setOpen(true);
        }}
      >
        <ShieldCheck size={label ? 19 : 22} strokeWidth={label ? 2 : 2.3} aria-hidden="true" />{label && <span>{label}</span>}
      </button>
      <Modal portal keyboardSafe sheetOnMobile={false} open={open} onClose={() => setOpen(false)} title="Sécurité et assistance">
        {sos.enabled && sos.silentMode && (
          <p className="small mb-4"><strong>Mode discret.</strong> StrasDrive n’avertit pas le chauffeur lorsque vous utilisez ces raccourcis d’urgence.</p>
        )}
        <p className="small mb-4">
          En cas de danger immédiat, appelez les secours. StrasDrive ne contacte pas les secours à
          votre place.
        </p>
        {sos.enabled && sos.call17 && (
          <a href="tel:17" className="btn btn-danger btn-full mb-3">Appeler la police ou la gendarmerie au 17</a>
        )}
        {sos.enabled && sos.call112 && <a href="tel:112" className="btn btn-danger btn-full mb-3">
          Appeler le 112
        </a>}
        {sos.enabled && sos.sms114 && <>
        <a href="sms:114" className="btn btn-secondary btn-full mb-3">
          Contacter le 114 par SMS
        </a>
        <p className="tiny muted mb-4">
          Le 114 est accessible par SMS si vous ne pouvez pas parler.
        </p>
        </>}
        <button type="button" className="btn btn-secondary btn-full mb-3" onClick={share}>
          <Share2 size={16} />
          Partager le résumé du trajet
        </button>
        <p className="tiny muted mb-3">
          Vous choisissez le destinataire. Le résumé contient les adresses et le véhicule, sans code
          PIN ni lien de suivi public.
        </p>
        <Link
          href={`/contact?topic=safety&ride=${encodeURIComponent(ride.id)}`}
          className="btn btn-ghost btn-full"
        >
          Signaler un problème de sécurité
        </Link>
        <Link
          href={`/contact?topic=ride_issue&ride=${encodeURIComponent(ride.id)}`}
          className="btn btn-ghost btn-full"
        >
          Contacter l’assistance pour cette course
        </Link>
        {message && (
          <p role="status" className="small mt-3">
            {message}
          </p>
        )}
        {copyText && (
          <textarea
            className="input mt-3"
            aria-label="Résumé du trajet à copier"
            readOnly
            rows={7}
            value={copyText}
          />
        )}
      </Modal>
    </>
  );
}

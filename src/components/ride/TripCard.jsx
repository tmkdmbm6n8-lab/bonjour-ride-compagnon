import { CircleMinus, Plus } from "lucide-react";
import CloseControl from "@/components/ui/CloseControl";

/** Départ, arrêts et arrivée, en haut de la carte pendant le choix du véhicule et la course. */
export default function TripCard({ pickup, stops = [], dropoff, onEdit, onAddStop, onRemoveStop, onClose, disabled }) {
  const line = (kind, text) => {
    const body = <><i className={kind} aria-hidden="true" /><span title={text}>{text}</span></>;
    return onEdit ? <button type="button" onClick={onEdit} disabled={disabled} aria-label={`Modifier : ${text}`}>{body}</button> : <p>{body}</p>;
  };
  return (
    <div className="rider-trip-card" aria-label="Itinéraire">
      <div>
        {line("from", pickup || "Départ")}
        {stops.map((stop, index) => (
          <p key={`${index}-${stop}`}>
            <i className="stop" aria-hidden="true" /><span title={stop}>{stop}</span>
            {onRemoveStop && <button type="button" className="is-remove" disabled={disabled} onClick={() => onRemoveStop(index)} aria-label={`Retirer l’arrêt ${stop}`}><CircleMinus size={18} /></button>}
          </p>
        ))}
        {line("to", dropoff || "Destination")}
        {onAddStop && <button type="button" className="is-add" onClick={onAddStop} disabled={disabled}><Plus size={13} aria-hidden="true" /><span>Ajouter un arrêt</span></button>}
      </div>
      {onClose && <CloseControl label="Fermer les tarifs" title="Fermer les tarifs" disabled={disabled} onClick={onClose} />}
    </div>
  );
}

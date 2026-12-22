import CloseControl from "@/components/ui/CloseControl";

/** Départ et arrivée, en haut de la carte pendant le choix du véhicule et la recherche. */
export default function TripCard({ pickup, dropoff, onEdit, onClose, disabled }) {
  const line = (kind, text) => {
    const body = <><i className={kind} aria-hidden="true" /><span title={text}>{text}</span></>;
    return onEdit ? <button type="button" onClick={onEdit} disabled={disabled} aria-label={`Modifier : ${text}`}>{body}</button> : <p>{body}</p>;
  };
  return (
    <div className="rider-trip-card" aria-label="Itinéraire">
      <div>{line("from", pickup || "Départ")}{line("to", dropoff || "Destination")}</div>
      {onClose && <CloseControl label="Fermer les tarifs" title="Fermer les tarifs" disabled={disabled} onClick={onClose} />}
    </div>
  );
}

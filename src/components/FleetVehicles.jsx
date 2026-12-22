import { useState } from "react";
import { Car } from "lucide-react";
import { usable, vehicleFacts, VEHICLE_STATUS } from "@/lib/vehicle-review";
import { vtcRefusals } from "@/lib/vtc-vehicle-rules";

/** Photos ajoutées par StrasDrive à la validation. */
export function VehiclePhotos({ vehicle }) {
  const photos = vehicle.status === "approved" ? vehicle.photos || [] : [];
  const [index, setIndex] = useState(0);
  const shown = photos[index] || photos[0];
  return <div className="fleet-photos">
    {shown ? <img src={shown} alt={vehicle.model || vehicle.plate} loading="lazy" /> : <div className="fleet-photo-empty"><Car size={40} aria-hidden="true" /><span className="small muted">Photos ajoutées à la validation</span></div>}
    {photos.length > 1 && <div className="fleet-thumbs">{photos.map((url, i) => <button type="button" key={url} aria-label={`Photo ${i + 1}`} aria-pressed={url === shown} onClick={() => setIndex(i)}><img src={url} alt="" loading="lazy" /></button>)}</div>}
  </div>;
}

export function VehicleStatus({ vehicle }) {
  if (!vehicle.status || vehicle.status === "approved") return null;
  return <p className="small fleet-warn" role="status">{VEHICLE_STATUS[vehicle.status]}{vehicle.status === "refused" ? ` : ${vehicle.reason}. Corrigez la plaque pour la renvoyer.` : ""}</p>;
}

/** Le gérant ne donne que la plaque : StrasDrive remplit la fiche et les photos à la validation. */
function PlateForm({ plate = "", busy, onSave, onCancel }) {
  const [value, setValue] = useState(plate);
  async function send(event) {
    event.preventDefault();
    if (await onSave({ plate: value }) && !plate) setValue("");
  }
  return <form className="flex-col gap-2 mt-3" onSubmit={send}>
    <label className="field">Immatriculation<input className="input" name="plate" required maxLength={20} placeholder="AB-123-CD" autoCapitalize="characters" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value.toUpperCase())} /></label>
    <p className="small muted">StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.</p>
    <div className="flex wrap gap-2"><button disabled={busy} className="btn btn-primary">Envoyer en vérification</button>{onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Annuler</button>}</div>
  </form>;
}

export default function FleetVehicles({ cars, drivers, busy, act, toolbar }) {
  const [editing, setEditing] = useState(null);
  return <>
    <details className="card card-pad"><summary>Ajouter un véhicule</summary><PlateForm busy={busy} onSave={(data) => act("vehicle", data)} /></details>
    {toolbar}
    {cars.map((v) => <article key={v.id} className="card card-pad fleet-vehicle">
      <VehiclePhotos vehicle={v} />
      <div className="flex-col gap-2">
        <strong>{v.model || v.plate}</strong>
        <p>{v.model && `${v.plate} · `}{drivers.find((d) => d.id === v.driver)?.name || (usable(v) ? "Disponible" : "Pas encore disponible")}</p>
        <VehicleStatus vehicle={v} />
        {vehicleFacts(v.specs) && <p className="small muted">{vehicleFacts(v.specs)}</p>}
        {usable(v) && v.specs?.energy && vtcRefusals(v.specs).length > 0 && <p className="small fleet-warn">N’est plus conforme : {vtcRefusals(v.specs).join(" ; ")}</p>}
        {editing === v.id
          ? <PlateForm plate={v.plate} busy={busy} onCancel={() => setEditing(null)} onSave={async (data) => { const ok = await act("vehicle_update", { ...data, id: v.id }); if (ok) setEditing(null); return ok; }} />
          : <div className="flex wrap gap-2">
            {!v.taken && <button className="btn btn-secondary" disabled={busy} onClick={() => setEditing(v.id)}>Changer la plaque</button>}
            {v.taken
              ? <button className="btn btn-secondary" disabled={busy} onClick={() => act("release", { id: v.id, driver: v.driver })}>Libérer le véhicule</button>
              : <button className="btn btn-secondary fleet-warn" disabled={busy} onClick={() => { if (window.confirm(`Supprimer le véhicule ${v.plate} ?`)) act("vehicle_delete", { id: v.id }); }}>Supprimer</button>}
          </div>}
      </div>
    </article>)}
    {!cars.length && <p>Aucun véhicule correspondant.</p>}
  </>;
}

import { useRef, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { Car } from "lucide-react";
import { usable, VEHICLE_STATUS } from "@/lib/vehicle-review";
import { ENERGIES, VEHICLE_COLORS, vtcRefusals } from "@/lib/vtc-vehicle-rules";

const EXEMPT = ["Hybride", "Hybride rechargeable", "Électrique"];

/** Photos ajoutées par StrasDrive à la validation. */
export function VehiclePhotos({ vehicle }) {
  const photos = vehicle.status === "approved" ? vehicle.photos || [] : [];
  const [index, setIndex] = useState(0);
  const shown = photos[index] || photos[0];
  return <div className="fleet-photos">
    {shown ? <img src={shown} alt={vehicle.model} loading="lazy" /> : <div className="fleet-photo-empty"><Car size={40} aria-hidden="true" /><span className="small muted">Photos ajoutées à la validation</span></div>}
    {photos.length > 1 && <div className="fleet-thumbs">{photos.map((url, i) => <button type="button" key={url} aria-label={`Photo ${i + 1}`} aria-pressed={url === shown} onClick={() => setIndex(i)}><img src={url} alt="" loading="lazy" /></button>)}</div>}
  </div>;
}

export function VehicleStatus({ vehicle }) {
  if (!vehicle.status || vehicle.status === "approved") return null;
  return <p className="small fleet-warn" role="status">{VEHICLE_STATUS[vehicle.status]}{vehicle.status === "refused" ? ` : ${vehicle.reason}. Modifiez la fiche pour la renvoyer.` : ""}</p>;
}

const FULL_PLATE = /^[A-Z]{2}\d{3}[A-Z]{2}$/;
const cleanPlate = (v) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
const EMPTY = { plate: "", model: "", energy: "", firstRegistration: "", seats: "", color: "Noir", doors: "", length: "", width: "", power: "" };

/** Ajout ou modification : la plaque remplit la fiche, puis les normes VTC sont vérifiées ici et de nouveau par le serveur. */
function VehicleForm({ vehicle, busy, onSave, onCancel }) {
  const [f, setF] = useState(() => {
    const saved = Object.fromEntries(Object.entries(vehicle?.specs || {}).map(([k, v]) => [k, v ?? ""]));
    return { ...EMPTY, ...saved, model: vehicle?.model || "", plate: vehicle?.plate || "" };
  });
  const [refusals, setRefusals] = useState([]);
  const [search, setSearch] = useState("");
  const asked = useRef(cleanPlate(vehicle?.plate || ""));
  const exempt = EXEMPT.includes(f.energy);
  async function lookup(plate) {
    asked.current = plate;
    setSearch("Recherche du véhicule…");
    try {
      const response = await apiFetch("/api/fleet", { method: "POST", body: JSON.stringify({ action: "plate", payload: { plate } }) });
      const found = await response.json();
      if (asked.current !== plate) return;
      if (!response.ok) throw new Error(found.error);
      setF((old) => ({ ...old, ...Object.fromEntries(Object.entries(found).filter(([, v]) => v)) }));
      setSearch("Fiche remplie avec la plaque. Vérifiez-la, puis enregistrez.");
    } catch (e) { if (asked.current === plate) setSearch(e.message || "Recherche indisponible : remplissez la fiche à la main."); }
  }
  function change(name, value) {
    setF((old) => ({ ...old, [name]: value }));
    if (name !== "plate") return;
    const plate = cleanPlate(value);
    if (FULL_PLATE.test(plate) && plate !== asked.current) void lookup(plate);
  }
  async function send(event) {
    event.preventDefault();
    const problems = vtcRefusals(f);
    setRefusals(problems);
    if (problems.length) return;
    if (await onSave(f) && !vehicle) { setF(EMPTY); setSearch(""); asked.current = ""; }
  }
  const input = (name, label, props) => <label className="field">{label}<input className="input" name={name} aria-label={label} value={f[name]} onChange={(e) => change(name, e.target.value)} {...props} /></label>;
  return <form className="flex-col gap-2 mt-3" onSubmit={send}>
    {input("plate", "Immatriculation", { required: true, maxLength: 15, placeholder: "AB-123-CD", autoCapitalize: "characters", autoComplete: "off" })}
    {search && <p role="status" className="small muted">{search}</p>}
    <div className="fleet-tools">
      {input("model", "Marque et modèle", { required: true, maxLength: 100, placeholder: "Mercedes Classe E" })}
      <label className="field">Énergie<select className="input" name="energy" required value={f.energy} onChange={(e) => change("energy", e.target.value)}><option value="">Choisir</option>{ENERGIES.map((x) => <option key={x}>{x}</option>)}</select></label>
      {input("firstRegistration", "1re immatriculation", { type: "date", required: true })}
      {input("seats", "Places (conducteur compris)", { type: "number", required: true, min: 1, max: 60 })}
      <label className="field">Couleur<select className="input" name="color" value={f.color} onChange={(e) => change("color", e.target.value)}>{VEHICLE_COLORS.map((x) => <option key={x}>{x}</option>)}</select></label>
      {f.energy && !exempt && <>
        {input("doors", "Portes", { type: "number", required: true, min: 1, max: 9 })}
        {input("length", "Longueur (m)", { type: "number", required: true, step: "0.001", min: 1, max: 20, placeholder: "4,93" })}
        {input("width", "Largeur (m)", { type: "number", required: true, step: "0.001", min: 1, max: 4, placeholder: "1,85" })}
        {input("power", "Puissance (kW, case P.2)", { type: "number", required: true, min: 1, max: 2000, placeholder: "143" })}
      </>}
    </div>
    <p className="small muted">Un véhicule hors normes VTC est refusé. Les autres sont vérifiés par StrasDrive avant de pouvoir rouler.</p>
    {refusals.length > 0 && <div role="alert" className="fleet-warn"><strong>Véhicule refusé</strong><ul>{refusals.map((r) => <li key={r}>{r}</li>)}</ul></div>}
    <div className="flex wrap gap-2"><button disabled={busy} className="btn btn-primary">Envoyer en vérification</button>{onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Annuler</button>}</div>
  </form>;
}

export default function FleetVehicles({ cars, drivers, busy, act, toolbar }) {
  const [editing, setEditing] = useState(null);
  return <>
    <details className="card card-pad"><summary>Ajouter un véhicule</summary><VehicleForm busy={busy} onSave={(data) => act("vehicle", data)} /></details>
    {toolbar}
    {cars.map((v) => <article key={v.id} className="card card-pad fleet-vehicle">
      <VehiclePhotos vehicle={v} />
      <div className="flex-col gap-2">
        <strong>{v.model}</strong>
        <p>{v.plate} · {drivers.find((d) => d.id === v.driver)?.name || (usable(v) ? "Disponible" : "Pas encore disponible")}</p>
        <VehicleStatus vehicle={v} />
        {v.specs?.energy
          ? <p className="small muted">{[v.specs.energy, v.specs.seats && `${v.specs.seats} places`, v.specs.firstRegistration && `depuis le ${new Date(v.specs.firstRegistration).toLocaleDateString("fr-FR", { timeZone: "UTC" })}`].filter(Boolean).join(" · ")}</p>
          : <p className="small fleet-warn">Caractéristiques à compléter</p>}
        {v.specs?.energy && vtcRefusals(v.specs).length > 0 && <p className="small fleet-warn">N’est plus conforme : {vtcRefusals(v.specs).join(" ; ")}</p>}
        {editing === v.id
          ? <VehicleForm vehicle={v} busy={busy} onCancel={() => setEditing(null)} onSave={async (data) => { const ok = await act("vehicle_update", { ...data, id: v.id }); if (ok) setEditing(null); return ok; }} />
          : <div className="flex wrap gap-2">
            {!v.taken && <button className="btn btn-secondary" disabled={busy} onClick={() => setEditing(v.id)}>Modifier</button>}
            {v.taken
              ? <button className="btn btn-secondary" disabled={busy} onClick={() => act("release", { id: v.id, driver: v.driver })}>Libérer le véhicule</button>
              : <button className="btn btn-secondary fleet-warn" disabled={busy} onClick={() => { if (window.confirm(`Supprimer ${v.model} (${v.plate}) ?`)) act("vehicle_delete", { id: v.id }); }}>Supprimer</button>}
          </div>}
      </div>
    </article>)}
    {!cars.length && <p>Aucun véhicule correspondant.</p>}
  </>;
}

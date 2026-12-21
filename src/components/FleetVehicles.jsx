import { useRef, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { ENERGIES, VEHICLE_COLORS, vtcRefusals } from "@/lib/vtc-vehicle-rules";

const EXEMPT = ["Hybride", "Hybride rechargeable", "Électrique"];

export function Vehicle3D({ model, color, year, height = 190 }) {
  const query = new URLSearchParams({ model: model || "", color: color || "Noir", ...(year ? { year } : {}) });
  return <iframe title={`Vue 3D : ${model}`} src={`/vehicle-3d.html?${query}`} loading="lazy" style={{ width: "100%", height, border: 0, background: "transparent", colorScheme: "normal" }} />;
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
  const [preview, setPreview] = useState("");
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
      setPreview(found.model || "");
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
    if (await onSave(f) && !vehicle) { setF(EMPTY); setSearch(""); setPreview(""); asked.current = ""; }
  }
  const input = (name, label, props) => <label className="field">{label}<input className="input" name={name} aria-label={label} value={f[name]} onChange={(e) => change(name, e.target.value)} {...props} /></label>;
  return <form className="flex-col gap-2 mt-3" onSubmit={send}>
    {input("plate", "Immatriculation", { required: true, maxLength: 15, placeholder: "AB-123-CD", autoCapitalize: "characters", autoComplete: "off" })}
    {search && <p role="status" className="small muted">{search}</p>}
    {preview && <Vehicle3D model={preview} color={f.color} year={f.firstRegistration?.slice(0, 4)} height={220} />}
    <div className="fleet-tools">
      {input("model", "Marque et modèle", { required: true, maxLength: 100, placeholder: "Mercedes Classe E", onBlur: () => { if (!vehicle) setPreview(f.model.trim()); } })}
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
    <p className="small muted">Un véhicule qui ne respecte pas les normes VTC est refusé.</p>
    {refusals.length > 0 && <div role="alert" className="fleet-warn"><strong>Véhicule refusé</strong><ul>{refusals.map((r) => <li key={r}>{r}</li>)}</ul></div>}
    <div className="flex wrap gap-2"><button disabled={busy} className="btn btn-primary">Enregistrer</button>{onCancel && <button type="button" className="btn btn-secondary" onClick={onCancel}>Annuler</button>}</div>
  </form>;
}

export default function FleetVehicles({ cars, drivers, busy, act, toolbar }) {
  const [editing, setEditing] = useState(null);
  return <>
    <details className="card card-pad"><summary>Ajouter un véhicule</summary><VehicleForm busy={busy} onSave={(data) => act("vehicle", data)} /></details>
    {toolbar}
    {cars.map((v) => <article key={v.id} className="card card-pad fleet-vehicle">
      <Vehicle3D model={v.model} color={v.specs?.color} year={v.specs?.firstRegistration?.slice(0, 4)} />
      <div className="flex-col gap-2">
        <strong>{v.model}</strong>
        <p>{v.plate} · {drivers.find((d) => d.id === v.driver)?.name || "Disponible"}</p>
        {v.specs?.energy
          ? <p className="small muted">{[v.specs.energy, v.specs.seats && `${v.specs.seats} places`, v.specs.firstRegistration && `depuis le ${new Date(v.specs.firstRegistration).toLocaleDateString("fr-FR", { timeZone: "UTC" })}`].filter(Boolean).join(" · ")}</p>
          : <p className="small fleet-warn">Caractéristiques à compléter</p>}
        {v.specs?.energy && vtcRefusals(v.specs).length > 0 && <p className="small fleet-warn">N’est plus conforme : {vtcRefusals(v.specs).join(" ; ")}</p>}
        {editing === v.id
          ? <VehicleForm vehicle={v} busy={busy} onCancel={() => setEditing(null)} onSave={async (data) => { const ok = await act("vehicle_update", { ...data, id: v.id }); if (ok) setEditing(null); return ok; }} />
          : <div className="flex wrap gap-2">
            <button className="btn btn-secondary" disabled={busy} onClick={() => setEditing(v.id)}>Modifier</button>
            {v.taken
              ? <button className="btn btn-secondary" disabled={busy} onClick={() => act("release", { id: v.id, driver: v.driver })}>Libérer le véhicule</button>
              : <button className="btn btn-secondary fleet-warn" disabled={busy} onClick={() => { if (window.confirm(`Supprimer ${v.model} (${v.plate}) ?`)) act("vehicle_delete", { id: v.id }); }}>Supprimer</button>}
          </div>}
      </div>
    </article>)}
    {!cars.length && <p>Aucun véhicule correspondant.</p>}
  </>;
}

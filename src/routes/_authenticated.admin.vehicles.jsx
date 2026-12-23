import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { CarFront, CircleCheck, CircleX, Hourglass } from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import AdminPage from "@/components/admin/AdminPage";
import { VehiclePhotos } from "@/components/FleetVehicles";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { supabase } from "@/integrations/supabase/client";
import { Loading } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { ENERGIES, VEHICLE_COLORS, vtcRefusals } from "@/lib/vtc-vehicle-rules";
import { MAX_VEHICLE_PHOTOS, vehicleFacts, VEHICLE_PHOTOS_BUCKET } from "@/lib/vehicle-review";
import "@/styles/fleet-desk.css";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "—");

async function call(body) {
  const res = await fetch("/api/admin/vehicles", body ? { method: "POST", body: JSON.stringify(body) } : {});
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Action impossible");
  return result;
}

/** Photo réduite à 1 600 px en JPEG : rapide à afficher, et sans la position GPS du téléphone. */
async function toJpeg(file) {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => { throw new Error(`Photo illisible : ${file.name}`); });
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale); canvas.height = Math.round(image.height * scale);
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  if (!blob) throw new Error(`Photo illisible : ${file.name}`);
  return blob;
}

const EXEMPT = ["Hybride", "Hybride rechargeable", "Électrique"];
const EMPTY = { energy: "", firstRegistration: "", seats: "", color: "Noir", doors: "", length: "", width: "", power: "" };

/** Fiche remplie et photos choisies, puis validation : les photos partent au moment de valider. */
function Review({ vehicle, onDone, onCancel }) {
  const toast = useToast();
  const [photos, setPhotos] = useState(() => vehicle.photos.map((url) => ({ url })));
  const [reason, setReason] = useState(null);
  const [busy, setBusy] = useState("");
  const local = useRef([]);
  useEffect(() => () => local.current.forEach((url) => URL.revokeObjectURL(url)), []);
  const pending = vehicle.status === "pending";
  const [f, setF] = useState(() => ({ ...EMPTY, ...Object.fromEntries(Object.entries(vehicle.specs || {}).map(([k, v]) => [k, v ?? ""])), model: vehicle.model }));
  const complete = f.model.trim() && f.energy && f.firstRegistration && f.seats && (EXEMPT.includes(f.energy) || (f.doors && f.length && f.width && f.power));
  const problems = complete ? vtcRefusals(f) : [];
  const input = (name, label, props) => <label className="field">{label}<input className="input" name={name} value={f[name]} onChange={(e) => setF((old) => ({ ...old, [name]: e.target.value }))} {...props} /></label>;
  const select = (name, label, options) => <label className="field">{label}<select className="input" name={name} value={f[name]} onChange={(e) => setF((old) => ({ ...old, [name]: e.target.value }))}>{options}</select></label>;

  async function run(label, job) {
    setBusy(label);
    try { onDone(await job()); } catch (e) { toast(e.message, "error", 6000); setBusy(""); }
  }
  async function add(event) {
    const files = [...event.target.files];
    event.target.value = "";
    if (photos.length + files.length > MAX_VEHICLE_PHOTOS) return toast(`${MAX_VEHICLE_PHOTOS} photos au maximum`, "error");
    setBusy("Préparation des photos…");
    try {
      const ready = [];
      for (const file of files) { const blob = await toJpeg(file), url = URL.createObjectURL(blob); local.current.push(url); ready.push({ url, blob }); }
      setPhotos((old) => [...old, ...ready]);
    } catch (e) { toast(e.message, "error"); }
    setBusy("");
  }
  const approve = () => run("Envoi des photos…", async () => {
    const fresh = photos.filter((p) => p.blob && !p.path);
    if (fresh.length) {
      const { uploads } = await call({ action: "upload", kind: vehicle.kind, id: vehicle.id, count: fresh.length });
      const store = supabase.storage.from(VEHICLE_PHOTOS_BUCKET);
      await Promise.all(fresh.map(async (p, i) => {
        const { error } = await store.uploadToSignedUrl(uploads[i].path, uploads[i].token, p.blob, { contentType: "image/jpeg", cacheControl: "31536000" });
        if (error) throw new Error("Envoi des photos impossible, réessayez");
        p.path = uploads[i].path;
      }));
    }
    const result = await call({ action: "approve", kind: vehicle.kind, id: vehicle.id, submittedAt: vehicle.submitted_at, vehicle: f, photos: photos.map((p) => p.path || p.url) });
    toast(pending ? "Véhicule validé" : "Fiche enregistrée", "success");
    return result;
  });
  const refuse = (event) => {
    event.preventDefault();
    run("Refus…", async () => { const r = await call({ action: "refuse", kind: vehicle.kind, id: vehicle.id, submittedAt: vehicle.submitted_at, reason }); toast("Véhicule refusé", "success"); return r; });
  };

  return <div className="flex-col gap-3">
    <div className="fleet-tools">
      {input("model", "Marque et modèle", { maxLength: 100, placeholder: "Mercedes Classe E" })}
      {select("energy", "Énergie", <><option value="">Choisir</option>{ENERGIES.map((x) => <option key={x}>{x}</option>)}</>)}
      {input("firstRegistration", "1re immatriculation", { type: "date" })}
      {input("seats", "Places (conducteur compris)", { type: "number", min: 1, max: 60 })}
      {select("color", "Couleur", VEHICLE_COLORS.map((x) => <option key={x}>{x}</option>))}
      {f.energy && !EXEMPT.includes(f.energy) && <>
        {input("doors", "Portes", { type: "number", min: 1, max: 9 })}
        {input("length", "Longueur (m)", { type: "number", step: "0.001", placeholder: "4,93" })}
        {input("width", "Largeur (m)", { type: "number", step: "0.001", placeholder: "1,85" })}
        {input("power", "Puissance (kW, case P.2)", { type: "number", placeholder: "143" })}
      </>}
    </div>
    {problems.length > 0 && <p role="alert" className="fleet-warn">Hors normes VTC : {problems.join(" ; ")}.</p>}
    {vehicle.files?.length > 0 && <div className="flex wrap gap-2"><strong className="small">Envoyé par le chauffeur</strong>{vehicle.files.map((file) => <a key={file.url} className="btn btn-secondary btn-sm" href={file.url} target="_blank" rel="noreferrer">{file.label}</a>)}</div>}
    <div className="review-photos">
      {photos.map((p, i) => <div className="review-photo" key={p.url}><img src={p.url} alt={`Photo ${i + 1}`} /><button type="button" aria-label={`Retirer la photo ${i + 1}`} disabled={!!busy} onClick={() => setPhotos((old) => old.filter((x) => x !== p))}>×</button></div>)}
    </div>
    <label className="field">Photos du véhicule ({photos.length}/{MAX_VEHICLE_PHOTOS}) — la première est la photo principale
      <input className="input" type="file" accept="image/*" multiple disabled={!!busy || photos.length >= MAX_VEHICLE_PHOTOS} onChange={add} />
    </label>
    {busy && <p role="status" className="small muted">{busy}</p>}
    <div className="flex wrap gap-2">
      <button className="btn btn-primary" disabled={!!busy || !photos.length || !complete || problems.length > 0} onClick={approve}>{pending ? "Valider le véhicule" : "Enregistrer"}</button>
      {pending && reason === null && <button className="btn btn-secondary fleet-warn" disabled={!!busy} onClick={() => setReason(problems.length ? `Hors normes VTC : ${problems.join(" ; ")}.` : "")}>Refuser</button>}
      {onCancel && <button className="btn btn-secondary" disabled={!!busy} onClick={onCancel}>Annuler</button>}
    </div>
    {reason !== null && <form className="flex-col gap-2" onSubmit={refuse}>
      <label className="field">Motif du refus, envoyé à la flotte ou au chauffeur<textarea className="input" required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
      <div className="flex wrap gap-2"><button className="btn btn-secondary fleet-warn" disabled={!!busy}>Confirmer le refus</button><button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => setReason(null)}>Annuler</button></div>
    </form>}
  </div>;
}

function VehicleCard({ vehicle: v, onDone }) {
  const [open, setOpen] = useState(false);
  return <article className="card card-pad flex-col gap-3">
    <div><strong>{v.plate}{v.model && ` · ${v.model}`}</strong><p className="small muted">{v.owner} · envoyé le {day(v.submitted_at)}{v.inUse && " · un chauffeur l’utilise"}</p></div>
    {v.status !== "pending" && vehicleFacts(v.specs) && <p className="small">{vehicleFacts(v.specs)}</p>}
    {v.status === "pending" && <div><a className="btn btn-secondary" href="https://immatriculation-auto.info/" target="_blank" rel="noreferrer" onClick={() => { void navigator.clipboard?.writeText(v.plate).catch(() => {}); }}>Copier la plaque et ouvrir la recherche</a></div>}
    {v.status === "refused" && <p className="small fleet-warn">Motif : {v.reason}</p>}
    {v.status === "pending" ? <Review vehicle={v} onDone={onDone} />
      : v.status === "approved" && (open ? <Review vehicle={v} onDone={(r) => { setOpen(false); onDone(r); }} onCancel={() => setOpen(false)} />
        : <><VehiclePhotos vehicle={v} /><div><button className="btn btn-secondary" onClick={() => setOpen(true)}>Modifier la fiche ou les photos</button></div></>)}
  </article>;
}

function VehiclesPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [tab, setTab] = useState("pending");
  const load = useCallback(() => call().then(setData).catch((e) => { toast(e.message, "error"); setData((d) => d || { ready: false, vehicles: [] }); }), [toast]);
  useEffect(() => { void load(); }, [load]);
  const of = (status) => (data?.vehicles || []).filter((v) => v.status === status);
  const kpi = (status, label, icon, tone) => ({ label, value: of(status).length, icon, tone, hint: tab === status ? "Affichés" : "Afficher", onClick: () => setTab(status) });
  const list = of(tab);
  return <AdminLayout>
    <AdminPage accent="#22d3ee" eyebrow="ACTIVITÉ" icon={CarFront} title="Véhicules à valider"
      subtitle="Les plaques envoyées par les flottes et les chauffeurs arrivent ici. Remplissez la fiche, ajoutez les photos, puis validez."
      actions={<button className="btn btn-secondary" onClick={load}>Actualiser</button>}
      kpis={data && [kpi("pending", "En attente", Hourglass, "amber"), kpi("approved", "Validés", CircleCheck, "green"), kpi("refused", "Refusés", CircleX, "violet")]}>
      {!data ? <Loading /> : <div className="flex-col gap-4">
        {!data.ready && <p role="alert" className="input-error-msg">La validation des véhicules n’est pas encore activée dans la base de données.</p>}
        {data.ready && !list.length && <p className="muted">{tab === "pending" ? "Aucun véhicule en attente." : "Aucun véhicule."}</p>}
        {list.map((v) => <VehicleCard key={`${v.kind}-${v.id}-${v.status}-${v.submitted_at}`} vehicle={v} onDone={setData} />)}
      </div>}
    </AdminPage>
  </AdminLayout>;
}

export const Route = createFileRoute("/_authenticated/admin/vehicles")({ component: VehiclesPage });

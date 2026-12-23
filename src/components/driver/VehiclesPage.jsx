import { useEffect, useRef, useState } from "react";
import { Camera, Check, ChevronRight, FileText, Plus, Umbrella, Wrench } from "lucide-react";
import CarDrawing from "@/components/driver/CarDrawing";
import PageHead from "@/components/driver/PageHead";
import Modal from "@/components/ui/Modal";
import { supabase } from "@/integrations/supabase/client";
import { apiFetch } from "@/lib/archive-fetch";
import { DOCUMENTS_BUCKET, MAX_DOCUMENT_BYTES } from "@/lib/vtc-documents";
import { parisDay, shiftDay } from "@/lib/vtc-dates";
import { plateOf } from "@/lib/vehicle-review";

async function call(body) {
  const res = await apiFetch("/api/drivers/me/vehicle", body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible");
  return data;
}
export const nameOf = (car) => `${car.make || ""} ${car.model || ""}`.trim() || car.plate;
export const plateText = (value) => { const plate = plateOf(value); return /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(plate) ? `${plate.slice(0, 2)}-${plate.slice(2, 5)}-${plate.slice(5)}` : plate; };

/** La vraie photo ajoutée par StrasDrive, sinon le dessin à la couleur de la voiture. */
export function CarPicture({ photo, color, small }) {
  return <span className={small ? "vh-mini" : "vh-photo"}>{photo ? <img src={photo} alt="" loading="lazy" /> : <CarDrawing color={color} />}</span>;
}

function Until({ icon: Icon, label, date }) {
  const today = parisDay(), tone = !date ? "" : date < today ? "rp-bad" : date <= shiftDay(today, 30) ? "rp-warn" : "rp-ok";
  const text = !date ? "À ajouter" : date < today ? "Expiré" : `jusqu’au ${new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))}`;
  return <div className="rp-row gd-row"><Icon size={19} /><b className="rp-grow">{label}</b><small className={tone}>{text}</small></div>;
}

export default function VehiclesPage() {
  const [state, setState] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [adding, setAdding] = useState(false), [open, setOpen] = useState(null);
  const load = () => call().then((data) => { setState(data); setError(""); }).catch((e) => setError(e.message));
  useEffect(() => { void load(); }, []);
  async function act(body) {
    setBusy(true); setError("");
    try { setState(await call(body)); setOpen(null); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  if (adding) return <AddVehicle onBack={() => setAdding(false)} onSent={(next) => { setState(next); setAdding(false); }} />;
  const car = state?.current, request = state?.request, others = state?.others || [];
  const waiting = request?.status === "pending", refused = request?.status === "refused";
  return <main className="rp drv-rp">
    <PageHead title="Véhicules" />
    {error && <p role="alert" className="rp-bad">{error}</p>}
    {!state && !error && <p className="rp-note" role="status">Chargement…</p>}
    {car && <button type="button" className="rp-card vh-main" onClick={() => setOpen({ car, current: true })}>
      <span className="vh-top"><CarPicture photo={car.photo} color={car.color} /><em>Vous roulez avec</em></span>
      <span className="vh-name"><b>{nameOf(car)}</b><i>{plateText(car.plate)}</i></span>
      <small>{[car.color, car.year].filter(Boolean).join(" · ")}</small>
      <Until icon={Wrench} label="Contrôle technique" date={state.dates?.inspection} />
      <Until icon={Umbrella} label="Assurance" date={state.dates?.insurance} />
    </button>}
    {state && !car && !waiting && <div className="vh-none"><CarPicture /><h2>Ajoutez votre voiture</h2><p>Donnez la plaque, l’équipe remplit la fiche.</p></div>}
    {(others.length > 0 || waiting || refused) && <>
      <h2 className="rp-title">Vos autres véhicules</h2>
      <div className="rp-box">
        {others.map((item) => <div className="rp-row" key={item.plate}><button type="button" className="vh-open" onClick={() => setOpen({ car: item })}><CarPicture photo={item.photo} color={item.color} small /><span className="rp-grow"><b>{nameOf(item)}</b><small>{plateText(item.plate)}</small></span></button><button type="button" className="rp-btn po-ask" disabled={busy} onClick={() => act({ action: "choose", plate: item.plate })}>Choisir</button></div>)}
        {(waiting || refused) && <button type="button" className="rp-row" onClick={() => setOpen({ request })}><CarPicture small /><span className="rp-grow"><b>{plateText(request.plate)}</b><small className={refused ? "rp-bad" : ""}>{refused ? `Refusé : ${request.reason}` : "En vérification"}</small></span><ChevronRight size={18} /></button>}
      </div>
    </>}
    {state && <button type="button" className="rp-btn white" onClick={() => setAdding(true)}><Plus size={18} />Ajouter un véhicule</button>}
    <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.request ? plateText(open.request.plate) : open ? nameOf(open.car) : ""} portal>{open && <div className="rp-modal">
      {open.request ? <><p>{open.request.status === "refused" ? `Refusé : ${open.request.reason}` : "L’équipe vérifie la voiture. Vous êtes prévenu dès que c’est fait."}</p>
        <button type="button" className="rp-btn white" onClick={() => { setOpen(null); setAdding(true); }}>Corriger la plaque</button><button type="button" className="rp-btn danger" disabled={busy} onClick={() => act({ action: "cancel" })}>Supprimer la demande</button></>
        : <><CarPicture photo={open.car.photo} color={open.car.color} /><p className="gd-note">{[plateText(open.car.plate), open.car.color, open.car.year].filter(Boolean).join(" · ")}</p>
          {!open.current && <button type="button" className="rp-btn white" disabled={busy} onClick={() => act({ action: "choose", plate: open.car.plate })}>Rouler avec</button>}
          <button type="button" className="rp-btn" onClick={() => { setOpen(null); setAdding(true); }}>La plaque a changé</button>
          {open.current ? <p className="gd-note">Pour supprimer cette voiture, choisissez-en d’abord une autre.</p> : <button type="button" className="rp-btn danger" disabled={busy} onClick={() => act({ action: "remove", plate: open.car.plate })}>Supprimer</button>}</>}
      {error && <p role="alert" className="rp-bad">{error}</p>}
    </div>}</Modal>
  </main>;
}

const EXTRAS = [["photo", "Ajouter des photos", Camera, true], ["cartegrise", "Ajouter la carte grise", FileText, false], ["assurance", "Ajouter l’assurance", Umbrella, false]];

function AddVehicle({ onBack, onSent }) {
  const [plate, setPlate] = useState(""), [files, setFiles] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const inputs = useRef({});
  async function send(event) {
    event.preventDefault();
    setBusy(true); setError("");
    const uploaded = [];
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const store = supabase.storage.from(DOCUMENTS_BUCKET);
      let n = 0;
      for (const [kind, list] of Object.entries(files)) for (const file of list) {
        if (file.size > MAX_DOCUMENT_BYTES) throw new Error("Fichier trop lourd (10 Mo maximum)");
        const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
        if (!ext) throw new Error("Choisissez un PDF ou une photo.");
        const path = `${user.id}/vehicule-${plateOf(plate)}-${kind}-${Date.now()}${n++}.${ext}`;
        const sent = await store.upload(path, file, { contentType: file.type });
        if (sent.error) throw new Error("Envoi du fichier impossible");
        uploaded.push(path);
      }
      onSent(await call({ plate, files: uploaded }));
    } catch (e) {
      setError(e.message);
      if (uploaded.length) await supabase.storage.from(DOCUMENTS_BUCKET).remove(uploaded);
    } finally { setBusy(false); }
  }
  return <main className="rp drv-rp"><PageHead title="Ajouter" onBack={onBack} /><form onSubmit={send}>
    <CarPicture />
    <h2 className="rp-title">Plaque d’immatriculation</h2>
    <label className="vh-plate"><i>F</i><input value={plate} onChange={(e) => setPlate(e.target.value.toUpperCase())} placeholder="AB-123-CD" aria-label="Plaque d’immatriculation" maxLength={14} autoCapitalize="characters" autoComplete="off" required /><i /></label>
    <p className="rp-note">Notre équipe vérifie la voiture, puis remplit sa fiche. Vous continuez à rouler avec l’actuelle.</p>
    <div className="rp-box">{EXTRAS.map(([kind, label, Icon, many]) => { const count = files[kind]?.length || 0; return <button type="button" className="rp-row gd-row" key={kind} onClick={() => inputs.current[kind]?.click()}>
      <Icon size={20} /><b className="rp-grow">{label}</b>{count > 0 && <small className="rp-ok">{many ? count : ""} <Check size={16} style={{ verticalAlign: "-3px" }} /></small>}<ChevronRight size={18} />
      <input ref={(node) => { inputs.current[kind] = node; }} type="file" hidden multiple={many} accept={many ? "image/jpeg,image/png,image/webp" : "application/pdf,image/jpeg,image/png,image/webp"} onClick={(e) => e.stopPropagation()} onChange={(e) => setFiles({ ...files, [kind]: [...e.target.files].slice(0, 6) })} /></button>; })}</div>
    {error && <p role="alert" className="rp-bad">{error}</p>}
    <button className="rp-btn white" disabled={busy || plateOf(plate).length < 2}>{busy ? "Envoi…" : "Envoyer"}</button>
  </form></main>;
}

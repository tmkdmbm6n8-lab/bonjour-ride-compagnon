import { useCallback, useEffect, useRef, useState } from "react";
import { Car, ChevronRight, FileText, Folder, LogOut, Mail, MapPin, Phone, Plus, Route } from "lucide-react";
import Link from "@/lib/archive-navigation";
import Modal from "@/components/ui/Modal";
import PageHead from "@/components/driver/PageHead";
import { CarPicture, plateText } from "@/components/driver/VehiclesPage";
import { DOC_ICONS } from "@/components/driver/DocumentsCard";
import { supabase } from "@/integrations/supabase/client";
import { apiFetch } from "@/lib/archive-fetch";
import { usable } from "@/lib/vehicle-review";
import { DOCUMENTS_BUCKET, MAX_DOCUMENT_BYTES } from "@/lib/vtc-documents";

const STATES = { approved: ["Validé", "#3fbf87"], refused: ["Refusé", "#ff5c5c"], pending: ["En attente", "#e9a23b"], missing: ["À envoyer", "#a4a9b4"] };

async function call(action, payload = {}) {
  const response = await apiFetch("/api/fleet", { method: "POST", body: JSON.stringify({ action, payload }) });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Action impossible");
  return body.result ?? body;
}

function Pill({ state, label }) {
  const [text, color] = STATES[state];
  return <span style={{ color, background: `${color}24`, borderRadius: 99, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}>{label || text}</span>;
}

const TONES = { approved: ["Validé", "ok", ""], pending: ["En vérification", "wait", ""], refused: ["Refusé", "bad", "rp-bad"], missing: ["Ajouter", "", ""] };
const NAMES = { driving_license: "Permis de conduire", vtc_card: "Carte VTC" };
const initials = (name) => String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join("").toUpperCase();

/** Page Flotte du chauffeur : l’invitation, puis tout sur une page (gérant, véhicule, documents, changement, départ). */
export default function FleetMember({ fleet, act, busy }) {
  const [member, setMember] = useState(null), [mine, setMine] = useState(null);
  const [sending, setSending] = useState(""), [error, setError] = useState(""), [leaving, setLeaving] = useState(false), [open, setOpen] = useState(null);
  const input = useRef(null);
  const joined = fleet.role === "driver";
  const load = useCallback(() => {
    call("member").then(setMember).catch((e) => setError(e.message));
    apiFetch("/api/drivers/me/documents").then((r) => r.json()).then((d) => setMine(d.page || null)).catch(() => {});
  }, []);
  useEffect(() => { if (joined) load(); }, [joined, load]);

  async function send(type, file) {
    if (!file) return;
    setSending(type); setError("");
    let path = "";
    try {
      if (file.size > MAX_DOCUMENT_BYTES) throw new Error("Fichier trop lourd (10 Mo maximum)");
      const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic" }[file.type];
      if (!ext) throw new Error("Choisissez un PDF ou une photo.");
      const target = `${fleet.me}/flotte-${type}-${Date.now()}.${ext}`;
      const sent = await supabase.storage.from(DOCUMENTS_BUCKET).upload(target, file, { contentType: file.type });
      if (sent.error) throw new Error("Envoi du fichier impossible");
      path = target;
      setMember(await call("doc_send", { type, path }));
      setOpen(null);
    } catch (e) {
      setError(e.message);
      if (path) await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
    }
    setSending("");
  }

  if (fleet.role === "none") return <><PageHead title="Flotte" /><p className="rp-note">Vous ne faites partie d’aucune flotte. Un gérant peut vous inviter avec votre adresse e-mail chauffeur.</p></>;
  if (fleet.role === "invited") return <><PageHead title="Invitation" />
    <div className="ft-invite"><i>{initials(fleet.name)}</i><h2>{fleet.name}<br />vous invite</h2></div>
    <div className="rp-box">{[[Car, "Vous roulez avec ses véhicules"], [MapPin, "Le gérant voit votre position", "Quand vous êtes en ligne"], [Route, "Il voit aussi vos courses"], [LogOut, "Vous partez quand vous voulez"]].map(([Icon, title, text]) => <div className="rp-row gd-row" key={title}><Icon size={20} /><span className="rp-grow"><b>{title}</b>{text && <small>{text}</small>}</span></div>)}</div>
    <button type="button" disabled={busy} className="rp-btn white" onClick={() => act("accept")}>Rejoindre la flotte</button>
    <button type="button" disabled={busy} className="rp-btn" onClick={() => act("decline")}>Refuser</button></>;

  const car = fleet.vehicles.find((v) => v.driver === fleet.me), others = fleet.vehicles.filter((v) => v.driver !== fleet.me);
  const photo = (v) => (v.status === "approved" ? v.photos?.[0] : null);
  const manager = member?.manager;
  return <>
    <PageHead title="Flotte" />
    {error && <p role="alert" className="rp-bad">{error}</p>}
    <div className="rp-box rp-row"><span className="ft-face">{initials(manager?.name || fleet.name)}</span><span className="rp-grow"><b>{fleet.name}</b>{manager && <small>Gérant : {manager.name}</small>}</span>
      {manager?.phone && <a className="rp-round" aria-label="Appeler le gérant" href={`tel:${manager.phone.replace(/[^+\d]/g, "")}`}><Phone size={18} /></a>}
      {manager?.email && <a className="rp-round" aria-label="Écrire au gérant" href={`mailto:${manager.email}`}><Mail size={18} /></a>}</div>
    {car ? <section className="rp-card vh-main"><span className="vh-top"><CarPicture photo={photo(car)} color={car.specs?.color} /><em>Vous roulez avec</em></span>
      <div className="vh-name"><span><b>{car.model || car.plate}</b><small>{plateText(car.plate)}</small></span><button type="button" disabled={busy} className="rp-btn po-ask" onClick={() => act("release", { id: car.id, driver: fleet.me })}>Libérer</button></div></section>
      : <p className="rp-note">{others.length ? "Prenez un véhicule en bas de la page." : "Le gérant n’a pas encore ajouté de véhicule."}</p>}
    {member?.documents && <><h2 className="rp-title">Documents</h2><div className="rp-box">
      {member.documents.map((d) => { const Icon = d.type === "other" && d.status === "missing" ? Plus : DOC_ICONS[d.type] || FileText, [text, dot, tone] = TONES[d.status]; return <button type="button" className="rp-row gd-row" key={d.type} onClick={() => { setError(""); setOpen(d); }}><Icon size={20} /><b className="rp-grow">{NAMES[d.type] || d.label}</b><small className={tone}>{sending === d.type ? "Envoi…" : text}</small>{dot && <i className={`dp-dot ${dot}`} />}<ChevronRight size={17} /></button>; })}
      <Link href="/driver/documents" className="rp-row gd-row"><Folder size={20} /><b className="rp-grow">Documents StrasDrive</b><small>{mine?.summary || ""}</small>{mine && <i className={`dp-dot ${mine.todo.some((d) => d.tone === "bad") ? "bad" : mine.todo.length ? "warn" : mine.summary === "À jour" ? "ok" : "wait"}`} />}<ChevronRight size={17} /></Link>
    </div></>}
    {others.length > 0 && <><h2 className="rp-title">{car ? "Changer de véhicule" : "Prendre un véhicule"}</h2><div className="rp-box">{others.map((v) => { const free = !v.taken && usable(v); return <div className="rp-row" key={v.id}><CarPicture photo={photo(v)} color={v.specs?.color} small /><span className="rp-grow"><b>{v.model || v.plate}</b><small>{plateText(v.plate)}</small></span>{free ? <button type="button" disabled={busy} className="rp-btn white po-ask" onClick={() => act(car ? "switch" : "claim", { id: v.id })}>Prendre</button> : <small>{v.taken ? "Occupé" : "En vérification"}</small>}</div>; })}</div></>}
    {leaving ? <section className="rp-card" role="alert"><p>Votre véhicule sera libéré et vos documents remis au gérant seront supprimés.</p>
      <div className="resa-actions"><button type="button" className="rp-btn" onClick={() => setLeaving(false)}>Rester</button><button type="button" disabled={busy} className="rp-btn danger" onClick={() => act("leave")}>Quitter</button></div></section>
      : <button type="button" className="rp-btn text danger" onClick={() => setLeaving(true)}>Quitter la flotte</button>}
    <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open ? NAMES[open.type] || open.label : ""} portal>{open && <div className="rp-modal">
      {open.reason && <p className="rp-bad">Refusé : {open.reason}</p>}
      {open.url && <a className="rp-btn" href={open.url} target="_blank" rel="noreferrer">Voir le document</a>}
      <button type="button" className="rp-btn white" disabled={Boolean(sending)} onClick={() => input.current?.click()}>{sending ? "Envoi…" : open.status === "missing" ? "Choisir une photo ou un PDF" : "Remplacer"}</button>
      <input ref={input} type="file" hidden accept="application/pdf,image/*" onChange={(e) => { void send(open.type, e.target.files?.[0]); e.target.value = ""; }} />
      {error && <p role="alert" className="rp-bad">{error}</p>}
      <p className="gd-note">Seul votre gérant voit ce document.</p></div>}</Modal>
  </>;
}

/** Côté gérant : documents remis par un chauffeur, à valider ou refuser. */
export function FleetDriverDocuments({ driver }) {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action, payload) {
    setBusy(true); setError("");
    try { setDocuments((await call(action, { driver, ...payload })).documents); } catch (e) { setError(e.message); }
    setBusy(false);
  }
  if (!documents) return <><button className="btn btn-secondary" disabled={busy} onClick={() => run("docs")}>Documents du chauffeur</button>{error && <p role="alert">{error}</p>}</>;
  return <div style={{ width: "100%" }}>{error && <p role="alert">{error}</p>}
    {documents.map((d) => <div key={d.type} className="flex wrap items-center gap-2" style={{ padding: "10px 0" }}>
      <div className="flex-1"><strong>{d.label}</strong>{d.reason && <p className="small">{d.reason}</p>}</div><Pill state={d.status} label={d.status === "missing" ? "Non reçu" : undefined} />
      {d.url && <a className="btn btn-secondary btn-sm" href={d.url} target="_blank" rel="noreferrer">Ouvrir</a>}
      {["pending", "refused"].includes(d.status) && <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => run("doc_review", { type: d.type, approve: true })}>Valider</button>}
      {["pending", "approved"].includes(d.status) && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => { const reason = window.prompt("Motif du refus"); if (reason) void run("doc_review", { type: d.type, approve: false, reason }); }}>Refuser</button>}</div>)}</div>;
}

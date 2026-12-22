import { useCallback, useEffect, useState } from "react";
import { Mail, Phone } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { apiFetch } from "@/lib/archive-fetch";
import { VehiclePhotos } from "@/components/FleetVehicles";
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

/** Invitation, puis « Gérer la flotte » : véhicule, documents remis au gérant, contact, départ. */
export default function FleetMember({ fleet, act, busy }) {
  const [member, setMember] = useState(null);
  const [sending, setSending] = useState("");
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const joined = fleet.role === "driver";
  const load = useCallback(() => call("member").then(setMember).catch((e) => setError(e.message)), []);
  useEffect(() => { if (joined) void load(); }, [joined, load]);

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
    } catch (e) {
      setError(e.message);
      if (path) await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
    }
    setSending("");
  }

  if (fleet.role === "none") return <p>Vous ne faites partie d’aucune flotte. Un gérant peut vous inviter avec votre adresse e-mail chauffeur.</p>;
  if (fleet.role === "invited") return <section className="card card-pad flex-col gap-3"><h2>{fleet.name} vous invite à la rejoindre</h2>
    <p className="muted">Vous pourrez utiliser ses véhicules. Le gérant verra vos courses, et votre position quand vous êtes en ligne. Vous pourrez partir quand vous voulez.</p>
    <button disabled={busy} className="btn btn-primary" onClick={() => act("accept")}>Rejoindre la flotte</button>
    <button disabled={busy} className="btn btn-secondary" onClick={() => act("decline")}>Refuser</button></section>;

  const mine = fleet.vehicles.find((v) => v.driver === fleet.me);
  const others = fleet.vehicles.filter((v) => v.driver !== fleet.me);
  const vehicle = (v, state, label, action) => <div key={v.id} className="flex wrap justify-between items-center gap-3" style={{ padding: "10px 0" }}>
    {v.status === "approved" && v.photos?.length > 0 && <VehiclePhotos vehicle={v} />}
    <div className="flex-1"><strong>{v.model || v.plate}</strong><p className="small muted">{v.plate}</p></div><Pill state={state} label={label} />{action}</div>;
  return <>
    {error && <p role="alert" className="input-error-msg">{error}</p>}
    <section className="card card-pad flex-col gap-3"><h2>{fleet.name}</h2>
      {member?.manager && <><p className="muted">Gérant : {member.manager.name}</p><div className="flex wrap gap-2">
        {member.manager.phone && <a className="btn btn-secondary" href={`tel:${member.manager.phone.replace(/[^+\d]/g, "")}`}><Phone size={16} /> Appeler</a>}
        {member.manager.email && <a className="btn btn-secondary" href={`mailto:${member.manager.email}`}><Mail size={16} /> E-mail</a>}</div></>}</section>
    <section className="card card-pad"><h2>Mon véhicule</h2>
      {mine ? vehicle(mine, "approved", "Votre véhicule", <button disabled={busy} className="btn btn-secondary" onClick={() => act("release", { id: mine.id, driver: fleet.me })}>Libérer</button>)
        : <p className="muted">{others.length ? "Choisissez un véhicule disponible ci-dessous." : "Aucun véhicule enregistré par le gérant."}</p>}</section>
    {others.length > 0 && <section className="card card-pad"><h2>{mine ? "Changer de véhicule" : "Véhicules de la flotte"}</h2>
      {others.map((v) => { const free = !v.taken && usable(v);
        return vehicle(v, free ? "approved" : "missing", v.taken ? "Occupé" : free ? "Disponible" : "En vérification",
          free && <button disabled={busy} className="btn btn-primary" onClick={() => act(mine ? "switch" : "claim", { id: v.id })}>{mine ? "Prendre celui-ci" : "Choisir"}</button>); })}</section>}
    {member?.documents && <section className="card card-pad"><h2>Documents pour le gérant</h2><p className="small muted">PDF ou photo, 10 Mo maximum. Seul votre gérant les voit.</p>
      {member.documents.map((d) => <div key={d.type} className="flex wrap items-center gap-2" style={{ padding: "12px 0" }}>
        <div className="flex-1"><strong>{d.label}</strong>{d.reason && <p className="small" style={{ color: "#ff5c5c" }}>{d.reason}</p>}</div><Pill state={d.status} />
        {d.url && <a className="btn btn-secondary btn-sm" href={d.url} target="_blank" rel="noreferrer">Voir</a>}
        <label className="btn btn-secondary btn-sm">{sending === d.type ? "Envoi…" : d.status === "missing" ? "Envoyer" : "Remplacer"}
          <input type="file" hidden accept="application/pdf,image/*" disabled={Boolean(sending)} onChange={(e) => { void send(d.type, e.target.files?.[0]); e.target.value = ""; }} /></label></div>)}</section>}
    {leaving ? <section className="card card-pad flex-col gap-3" role="alert"><p>Votre véhicule sera libéré et vos documents remis au gérant seront supprimés.</p>
      <div className="flex gap-2"><button className="btn btn-secondary flex-1" onClick={() => setLeaving(false)}>Annuler</button><button disabled={busy} className="btn btn-danger flex-1" onClick={() => act("leave")}>Quitter</button></div></section>
      : <button className="btn btn-secondary" style={{ color: "#ff5c5c" }} onClick={() => setLeaving(true)}>Quitter la flotte</button>}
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

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, BookOpen, Building2, ChevronRight, Contact, FileText, IdCard, Landmark, ShieldCheck, Sticker, Umbrella, Wrench } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import PageHead from "@/components/driver/PageHead";
import Modal from "@/components/ui/Modal";
import { ACCEPTED_DOCUMENT_TYPES, DOCUMENTS_BUCKET, MAX_DOCUMENT_BYTES } from "@/lib/vtc-documents";

export const STATE_BADGES = {
  missing: ["badge-neutral", "À fournir"], pending: ["badge-info", "En vérification"], approved: ["badge-success", "Validé"],
  expiring: ["badge-warning", "Expire bientôt"], rejected: ["badge-danger", "Refusé"], expired: ["badge-danger", "Expiré"],
};
export const frDate = (iso) => (iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString("fr-FR", { timeZone: "UTC" }) : "");
export const DOC_ICONS = { identity: IdCard, driving_license: Contact, vtc_card: BadgeCheck, urssaf: Landmark, company: Building2, vtc_register: BookOpen, rc_pro: Umbrella, vehicle_insurance: ShieldCheck, technical_inspection: Wrench, vehicle_registration: FileText, vtc_sticker: Sticker, contract: FileText };
const TONES = { ok: "", warn: "rp-warn", bad: "rp-bad", wait: "" };

/** Envoi d’un document : le fichier, puis sa date et son numéro quand il en faut. */
function SendDocument({ item, onClose, onSaved }) {
  const [file, setFile] = useState(null), [date, setDate] = useState(""), [number, setNumber] = useState(item.number), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError("");
    let path = "";
    try {
      if (!file) throw new Error("Choisissez un fichier.");
      if (file.size > MAX_DOCUMENT_BYTES) throw new Error("Fichier trop lourd (10 Mo maximum)");
      if (!ACCEPTED_DOCUMENT_TYPES.includes(file.type)) throw new Error("Choisissez un PDF ou une photo.");
      const { data: { user } } = await supabase.auth.getUser();
      const ext = (file.name.split(".").pop() || "pdf").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5);
      const target = `${user.id}/${item.type}-${Date.now()}.${ext}`;
      const up = await supabase.storage.from(DOCUMENTS_BUCKET).upload(target, file, { contentType: file.type });
      if (up.error) throw new Error("Envoi du fichier impossible");
      path = target;
      const res = await fetch("/api/drivers/me/documents", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: item.type, path, fileName: file.name, date, number }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Document refusé");
      onSaved(data);
    } catch (e) {
      setError(e.message);
      if (path) await supabase.storage.from(DOCUMENTS_BUCKET).remove([path]);
    } finally { setBusy(false); }
  }
  return <form className="rp-modal dp-form" onSubmit={submit}>
    {item.reason && <p className="rp-bad">Refusé : {item.reason}</p>}
    <p className="dp-hint">{item.hint}</p>
    {item.dateLabel && <label>{item.dateLabel}<input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>}
    {item.numberLabel && <label>{item.numberLabel}<input className="input" value={number} onChange={(e) => setNumber(e.target.value)} required /></label>}
    <label className="rp-btn">{file ? file.name : "Choisir une photo ou un PDF"}<input type="file" hidden accept={ACCEPTED_DOCUMENT_TYPES.join(",")} onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
    {error && <p role="alert" className="rp-bad">{error}</p>}
    <button className="rp-btn white" disabled={busy || !file}>{busy ? "Envoi…" : "Envoyer"}</button>
    <button type="button" className="rp-btn text" onClick={onClose}>Fermer</button>
  </form>;
}

export default function DocumentsPage() {
  const [data, setData] = useState(null), [error, setError] = useState(""), [open, setOpen] = useState(null);
  const load = useCallback(async () => {
    try { const res = await fetch("/api/drivers/me/documents"); const next = await res.json(); if (!res.ok) throw new Error(next.error); setData(next); setError(""); }
    catch { setError("Impossible de charger vos documents."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const page = data?.page;
  return <main className="rp drv-rp">
    <PageHead title="Documents" />
    {error && <p role="alert" className="rp-bad">{error} <button type="button" className="rp-btn" onClick={load}>Réessayer</button></p>}
    {!page && !error && <p className="rp-note" role="status">Chargement…</p>}
    {page?.todo.length > 0 && <><h2 className="rp-title">À faire</h2><div className="rp-box">{page.todo.map((item) => { const Icon = DOC_ICONS[item.type] || FileText, tone = TONES[item.tone]; return <div className="rp-row" key={item.type}><Icon size={20} className={tone} /><span className="rp-grow"><b>{item.name}</b><small className={tone}>{item.todo}</small></span><button type="button" className="rp-btn white po-ask" onClick={() => setOpen(item)}>{item.state === "missing" ? "Ajouter" : "Renouveler"}</button></div>; })}</div></>}
    {page?.groups.map((group) => <div key={group.title}><p className="dp-family">{group.title}</p><div className="rp-box">{group.items.map((item) => { const Icon = DOC_ICONS[item.type] || FileText; return <button type="button" className="rp-row gd-row" key={item.type} onClick={() => setOpen(item)}><Icon size={20} /><b className="rp-grow">{item.name}</b><small className={TONES[item.tone]}>{item.text}</small><i className={`dp-dot ${item.tone}`} /><ChevronRight size={17} /></button>; })}</div></div>)}
    <Modal open={Boolean(open)} onClose={() => setOpen(null)} title={open?.name || ""} portal keyboardSafe>{open && <SendDocument key={open.type} item={open} onClose={() => setOpen(null)} onSaved={(next) => { setData(next); setOpen(null); }} />}</Modal>
  </main>;
}

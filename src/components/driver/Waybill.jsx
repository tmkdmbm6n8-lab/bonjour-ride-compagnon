"use client";
import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { apiFetch } from "@/lib/archive-fetch";
import { createPortal } from "react-dom";
import { Maximize2, Share2, X } from "lucide-react";
import { waybillHtml } from "@/lib/vtc-waybill";

export default function Waybill({ open, onClose }) {
  const [data, setData] = useState(null);
  const [operator, setOperator] = useState({ legalName: "", address: "", phone: "" });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const [shown, setShown] = useState(false);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    setData(null);
    setShown(false);
    setError("");
    apiFetch("/api/drivers/me/waybill")
      .then(async (res) => {
        const result = await res.json();
        if (!res.ok) throw new Error(result.error || "Impossible de charger le justificatif");
        if (!ignore) {
          setData(result);
          setOperator(result.operator);
        }
      })
      .catch((e) => {
        if (!ignore) setError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [open, revision]);
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const res = await apiFetch("/api/drivers/me/operator", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operator }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Enregistrement impossible");
      setEditing(false);
      setRevision((n) => n + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  /** La fenêtre d’impression du navigateur enregistre ou envoie le document en PDF. */
  function share() {
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0";
    frame.srcdoc = waybillHtml(data.document);
    frame.onload = () => {
      frame.contentWindow.focus();
      frame.contentWindow.print();
      setTimeout(() => frame.remove(), 60000);
    };
    document.body.append(frame);
  }
  const doc = data?.document;
  const ready = doc && !doc.missing.length && !doc.isTest;
  return (
    <>
      <Modal open={open} onClose={onClose} title="Feuille de route" maxWidth={520} portal keyboardSafe>
        {error && (
          <p role="alert" className="waybill-warning">
            {error}{" "}
            <button className="btn btn-secondary btn-sm" onClick={() => setRevision((n) => n + 1)}>Réessayer</button>
          </p>
        )}
        {!data && !error && <p>Chargement…</p>}
        {data && !doc && <p className="muted">Elle s’affiche dès que vous acceptez une course.</p>}
        {doc?.isTest && <p className="waybill-warning">Course fictive : ce document ne vaut pas réservation.</p>}
        {doc && <WaybillPaper doc={doc} />}
        {doc?.missing.length > 0 && (
          <div className="waybill-warning">
            <strong>À compléter avant un contrôle</strong>
            <ul>{doc.missing.map((field) => <li key={field}>{field}</li>)}</ul>
          </div>
        )}
        {doc && (
          <div className="flex gap-2 mt-4">
            <button className="btn btn-primary flex-1" disabled={!ready} onClick={() => setShown(true)}><Maximize2 size={17} /> Montrer</button>
            <button className="btn btn-secondary flex-1" disabled={!ready} onClick={share}><Share2 size={17} /> PDF</button>
          </div>
        )}
        {data && (!operator.legalName || !operator.address || !operator.phone || editing) && (
          <form onSubmit={save} className="flex-col gap-3 mt-4" onChange={() => setEditing(true)}>
            <strong>Votre entreprise</strong>
            {[["legalName", "Nom ou raison sociale", 180, "text"], ["address", "Adresse", 400, "text"], ["phone", "Téléphone", 40, "tel"]].map(([key, label, max, type]) => (
              <label key={key}>{label}
                <input className="input" type={type} value={operator[key]} maxLength={max} required onChange={(e) => setOperator({ ...operator, [key]: e.target.value })} />
              </label>
            ))}
            <button className="btn btn-secondary" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button>
          </form>
        )}
      </Modal>
      {open && shown && ready && createPortal(
        <div className="waybill-full" role="dialog" aria-modal="true" aria-label="Feuille de route en plein écran">
          <button type="button" aria-label="Fermer" onClick={() => setShown(false)}><X size={20} /></button>
          <WaybillPaper doc={doc} />
        </div>, document.body)}
    </>
  );
}

/** Document noir sur blanc, lisible en plein soleil lors d’un contrôle. */
function WaybillPaper({ doc }) {
  const date = (value) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(value));
  const block = (label, value, more) => <div className="waybill-block"><small>{label}</small><b>{value || "Non renseigné"}</b>{more}</div>;
  return (
    <div className="waybill-paper">
      <h3>Réservation VTC</h3>
      {block("Client", doc.client.name, doc.client.phone && <span>{doc.client.phone}</span>)}
      <div className="waybill-pair">
        {block("Réservée le", date(doc.bookedAt))}
        {block(doc.pickupMode === "scheduled" ? "Prise en charge" : "Départ immédiat", date(doc.pickupAt))}
      </div>
      {block("Départ", doc.pickup)}
      {block("Arrivée", doc.dropoff)}
      {block("Exploitant", doc.operator.legalName, <span>{[doc.operator.address, doc.operator.phone, doc.operator.siren && `SIREN ${doc.operator.siren}`, doc.operator.revtc && `Registre VTC ${doc.operator.revtc}`].filter(Boolean).map((line) => <span key={line}>{line}<br /></span>)}</span>)}
      <p>Référence {doc.reference}</p>
    </div>
  );
}

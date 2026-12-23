import { useEffect, useState } from "react";
import Modal from "@/components/ui/Modal";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/rider-pages.css";

/** Écrire à l’équipe : l’objet est déjà choisi, il ne reste que le message. */
export default function WriteTeam({ subject, title, intro = "", placeholder = "Expliquez en quelques mots…", onClose, onSent }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(false);
  useEffect(() => { if (subject) { setText(""); setError(""); setSent(false); } }, [subject]);
  async function send(event) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true); setError("");
    try {
      const res = await apiFetch("/api/drivers/me/inbox/support", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ subject, text: intro ? `${intro}\n${text.trim()}` : text.trim() }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Envoi impossible");
      setSent(true);
      onSent?.(data.thread);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <Modal open={Boolean(subject)} onClose={onClose} title={title || subject || ""} portal keyboardSafe>
    <form className="rp-modal" onSubmit={send}>
      {sent ? <><p>Message envoyé. L’assistant automatique a répondu dans Inbox ; un responsable reprend si besoin.</p><button type="button" className="rp-btn white" onClick={onClose}>Fermer</button></> : <>
        <textarea className="input" aria-label="Votre message" placeholder={placeholder} rows={5} maxLength={3800} value={text} onChange={(e) => setText(e.target.value)} required />
        {error && <p role="alert" className="rp-bad">{error}</p>}
        <button className="rp-btn white" disabled={busy || !text.trim()}>{busy ? "Envoi…" : "Envoyer"}</button>
      </>}
    </form>
  </Modal>;
}

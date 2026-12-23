import { useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/archive-fetch";

export default function DriverFeedback({ kind, onClose }) {
  const toast = useToast();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const pending = useRef(false);
  const idea = kind === "idea";

  async function send(event) {
    event.preventDefault();
    if (pending.current || !message.trim()) return;
    pending.current = true;
    setSending(true);
    setError("");
    try {
      const response = await apiFetch("/api/drivers/me/feedback", {
        method: "POST",
        body: JSON.stringify({ kind, message: message.trim() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Envoi impossible.");
      toast(idea ? "Idée envoyée" : "Signalement envoyé", "success");
      onClose();
    } catch (err) {
      setError(err.message || "Envoi impossible.");
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  return <Modal open title={idea ? "Vos idées" : "Signaler un problème"} portal
    onClose={() => { if (!pending.current) onClose(); }}>
    <form className="rp-modal drv-feedback-form" onSubmit={send}>
      <p className="dp-hint">{idea ? "Dites-nous ce qui rendrait StrasDrive meilleur." : "Expliquez ce qui ne va pas, en quelques mots."}</p>
      <textarea id="driver-feedback-message" aria-label={idea ? "Votre idée" : "Décrivez le problème"} className="input" rows={5} required maxLength={2000}
        value={message} onChange={(event) => setMessage(event.target.value)} disabled={sending} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="rp-btn white" disabled={sending || !message.trim()}>
        {sending ? "Envoi…" : "Envoyer"}
      </button>
    </form>
  </Modal>;
}

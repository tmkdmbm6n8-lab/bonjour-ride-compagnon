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

  return <Modal open title={idea ? "Vos idées" : "Signaler un problème"} portal keyboardSafe
    onClose={() => { if (!pending.current) onClose(); }}>
    <form className="drv-feedback-form" onSubmit={send}>
      <label htmlFor="driver-feedback-message">{idea ? "Votre idée" : "Décrivez le problème"}</label>
      <textarea id="driver-feedback-message" className="input" rows={5} required maxLength={2000}
        value={message} onChange={(event) => setMessage(event.target.value)} disabled={sending} />
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary btn-full" disabled={sending || !message.trim()}>
        {sending ? "Envoi…" : "Envoyer"}
      </button>
    </form>
  </Modal>;
}

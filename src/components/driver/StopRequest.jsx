import { useState } from "react";
import { money } from "@/components/ui/bits";

/** Demande d'arrêt du client : l'adresse, ce que ça rapporte, et deux réponses. */
export default function StopRequest({ request, onAnswer }) {
  const [busy, setBusy] = useState(false);
  if (!request) return null;
  const answer = async (action) => { setBusy(true); await onAnswer({ action, id: request.id }); setBusy(false); };
  return (
    <div className="drv-stop-request" role="status">
      <div>
        <p><small>Le client demande un arrêt</small><strong>{request.address}</strong></p>
        <p className="is-gain"><strong>+{money(request.gain)}</strong><small>+{Math.max(1, request.minutes || 0)} min</small></p>
      </div>
      <div>
        <button type="button" className="is-refuse" disabled={busy} onClick={() => answer("decline")}>Refuser</button>
        <button type="button" disabled={busy} onClick={() => answer("accept")}>Accepter</button>
      </div>
    </div>
  );
}

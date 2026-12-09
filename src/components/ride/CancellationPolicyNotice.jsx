import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";

export default function CancellationPolicyNotice({ rideId, open, onPolicy }) {
  const [policy, setPolicy] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open || !rideId) return;
    let disposed = false;
    let timer;
    setPolicy(null);
    setError("");
    onPolicy(null);
    async function load() {
      try {
        const response = await apiFetch(`/api/rides/${rideId}/cancellation-policy`);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Vérification des frais impossible");
        if (disposed) return;
        setPolicy(result);
        onPolicy(result);
        const boundary = Date.parse(result.freeUntil);
        const clock = Date.parse(result.serverNow);
        if (result.enabled && Number.isFinite(boundary) && boundary > clock)
          timer = setTimeout(load, boundary - clock + 50);
      } catch (error) {
        if (!disposed) {
          setError(error.message);
          onPolicy(null);
        }
      }
    }
    load();
    return () => {
      disposed = true;
      clearTimeout(timer);
    };
  }, [rideId, open, onPolicy]);
  if (error)
    return (
      <p role="alert" className="small text-destructive">
        {error}
      </p>
    );
  if (!policy)
    return (
      <p role="status" className="small muted">
        Vérification des frais…
      </p>
    );
  if (!policy.enabled)
    return (
      <p className="small mb-3">
        Les conditions d’annulation actuelles s’appliquent ; les nouvelles règles ne sont pas encore
        activées.
      </p>
    );
  return (
    <p role="status" className="small mb-3">
      {policy.free
        ? policy.anomaly
          ? "Vous pouvez annuler sans frais en raison d’une anomalie de déplacement."
          : "Vous pouvez annuler sans frais."
        : `Frais d’annulation : ${money(policy.fee)}.`}
    </p>
  );
}

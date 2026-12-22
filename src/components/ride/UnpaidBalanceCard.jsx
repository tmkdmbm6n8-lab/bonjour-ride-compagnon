import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/archive-fetch";
import { money } from "@/components/ui/bits";
import { getStripeEnvironment } from "@/lib/stripe";
import EmbeddedPayment from "@/components/payments/EmbeddedPayment";

/** Unpaid balance shown to the rider; every amount comes from the server. */
export default function UnpaidBalanceCard({ showEmpty = false }) {
  const [view, setView] = useState(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    apiFetch("/api/riders/me/debts").then((r) => r.json()).then((d) => { if (!d.error) setView(d); }).catch(() => {});
  }, []);
  useEffect(() => {
    const sessionId = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("debt_session");
    if (!sessionId) return load();
    getStripeEnvironment().then(env => apiFetch(`/api/riders/me/debts/checkout?session_id=${encodeURIComponent(sessionId)}&env=${env}`)).catch(() => {}).finally(load);
  }, [load]);
  if (!view?.blocked) return showEmpty ? <p className="small muted">{view ? "Aucun montant à régler." : "Chargement…"}</p> : null;
  const fetchClientSecret = async () => {
    const r = await apiFetch("/api/riders/me/debts/checkout", {
      method: "POST",
      body: JSON.stringify({ environment: await getStripeEnvironment(), origin: window.location.origin }),
    });
    const d = await r.json();
    if (d.error || !d.clientSecret) throw new Error(d.error || "Paiement indisponible");
    return d.clientSecret;
  };
  return (
    <section className="card mb-3 p-4" role="alert" aria-labelledby="unpaid-title">
      <h2 id="unpaid-title" className="font-semibold">Solde impayé</h2>
      <dl className="mt-2 text-sm">
        {view.waitingCents > 0 && <div className="flex justify-between"><dt>Frais d’attente impayés</dt><dd className="mono-nums">{money(view.waitingCents / 100)}</dd></div>}
        {view.noShowCents > 0 && <div className="flex justify-between"><dt>Frais d’absence (passager absent)</dt><dd className="mono-nums">{money(view.noShowCents / 100)}</dd></div>}
        {view.cancellationCents > 0 && <div className="flex justify-between"><dt>Frais d’annulation</dt><dd className="mono-nums">{money(view.cancellationCents / 100)}</dd></div>}
        {view.feeCents > 0 && <div className="flex justify-between"><dt>Frais de régularisation</dt><dd className="mono-nums">{money(view.feeCents / 100)}</dd></div>}
        <div className="flex justify-between font-semibold"><dt>Total à régulariser</dt><dd className="mono-nums">{money(view.totalCents / 100)}</dd></div>
      </dl>
      {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
      {paying ? (
        <div className="mt-3">
          <EmbeddedPayment key="debt" fetchClientSecret={() => fetchClientSecret().catch((e) => { setError(e.message); setPaying(false); throw e; })} onComplete={() => setTimeout(load, 1500)} />
        </div>
      ) : (
        <button type="button" className="btn btn-primary mt-3 w-full" onClick={() => { setError(""); setPaying(true); }}>
          Régulariser ma situation
        </button>
      )}
    </section>
  );
}

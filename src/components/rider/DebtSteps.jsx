import ErrorCard from "@/components/ui/ErrorCard";
import { useCallback, useEffect, useState } from "react";
import { Check, HelpCircle } from "lucide-react";
import EmbeddedPayment from "@/components/payments/EmbeddedPayment";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";
import { getStripeEnvironment } from "@/lib/stripe";
import Link from "@/lib/archive-navigation";
import "@/styles/rider-pages.css";

const day = (at) => new Date(at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/** Solde à régulariser : ce qui s'est passé, puis ce qu'il faut faire. Les montants viennent du serveur. */
export default function DebtSteps({ onContest }) {
  const [view, setView] = useState(null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => apiFetch("/api/riders/me/debts").then((r) => r.json()).then((d) => { if (d.error) throw new Error(d.error); setView(d); if (!d.debts.some((x) => x.dueCents > 0)) setPaying(false); }).catch((e) => setError(e.message || "Chargement impossible")), []);
  useEffect(() => { load(); }, [load]);
  if (!view) return <p className={error ? "rp-error" : "rp-empty"}>{error || "Chargement…"}</p>;
  const due = view.debts.filter((d) => d.dueCents > 0);
  const paid = view.debts.filter((d) => d.status === "settled");
  const total = due.reduce((sum, d) => sum + d.dueCents, 0);
  const secret = async () => {
    const r = await apiFetch("/api/riders/me/debts/checkout", { method: "POST", body: JSON.stringify({ environment: await getStripeEnvironment(), origin: window.location.origin }) });
    const d = await r.json();
    if (d.error || !d.clientSecret) throw new Error(d.error || "Paiement indisponible");
    return d.clientSecret;
  };
  return <div className="rp-modal">
    {!due.length ? <div className="rp-hero"><div className="rp-ring white"><Check size={38} /></div><h2>Tout est réglé</h2><p>Vous n’avez rien à payer.</p><Link href="/dashboard" className="rp-btn white">Commander une course</Link></div>
      : <div className="rp-card">
        <small>Reste à payer</small><p className="rp-big">{money(total / 100)}</p>
        {due.map((d) => <div key={d.id} className="rp-steps">
          <div className="rp-step"><i className="ok">✓</i><div><b>Course du {day(d.createdAt)}</b><small>{d.label.replace(" impayés", "")} : {money(d.advancedCents / 100)}{d.feeCents > 0 ? ` · frais de régularisation : ${money(d.feeCents / 100)}` : ""}{d.repaidCents > 0 ? ` · déjà payé : ${money(d.repaidCents / 100)}` : ""}</small></div></div>
          <div className="rp-step"><i className="no">!</i><div><b>Paiement non passé</b><small>Ce montant n’a pas pu être prélevé</small></div></div>
        </div>)}
        <div className="rp-step"><i>3</i><div><b>Régler le montant</b><small>Puis vous pouvez commander de nouveau</small></div></div>
        {paying ? <EmbeddedPayment key="debt" fetchClientSecret={() => secret().catch((e) => { setError(e.message); setPaying(false); throw e; })} onComplete={() => setTimeout(load, 1500)} />
          : <button type="button" className="rp-btn white" onClick={() => { setError(""); setPaying(true); }}>Payer {money(total / 100)}</button>}
        {error && <ErrorCard text={error} />}
      </div>}
    {due.length > 0 && <div className="rp-box" style={{ marginTop: 12 }}><button type="button" className="rp-row" onClick={() => onContest(due[0])}><HelpCircle size={20} /><span className="rp-grow"><b>Ce montant me paraît faux</b></span></button></div>}
    {paid.length > 0 && <><h2 className="rp-title">Déjà réglé</h2><div className="rp-box">{paid.map((d) => <div key={d.id} className="rp-row"><span className="rp-ic"><Check size={19} /></span><span className="rp-grow"><b>{d.label.replace(" impayés", "")}</b><small>{d.settledAt ? `Payé le ${day(d.settledAt)}` : "Payé"}</small></span><b>{money(d.repaidCents / 100)}</b></div>)}</div></>}
  </div>;
}

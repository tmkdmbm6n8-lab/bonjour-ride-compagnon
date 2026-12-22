import { useEffect, useState } from "react";
import { Car, Undo2, Wallet } from "lucide-react";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/rider-pages.css";

/** Paiements du mois, sous les cartes bancaires. Un reste d'ancienne recharge s'affiche seulement s'il y en a un. */
export default function RiderPayments() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    apiFetch("/api/riders/me/payments").then(async (res) => { const d = await res.json(); if (!res.ok) throw new Error(); setData(d); }).catch(() => setError(true));
  }, []);
  if (error) return <p className="rp-error">Vos paiements ne se chargent pas. Réessayez plus tard.</p>;
  if (!data) return <p className="rp-empty">Chargement…</p>;
  return <div className="rp-modal">
    {data.remaining > 0 && <p className="rp-info" style={{ display: "flex", gap: 9, alignItems: "center" }}><Wallet size={18} />Il vous reste {money(data.remaining)}. Choisissez « Solde » en commandant pour les utiliser.</p>}
    <h2 className="rp-title">{data.month.replace(/^./, (c) => c.toUpperCase())}<span>{money(data.monthTotal)} de courses</span></h2>
    <div className="rp-box">
      {!data.items.length && <p className="rp-empty">Aucun paiement pour le moment.</p>}
      {data.items.map((item) => <div key={item.id} className="rp-row"><span className="rp-ic">{item.kind === "refund" ? <Undo2 size={19} /> : <Car size={19} />}</span>
        <span className="rp-grow"><b style={{ display: "block", whiteSpace: "nowrap" }}>{item.title.split(",")[0]}</b><small>{new Date(item.at).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })} · {item.method}</small></span>
        <b className={item.kind === "refund" ? "rp-ok" : ""}>{item.kind === "refund" ? "+" : ""}{money(item.amount)}</b></div>)}
    </div>
  </div>;
}

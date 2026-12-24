import { useCallback, useEffect, useState } from "react";
import { ChevronRight, CircleCheck, Landmark, ListOrdered, Zap } from "lucide-react";
import { apiFetch as fetch } from "@/lib/archive-fetch";
import { useRouter, useSearchParams } from "@/lib/archive-navigation";
import Modal from "@/components/ui/Modal";
import { withdrawalQuote } from "@/lib/withdrawals";
import { parisDay, shiftDay } from "@/lib/vtc-dates";
import PageHead from "@/components/driver/PageHead";

const euro = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value) || 0);
const text = (day, options) => new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const upper = (value) => value.charAt(0).toUpperCase() + value.slice(1);
const MOVES = { topup: "Recharge", ride_payment: "Paiement de course", ride_earning: "Gain de course", tip: "Pourboire", refund: "Remboursement", cancellation_fee: "Frais d’annulation", payout: "Virement vers votre banque", payout_fee: "Frais de retrait", payout_reversal: "Virement refusé, recrédité", cash_commission: "Commission, course en espèces" };

function state(payout) {
  const bank = payout.bank?.bank_status;
  if (["failed", "canceled", "reversed"].includes(bank) || payout.status === "failed") return ["Refusé, recrédité", "rp-bad"];
  if (bank === "manual_review") return ["Vérification en cours", "rp-warn"];
  if (bank ? bank === "paid" : payout.status === "paid") return ["Reçu", ""];
  return ["En route", "rp-warn"];
}

export default function Payouts() {
  const router = useRouter();
  const back = useSearchParams().get("payout");
  const [status, setStatus] = useState(null), [error, setError] = useState(""), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [asking, setAsking] = useState(false), [amount, setAmount] = useState("");
  const [all, setAll] = useState(false), [moves, setMoves] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/drivers/me/payouts");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setStatus(data); setError("");
    } catch { setError("Impossible de charger vos virements."); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!back) return;
    setNote(back === "done" ? "Coordonnées envoyées. La banque les vérifie." : "Ajout du compte interrompu. Vous pouvez reprendre quand vous voulez.");
    router.replace("/driver/wallet");
  }, [back, router]);

  async function act(action) {
    if (busy) return;
    setBusy(true); setError(""); setNote("");
    try {
      const res = await fetch("/api/drivers/me/payouts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, amount }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Une erreur est survenue");
      if (action === "onboard") { window.location.href = data.url; return; }
      setAsking(false); setAmount(""); setNote("Demande envoyée. L’équipe la valide avant l’envoi.");
      void load();
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function showMoves() {
    setMoves([]);
    try { const res = await fetch("/api/wallet"); const data = await res.json(); if (res.ok) setMoves(data.transactions || []); } catch { /* La liste reste vide hors réseau. */ }
  }

  if (!status) return <main className="rp drv-rp"><PageHead title="Virements" /><p className={error ? "rp-bad" : "rp-note"} role="status">{error || "Chargement…"}</p>{error && <button type="button" className="rp-btn" onClick={load}>Réessayer</button>}</main>;

  const today = parisDay(), monday = parisDay(status.nextPayoutAt);
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(monday, i - 6));
  const left = Math.round((Date.parse(monday) - Date.parse(today)) / 86400000);
  const pending = status.withdrawals?.requests?.find((row) => ["pending", "processing"].includes(row.status));
  const ready = status.configured && status.connected && status.detailsSubmitted && status.payoutsEnabled;
  const canAsk = ready && status.canCashOut && status.withdrawals?.available && !pending && status.balance >= 10;
  const why = !ready ? "Ajoutez d’abord votre compte bancaire" : status.balance < 10 ? "À partir de 10 € de solde" : "Bientôt disponible";
  let quote = null, problem = "";
  try { quote = withdrawalQuote(amount, status.balance); } catch (e) { problem = amount ? e.message : ""; }
  let full = null;
  try { full = withdrawalQuote(Number(status.balance).toFixed(2), status.balance); } catch { /* Solde trop bas. */ }
  return <main className="rp drv-rp">
    <PageHead title="Virements" />
    <section className="rp-card po-card">
      <small>{status.balance < 0 ? "À reprendre sur vos prochaines courses" : "Prochain virement"}</small>
      <div className="po-amount"><b className={status.balance < 0 ? "rp-bad" : ""}>{euro(status.balance)}</b><span>{left === 1 ? "demain" : `dans ${left} jours`}</span></div>
      <div className="po-days">{days.map((day) => <div key={day}><small>{text(day, { weekday: "narrow" })}</small><b className={day === monday ? "pay" : day === today ? "now" : ""}>{Number(day.slice(8))}</b></div>)}</div>
      <p><CircleCheck size={18} /><b>Virement gratuit</b><small>chaque lundi</small></p>
    </section>
    {error && <p role="alert" className="rp-bad">{error}</p>}
    {note && <p role="status" className="rp-ok">{note}</p>}
    <div className="rp-box rp-row"><Zap size={20} /><span className="rp-grow"><b>Sans attendre lundi</b><small>{pending ? `${euro(pending.debit)} · frais ${euro(pending.fee)}` : canAsk && full ? `Frais ${euro(full.fee)}` : why}</small></span>
      {pending ? <span className="po-wait">{pending.status === "pending" ? "En attente" : "En route"}</span> : <button type="button" className="rp-btn white po-ask" disabled={!canAsk || busy} onClick={() => { setAmount(Number(status.balance).toFixed(2).replace(".", ",")); setAsking(true); }}>Demander</button>}
    </div>
    <div className="rp-box">
      {status.configured && <button type="button" className="rp-row" disabled={busy} onClick={() => act("onboard")}><Landmark size={20} /><b className="rp-grow">Compte bancaire</b><small className={ready ? "" : "rp-warn"}>{!status.connected || !status.detailsSubmitted ? "Ajouter" : !status.payoutsEnabled ? "En vérification" : status.bankLast4 ? `•••• ${status.bankLast4}` : "Ajouté"}</small><ChevronRight size={18} /></button>}
      <button type="button" className="rp-row" onClick={showMoves}><ListOrdered size={20} /><b className="rp-grow">Mouvements du solde</b><ChevronRight size={18} /></button>
    </div>
    {status.payouts?.length > 0 && <>
      <h2 className="rp-title">Virements reçus{status.payouts.length > 3 && !all && <button type="button" className="po-all" onClick={() => setAll(true)}>Tout voir</button>}</h2>
      <div className="rp-box">{status.payouts.slice(0, all ? 100 : 3).map((payout) => { const [name, tone] = state(payout); return <div className="rp-row" key={payout.id}><span className="rp-ic"><Landmark size={19} /></span><span className="rp-grow"><b>{upper(text(parisDay(payout.created_at), { weekday: "long", day: "numeric", month: "long" }))}</b><small className={tone}>{name}{payout.fee > 0 ? ` · frais ${euro(payout.bank?.charged_fee_cents != null ? payout.bank.charged_fee_cents / 100 : payout.fee)}` : ""}</small></span><b>{euro(payout.amount)}</b></div>; })}</div>
    </>}
    <Modal open={asking} onClose={() => setAsking(false)} title="Sans attendre lundi" portal keyboardSafe><div className="rp-modal rv-goals">
      <label><span>Montant</span><input type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Montant à retirer" /><b>€</b></label>
      {quote ? <dl className="dp-list"><div><dt>Frais, au maximum</dt><dd>{euro(quote.fee)}</dd></div><div><dt>Vous recevez</dt><dd className="rp-ok">{euro(quote.amount)}</dd></div></dl> : problem && <p className="rp-warn">{problem}</p>}
      {error && <p role="alert" className="rp-bad">{error}</p>}
      <button type="button" className="rp-btn white" disabled={busy || !quote} onClick={() => act("request")}>{busy ? "Envoi…" : "Envoyer la demande"}</button>
      <p className="gd-note">L’équipe valide la demande. Le virement du lundi reste gratuit.</p>
    </div></Modal>
    <Modal open={moves !== null} onClose={() => setMoves(null)} title="Mouvements du solde" portal><div className="rp-modal">
      {moves?.length === 0 && <p className="rp-note">Aucun mouvement pour le moment.</p>}
      {moves?.length > 0 && <div className="rp-box">{moves.map((move) => <div className="rp-row" key={move._id}><span className="rp-grow"><b>{MOVES[move.type] || move.type}</b><small>{new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(move.ride?.date || move.createdAt))}{move.type === "cash_commission" && move.ride?.total ? ` · course ${euro(move.ride.total)}` : ""}</small></span><b className={move.amount > 0 ? "rp-ok" : ""}>{move.amount > 0 ? "+" : "−"}{euro(Math.abs(move.amount))}</b></div>)}</div>}
    </div></Modal>
  </main>;
}

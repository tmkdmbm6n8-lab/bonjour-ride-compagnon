import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Clock, CreditCard, Crown, Download, FileText, Percent, QrCode, TrainFront } from "lucide-react";
import PageHead from "@/components/driver/PageHead";
import { apiFetch } from "@/lib/archive-fetch";
import PayFrame from "@/components/payments/PayFrame";

const euro = (cents) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);
const day = (iso) => (iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date(iso)) : "");

/** Abonnement Gold géré entièrement ici : état, prix, prochain paiement, carte, factures, résiliation. */
export default function GoldAccount({ name = "", onBack }) {
  const [account, setAccount] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [bills, setBills] = useState(false);

  const act = useCallback(async (body) => {
    setBusy(true); setError(""); setInfo(""); setLeaving(false);
    try {
      const call = async (options) => {
        const response = await apiFetch("/api/drivers/me/gold/account", options);
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "La facturation est indisponible.");
        return result;
      };
      let result;
      try { result = await call({ method: "POST", body: JSON.stringify(body) }); }
      catch (e) { if (body.action !== "refresh") throw e; result = await call(); }
      setForm(result.form || null);
      if (result.account) setAccount(result.account);
      setInfo(result.message || "");
    } catch (e) { setError(e.message); }
    setBusy(false);
  }, []);
  useEffect(() => { void act({ action: "refresh" }); }, [act]);

  const page = (content) => <main className="rp drv-rp"><PageHead title="Gold" onBack={onBack} />{content}</main>;
  if (!account) return page(error
    ? <div role="alert"><p>{error}</p><button type="button" className="rp-btn" onClick={() => act({ action: "refresh" })}>Réessayer</button></div>
    : <p className="rp-note" role="status">Chargement…</p>);

  const { status, included, card } = account;
  const price = euro(account.monthlyCents);
  const ending = account.canceling && account.gold;
  const subscribed = ["trialing", "active", "past_due"].includes(status);
  // Accès sans abonnement payant : rien à payer ni à résilier.
  const free = included && !subscribed;
  const member = subscribed || free;
  const benefits = [
    [QrCode, "0 % sur vos clients favoris", ""],
    !free && [Percent, "5 % sur les autres courses", member ? "" : "Au lieu de 10 %"],
    [Clock, "45 secondes pour vous seul", member ? "" : "Quand un client favori commande"],
    [TrainFront, "Gare et aéroport en direct", member ? "" : "Arrivées et départs des trains et avions"],
  ].filter(Boolean);
  const label = free ? "Actif" : ending ? "Résilié" : { trialing: "Essai gratuit", active: "Actif", past_due: "Paiement refusé" }[status];
  const tint = status === "past_due" ? "#ff5c5c" : ending ? "#e9a23b" : "#3fbf87";
  const sentence = free ? ""
    : account.apple ? `Actif jusqu’au ${day(account.endsAt)}. Abonnement géré par Apple.`
    : ending ? `Actif jusqu’au ${day(account.endsAt)}, puis plus aucun prélèvement.`
    : status === "trialing" ? (account.renewsAt ? `Gratuit jusqu’au ${day(account.renewsAt)}, puis ${price} par mois.` : `Gratuit jusqu’au ${day(account.endsAt)}.`)
    : status === "active" ? `Prochain paiement le ${day(account.renewsAt)}`
    : status === "past_due" ? "Votre banque a refusé le dernier paiement. Changez de carte pour garder Gold."
    : "Sans engagement";
  // Acheté dans l'app iPhone : carte, factures et résiliation sont chez Apple.
  const byApple = account.apple === true;

  if (form) return page(<>
    <PayFrame key={form.clientSecret} form={form} button={form.type === "setup" ? "Enregistrer la carte" : `Payer ${price} par mois`}
      onDone={(paymentMethodId) => { setForm(null); void act(form.type === "setup" ? { action: "card-save", paymentMethodId } : { action: "refresh" }); }} />
    <button type="button" className="rp-btn" onClick={() => setForm(null)}>Retour</button>
  </>);

  return page(<>
    <section className="gd-card"><Crown className="gd-mark" aria-hidden="true" />
      <div><b>StrasDrive <em>Gold</em></b>{member ? <span className="gd-tag" style={{ color: tint, background: `${tint}2b` }}>{label}</span> : <Crown size={22} aria-hidden="true" />}</div>
      <div><b className="gd-main">{member ? name || "Membre Gold" : `${price} par mois`}</b>{sentence && <small>{sentence}</small>}</div>
    </section>
    {error && <p role="alert" className="rp-bad">{error}</p>}
    {info && <p role="status" className="rp-ok">{info}</p>}
    {member && <h2 className="rp-title">Vos avantages</h2>}
    <div className="rp-box">{benefits.map(([Icon, title, text]) => <div key={title} className="rp-row gd-row"><Icon size={20} aria-hidden="true" /><span className="rp-grow"><b>{title}</b>{text && <small>{text}</small>}</span></div>)}</div>
    {!member && <>
      <button type="button" className="rp-btn white" disabled={busy} onClick={() => act({ action: "start" })}>{busy ? "Un instant…" : account.trialAvailable ? `Essayer ${account.trialDays} jours gratuits` : `Activer Gold · ${price} par mois`}</button>
      <p className="gd-note">{account.trialAvailable ? <>Sans carte. Ensuite {price} par mois.<br />Commission réduite dès le premier paiement.</> : "Sans engagement, résiliable ici à tout moment."}</p>
    </>}
    {!byApple && (subscribed || account.invoices?.length > 0) && <div className="rp-box">
      {subscribed && <button type="button" className="rp-row" disabled={busy} onClick={() => act({ action: "card" })}><CreditCard size={20} /><b className="rp-grow">Carte</b><small>{card ? `${card.brand} •••• ${card.last4}` : "Ajouter"}</small><ChevronRight size={18} /></button>}
      {account.invoices?.length > 0 && <button type="button" className="rp-row" aria-expanded={bills} onClick={() => setBills(!bills)}><FileText size={20} /><b className="rp-grow">Factures</b><small>{account.invoices.length}</small><ChevronRight size={18} style={bills ? { transform: "rotate(90deg)" } : undefined} /></button>}
      {bills && account.invoices.map((f) => <a key={f.id} href={f.pdf || undefined} target="_blank" rel="noreferrer" className="rp-row"><span className="rp-grow"><b>{day(f.createdAt)}</b><small className={f.status === "paid" ? "" : "rp-bad"}>{f.status === "paid" ? "Payée" : "À payer"}</small></span><b>{euro(f.cents)}</b>{f.pdf && <Download size={17} aria-label="Télécharger" />}</a>)}
    </div>}
    {byApple && <p className="gd-note">Pour le changer ou l’arrêter : Réglages de l’iPhone, votre nom, Abonnements.</p>}
    {subscribed && !byApple && (account.canceling ? <button type="button" className="rp-btn white" disabled={busy} onClick={() => act({ action: "resume" })}>Reprendre mon abonnement</button>
      : leaving ? <section className="rp-card" role="alert"><p>Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.</p>
        <div className="resa-actions"><button type="button" className="rp-btn white" onClick={() => setLeaving(false)}>Garder Gold</button><button type="button" className="rp-btn danger" disabled={busy} onClick={() => act({ action: "cancel" })}>Résilier</button></div>
      </section> : <button type="button" className="rp-btn text danger" disabled={busy} onClick={() => setLeaving(true)}>Résilier</button>)}
  </>);
}

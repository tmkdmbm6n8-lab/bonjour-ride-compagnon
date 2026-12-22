import { useCallback, useEffect, useState } from "react";
import { Clock, CreditCard, Crown, Download, Percent, Plane, QrCode, Star, TrainFront, Users } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import PayFrame from "@/components/payments/PayFrame";

const euro = (cents) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(cents / 100);
const day = (iso) => (iso ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeZone: "Europe/Paris" }).format(new Date(iso)) : "");

/** Abonnement Gold géré entièrement ici : état, prix, prochain paiement, carte, factures, résiliation. */
export default function GoldAccount() {
  const [account, setAccount] = useState(null);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [all, setAll] = useState(false);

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

  if (!account) return error
    ? <div role="alert"><p>{error}</p><button type="button" className="btn btn-secondary mt-2" onClick={() => act({ action: "refresh" })}>Réessayer</button></div>
    : <p role="status">Chargement de votre abonnement…</p>;

  const { status, included, card } = account;
  const price = euro(account.monthlyCents);
  const ending = account.canceling && account.gold;
  const subscribed = ["trialing", "active", "past_due"].includes(status);
  // Gold offert, sans abonnement payant à côté : rien à payer ni à résilier.
  const free = included && !subscribed;
  const benefits = [
    [QrCode, "0 % sur vos clients favoris", included ? "Aucune commission quand un client qui vous a mis en favori voyage avec vous." : "Aucune commission quand un client qui vous a mis en favori voyage avec vous, dès le premier paiement."],
    !free && [Percent, "5 % sur les autres courses", "Au lieu de 10 % sans Gold, dès le premier paiement."],
    [Clock, "45 secondes rien que pour vous", "La demande d’un client favori vous est proposée à vous seul en premier."],
    [Users, "Votre clientèle à vous", "Partagez votre QR code : vos clients favoris vous retrouvent en premier."],
    [TrainFront, "Trafic en direct", "Arrivées des trains et des avions, pour savoir où aller et quand."],
    [Plane, "Courses avec retour possible", "Des courses vers la gare ou l’aéroport, au moment des arrivées. Le retour dépend des réservations."],
    included && [Star, "Vous passez en premier", "Votre compte est prioritaire : une nouvelle course vous est proposée avant les autres si vous êtes à portée."],
    free && [Percent, "10 % sur les autres courses", "La commission normale. Les 5 % sont réservés à l’abonnement payant."],
  ].filter(Boolean);
  const label = free ? "Actif" : ending ? "Résilié" : { trialing: "Essai gratuit", active: "Actif", past_due: "Paiement refusé" }[status] || "Inactif";
  const tint = status === "past_due" ? "#ff5c5c" : ending ? "#e9a23b" : account.gold || free ? "#3fbf87" : "#a4a9b4";
  const sentence = free ? "Gold est offert sur votre compte : aucun prélèvement."
    : ending ? `Actif jusqu’au ${day(account.endsAt)}, puis plus aucun prélèvement.`
    : status === "trialing" ? (account.renewsAt ? `Gratuit jusqu’au ${day(account.renewsAt)}, puis ${price} par mois.` : `Gratuit jusqu’au ${day(account.endsAt)}.`)
    : status === "active" ? `Prochain paiement de ${price} le ${day(account.renewsAt)}.`
    : status === "past_due" ? "Votre banque a refusé le dernier paiement. Changez de carte pour garder Gold."
    : "Développez votre clientèle privée et retrouvez vos clients favoris en priorité.";

  if (form) return <div className="flex-col gap-3">
    <PayFrame key={form.clientSecret} form={form} button={form.type === "setup" ? "Enregistrer la carte" : `Payer ${price} par mois`}
      onDone={(paymentMethodId) => { setForm(null); void act(form.type === "setup" ? { action: "card-save", paymentMethodId } : { action: "refresh" }); }} />
    <button type="button" className="btn btn-secondary" onClick={() => setForm(null)}>Retour</button>
  </div>;

  return <div className="flex-col gap-3">
    <section className="drv-panel">
      <div className="flex items-center justify-between"><Crown size={22} aria-hidden="true" />
        <span style={{ color: tint, background: `${tint}24`, borderRadius: 99, padding: "6px 12px", fontSize: 13, fontWeight: 700 }}>{label}</span></div>
      <p style={{ fontSize: 32, fontWeight: 700, marginTop: 8 }}>{free ? "Offert" : price}{!free && <small className="muted" style={{ fontSize: 15, fontWeight: 400 }}> par mois</small>}</p>
      <p className="muted">{sentence}</p>
    </section>
    {subscribed && <section className="drv-panel flex items-center gap-3">
      <CreditCard size={20} color="#20c6ff" aria-hidden="true" />
      <div className="flex-1"><strong>{card ? `${card.brand} •••• ${card.last4}` : "Aucune carte"}</strong>
        <p className="small muted">{card ? `Expire ${card.expMonth}/${card.expYear}` : "Ajoutez-en une pour continuer après l’essai"}</p></div>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => act({ action: "card" })}>{card ? "Changer" : "Ajouter"}</button>
    </section>}
    {error && <p role="alert" style={{ color: "#ff5c5c" }}>{error}</p>}
    {info && <p role="status" style={{ color: "#3fbf87" }}>{info}</p>}
    {!free && (!subscribed ? <>
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "start" })}>
        {busy ? "Un instant…" : account.trialAvailable ? `Essayer ${account.trialDays} jours gratuits` : `Activer Gold · ${price} par mois`}</button>
      <p className="small muted">{account.trialAvailable ? `Sans carte. Ensuite ${price} par mois si vous en ajoutez une.` : "Sans engagement, résiliable ici à tout moment."}</p>
    </> : account.canceling ? <button type="button" className="btn btn-primary" disabled={busy} onClick={() => act({ action: "resume" })}>Reprendre mon abonnement</button>
      : leaving ? <section className="drv-panel" role="alert">
        <p>Vous gardez Gold jusqu’à la fin de la période en cours. Rien ne sera prélevé ensuite.</p>
        <div className="flex gap-2 mt-3"><button type="button" className="btn btn-secondary flex-1" onClick={() => setLeaving(false)}>Garder Gold</button>
          <button type="button" className="btn btn-danger flex-1" disabled={busy} onClick={() => act({ action: "cancel" })}>Résilier</button></div>
      </section> : <button type="button" className="btn btn-secondary" style={{ color: "#ff5c5c" }} disabled={busy} onClick={() => setLeaving(true)}>Résilier</button>)}
    {included && subscribed && <p className="small muted">Gold est aussi offert sur votre compte. Si vous résiliez, vous gardez 0 % sur vos clients favoris, mais plus les 5 % sur les autres courses.</p>}
    <section><h3 className="drv-help-title">{account.gold || free ? "Vos avantages" : "Ce que Gold vous apporte"}</h3><div className="drv-panel flex-col gap-4">
      {benefits.map(([Icon, title, text]) => <div key={title} className="flex gap-3"><span className="drv-menu-icon"><Icon size={20} aria-hidden="true" /></span><span className="flex-1"><strong>{title}</strong><br /><small className="muted">{text}</small></span></div>)}
    </div></section>
    {account.invoices?.length > 0 && <section className="drv-panel"><h3>Factures</h3>
      {account.invoices.slice(0, all ? 100 : 4).map((f) => <a key={f.id} href={f.pdf || undefined} target="_blank" rel="noreferrer" className="flex items-center gap-3" style={{ padding: "12px 0", borderTop: "1px solid rgba(255,255,255,.08)", marginTop: 8 }}>
        <span className="flex-1"><strong>{day(f.createdAt)}</strong><br /><small style={{ color: f.status === "paid" ? "#a4a9b4" : "#ff5c5c" }}>{f.status === "paid" ? "Payée" : "À payer"}</small></span>
        <strong>{euro(f.cents)}</strong>{f.pdf && <Download size={17} aria-label="Télécharger" />}</a>)}
      {account.invoices.length > 4 && !all && <button type="button" className="btn btn-secondary mt-2" onClick={() => setAll(true)}>Voir toutes les factures</button>}
    </section>}
  </div>;
}

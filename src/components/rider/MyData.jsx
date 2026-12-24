import ErrorCard from "@/components/ui/ErrorCard";
import { useEffect, useState } from "react";
import { Bell, Camera, Car, ChevronRight, CreditCard, Download, FileText, MapPin, MessageCircle, Trash2, UserRound } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import { signOut } from "@/lib/archive-auth";
import { downloadPersonalData } from "@/lib/personal-data-export";
import Link, { useRouter } from "@/lib/archive-navigation";
import "@/styles/rider-pages.css";

const STATE = { granted: ["Autorisé", "rp-ok"], denied: ["Refusé", ""], prompt: ["À demander", ""], unknown: ["Non disponible", ""] };
const ASK = {
  location: () => new Promise((done) => navigator.geolocation.getCurrentPosition(done, done)),
  notifications: () => window.Notification?.requestPermission(),
  camera: async () => { const stream = await navigator.mediaDevices.getUserMedia({ video: true }); stream.getTracks().forEach((track) => track.stop()); },
};
async function permission(name) {
  if (name === "notifications" && window.Notification) return Notification.permission === "default" ? "prompt" : Notification.permission;
  try { return (await navigator.permissions.query({ name: name === "location" ? "geolocation" : name })).state; } catch { return "unknown"; }
}

function Row({ icon: Icon, title, text, onClick, danger, disabled }) {
  return <button type="button" className={`rp-row ${danger ? "rp-bad" : ""}`} onClick={onClick} disabled={disabled}><span className="rp-ic" style={danger ? { background: "#ff5c5c1f", color: "#ff5c5c" } : undefined}><Icon size={20} /></span><span className="rp-grow"><b>{title}</b><small>{text}</small></span><ChevronRight size={18} /></button>;
}

/** Autorisations, ce que StrasDrive garde, puis politique, téléchargement et suppression du compte. */
export default function MyData({ onPanel }) {
  const router = useRouter();
  const [states, setStates] = useState({});
  const [closing, setClosing] = useState(false);
  const [checks, setChecks] = useState(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const refresh = () => Promise.all(["location", "notifications", "camera"].map(async (name) => [name, await permission(name)])).then((all) => setStates(Object.fromEntries(all)));
  useEffect(() => { refresh(); }, []);
  async function ask(name) {
    setHint("");
    if (states[name] === "prompt") { try { await ASK[name](); } catch { /* Refus : l'état affiché suffit. */ } await refresh(); return; }
    setHint("Pour changer, ouvrez les réglages de votre navigateur, puis les autorisations de ce site.");
  }
  async function download() {
    setBusy("export"); setError("");
    try {
      const data = await downloadPersonalData(apiFetch);
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = `strasdrive-mes-donnees-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000); setSaved(true);
    } catch { setError("Le téléchargement a échoué. Réessayez."); }
    finally { setBusy(""); }
  }
  useEffect(() => {
    if (!closing) return;
    Promise.all([apiFetch("/api/riders/me/debts").then((r) => r.json()), apiFetch("/api/rides/active?view=rider").then((r) => r.json()), apiFetch("/api/riders/me/scheduled-requests").then((r) => r.json())])
      .then(([debts, active, plans]) => setChecks({ debt: (debts.debts || []).some((d) => d.dueCents > 0), ride: Boolean(active.ride), plans: (plans.requests || []).filter((r) => r.kind === "transport").length })).catch(() => setChecks({}));
  }, [closing]);
  async function remove() {
    if (!window.confirm("Supprimer définitivement votre compte ? C’est irréversible.")) return;
    setBusy("delete"); setError("");
    try {
      const res = await apiFetch("/api/users/me/deletion-request", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "La suppression a échoué. Réessayez.");
      try { await signOut(); } catch { /* Compte déjà supprimé. */ }
      window.location.replace("/");
    } catch (e) { setError(e.message); setBusy(""); }
  }
  const step = (ok, title, text) => <div className="rp-step"><i className={ok ? "ok" : "no"}>{ok ? "✓" : "!"}</i><div><b>{title}</b><small>{text}</small></div></div>;
  if (closing) return <div className="rp-modal">
    <div className="rp-card"><b style={{ fontSize: 18 }}>Avant de partir</b>
      {!checks ? <p className="rp-empty">Vérification…</p> : <div className="rp-steps">
        {step(!checks.debt, checks.debt ? "Un montant reste à payer" : "Rien à payer", checks.debt ? "Réglez-le avant de supprimer le compte" : "Votre solde est réglé")}
        {step(!checks.ride, checks.ride ? "Une course est en cours" : "Aucune course en cours", checks.plans ? `${checks.plans} réservation${checks.plans > 1 ? "s" : ""} à venir, annulée${checks.plans > 1 ? "s" : ""} avec le compte` : "Et aucune réservation à venir")}
        {step(saved, saved ? "Données téléchargées" : "Données non téléchargées", saved ? "Le fichier est sur votre appareil" : "Vous ne pourrez plus les récupérer")}</div>}
      {!saved && <button type="button" className="rp-btn" disabled={Boolean(busy)} onClick={download}><Download size={18} />{busy === "export" ? "Préparation…" : "Télécharger mes données"}</button>}</div>
    <h2 className="rp-title">Ce qui sera supprimé</h2>
    <div className="rp-box"><div className="rp-row"><span className="rp-grow">Profil, photo, cartes, favori et messages</span></div><div className="rp-row"><span className="rp-grow">Si vous avez déjà payé une course, le montant et la date restent dans nos comptes, sans votre nom.</span></div></div>
    {error && <ErrorCard text={error} />}
    <button type="button" className="rp-btn red" style={{ marginTop: 14 }} disabled={Boolean(busy) || !checks || checks.debt || checks.ride} onClick={remove}>{busy === "delete" ? "Suppression…" : "Supprimer mon compte"}</button>
    <button type="button" className="rp-btn text" onClick={() => { setClosing(false); setError(""); }}>Garder mon compte</button>
  </div>;
  return <div className="rp-modal">
    <h2 className="rp-title" style={{ marginTop: 0 }}>Autorisations</h2>
    <div className="rp-perms">{[["location", "Position", MapPin], ["notifications", "Notifications", Bell], ["camera", "Appareil photo", Camera]].map(([name, label, Icon]) => { const [text, tone] = STATE[states[name]] || STATE.unknown; return <button key={name} type="button" onClick={() => ask(name)}><Icon size={23} /><b>{label}</b><small className={tone}>{text}</small></button>; })}</div>
    {hint && <p className="rp-note" role="status">{hint}</p>}
    <h2 className="rp-title">Ce que nous gardons</h2>
    <div className="rp-box"><Row icon={UserRound} title="Mon profil" text="Nom, téléphone, e-mail" onClick={() => onPanel("profile")} /><Row icon={Car} title="Mes courses" text="Trajets, dates et prix" onClick={() => router.push("/rides")} /><Row icon={CreditCard} title="Mes paiements" text="Jamais votre numéro de carte" onClick={() => onPanel("cards")} /><Row icon={MessageCircle} title="Mes messages" text="Chauffeurs et assistance" onClick={() => onPanel("support")} /></div>
    <h2 className="rp-title">Ce que vous pouvez faire</h2>
    <div className="rp-box"><Link href="/privacy" className="rp-row"><span className="rp-ic"><FileText size={20} /></span><span className="rp-grow"><b>Politique de confidentialité</b><small>Ce que nous en faisons</small></span><ChevronRight size={18} /></Link>
      <Row icon={Download} title="Télécharger mes données" text={busy === "export" ? "Préparation du fichier…" : "Un fichier à garder"} disabled={Boolean(busy)} onClick={download} />
      <Row icon={Trash2} title="Supprimer mon compte" text="Définitif" danger onClick={() => setClosing(true)} /></div>
    {error && <ErrorCard text={error} />}
  </div>;
}

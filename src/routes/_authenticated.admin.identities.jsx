import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Camera, UserCheck } from "lucide-react";
import AdminLayout from "@/components/AdminLayout";
import AdminPage from "@/components/admin/AdminPage";
import { Avatar, Loading } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { apiFetch } from "@/lib/archive-fetch";

const day = (iso) => (iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "—");
async function call(query = "", body) {
  const res = await apiFetch(`/api/admin/identities${query}`, body ? { method: "POST", body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible");
  return data;
}
const Photo = ({ src, label }) => <figure style={{ margin: 0, textAlign: "center" }}><img src={src} alt={label} width={150} height={150} style={{ display: "block", borderRadius: 18, objectFit: "cover" }} /><figcaption className="tiny muted mt-1">{label}</figcaption></figure>;

function Card({ person, onAction, children, actions, refuse }) {
  const [note, setNote] = useState(null), [busy, setBusy] = useState(false);
  const run = async (body) => { setBusy(true); try { await onAction({ id: person.id, ...body }); } finally { setBusy(false); } };
  return <article className="card card-pad flex-col gap-3">
    <div><strong>{person.name || "Sans nom"}</strong><p className="small muted">{person.role === "driver" ? "Chauffeur" : person.role ? "Client" : "Compte"} · inscrit le {day(person.createdAt)}{person.reason && ` · ${person.reason}`}</p></div>
    <div className="flex wrap gap-3">{children}</div>
    <div className="flex wrap gap-2">
      {actions.map(([label, body]) => <button key={label} className="btn btn-primary" disabled={busy} onClick={() => run(body)}>{label}</button>)}
      {refuse && note === null && <button className="btn btn-secondary" disabled={busy} onClick={() => setNote("")}>Refuser</button>}
    </div>
    {refuse && note !== null && <form className="flex-col gap-2" onSubmit={(e) => { e.preventDefault(); run({ ...refuse, note }); }}>
      <label className="field">Raison, envoyée à la personne<textarea className="input" required minLength={3} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Visage pas assez visible, prénom manquant…" /></label>
      <div className="flex wrap gap-2"><button className="btn btn-secondary" disabled={busy}>Confirmer le refus</button><button type="button" className="btn btn-secondary" onClick={() => setNote(null)}>Annuler</button></div>
    </form>}
  </article>;
}

function Found({ person, onAction }) {
  const [name, setName] = useState(person.name);
  return <article className="card card-pad flex-col gap-3">
    <div className="flex items-center gap-3"><Avatar name={person.name} src={person.avatar} /><div><strong>{person.name}</strong><p className="small muted">{person.locked ? "Profil validé" : "Profil pas encore validé"} · inscrit le {day(person.createdAt)}</p></div></div>
    <form className="flex wrap gap-2" onSubmit={(e) => { e.preventDefault(); onAction({ id: person.id, action: "rename", name }); }}>
      <input className="input" aria-label="Nom corrigé" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} style={{ flex: "1 1 200px" }} />
      <button className="btn btn-secondary" disabled={name.trim().length < 2 || name.trim() === person.name}>Corriger le nom</button>
      {person.locked && <button type="button" className="btn btn-secondary" onClick={() => onAction({ id: person.id, action: "unlock" })}>Débloquer le profil</button>}
    </form>
  </article>;
}

function IdentitiesPage() {
  const toast = useToast();
  const [data, setData] = useState(null), [tab, setTab] = useState("accounts"), [term, setTerm] = useState(""), [found, setFound] = useState(null);
  const load = useCallback(() => call().then(setData).catch((e) => { toast(e.message, "error"); setData((d) => d || { accounts: [], photos: [] }); }), [toast]);
  useEffect(() => { void load(); }, [load]);
  const search = useCallback(async (text) => { try { setFound((await call(`?q=${encodeURIComponent(text)}`)).found); } catch (e) { toast(e.message, "error"); } }, [toast]);
  const act = async (body) => {
    try { await call("", body); toast("Enregistré", "success"); } catch (e) { toast(e.message, "error", 6000); }
    await load(); if (found && term) await search(term);
  };
  return <AdminLayout><AdminPage accent="#22d3ee" eyebrow="ACTIVITÉ" icon={UserCheck} title="Profils à valider"
    subtitle="Une fois validés, le nom et la photo ne peuvent plus être changés par la personne."
    actions={<button className="btn btn-secondary" onClick={load}>Actualiser</button>}
    kpis={data && [
      { label: "Nouveaux profils", value: `${data.accounts.length}${data.more ? "+" : ""}`, icon: UserCheck, tone: "amber", hint: tab === "accounts" ? "Affichés" : "Afficher", onClick: () => setTab("accounts") },
      { label: "Changements de photo", value: data.photos.length, icon: Camera, tone: "violet", hint: tab === "photos" ? "Affichés" : "Afficher", onClick: () => setTab("photos") },
    ]}>
    {!data ? <Loading /> : <div className="flex-col gap-4">
      {!data[tab].length && <p className="muted">Rien à valider.</p>}
      {tab === "accounts" ? data.accounts.map((p) => <Card key={p.id + p.name + p.avatar.length} person={p} onAction={act} actions={[["Valider le profil", { action: "approve", name: p.name, avatar: p.avatar }]]} refuse={{ action: "refuse" }}><Photo src={p.avatar} label="Photo du profil" /></Card>)
        : data.photos.map((p) => <Card key={p.id + p.at} person={p} onAction={act} actions={[["Accepter la nouvelle photo", { action: "accept_photo", at: p.at }]]} refuse={{ action: "refuse_photo", at: p.at }}><Photo src={p.avatar} label="Actuelle" /><Photo src={p.newAvatar} label="Demandée" /></Card>)}
      <form className="flex wrap gap-2 mt-4" onSubmit={(e) => { e.preventDefault(); search(term); }}>
        <input className="input" aria-label="Chercher un compte" placeholder="Corriger un nom : chercher un compte" value={term} onChange={(e) => setTerm(e.target.value)} style={{ flex: "1 1 220px" }} /><button className="btn btn-secondary" disabled={term.trim().length < 2}>Chercher</button>
      </form>
      {found && !found.length && <p className="muted">Aucun compte trouvé.</p>}
      {found?.map((p) => <Found key={p.id + p.name + p.locked} person={p} onAction={act} />)}
    </div>}
  </AdminPage></AdminLayout>;
}

export const Route = createFileRoute("/_authenticated/admin/identities")({ component: IdentitiesPage });

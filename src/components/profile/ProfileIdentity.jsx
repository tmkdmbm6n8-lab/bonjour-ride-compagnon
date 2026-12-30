import ErrorCard from "@/components/ui/ErrorCard";
import { useEffect, useRef, useState } from "react";
import { Camera, ChevronRight, Lock, Mail, Phone, UserRound } from "lucide-react";
import Modal from "@/components/ui/Modal";
import { Avatar, Loading } from "@/components/ui/bits";
import { useToast } from "@/components/ui/Toast";
import { supabase } from "@/integrations/supabase/client";
import { apiFetch } from "@/lib/archive-fetch";
import { useSession } from "@/lib/archive-auth";
import { LOCKED_NAME, PHOTO_REASONS } from "@/lib/identity";
import PhoneVerification from "./PhoneVerification";
import { PHONE_SMS_ENABLED } from "@/lib/phone-verification";
import "@/styles/rider-pages.css";
import "@/styles/profile-identity.css";

async function call(path, method = "GET", body) {
  const res = await apiFetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Action impossible, réessayez.");
  return data;
}

/** Carré de 256 px en JPEG, centré. */
function prepareAvatar(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), image = new Image();
    image.onload = () => {
      try {
        const size = Math.min(image.naturalWidth, image.naturalHeight);
        if (!size) throw new Error();
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 256;
        const g = canvas.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256);
        g.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2, size, size, 0, 0, 256, 256);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      } catch { reject(new Error("Impossible de préparer cette image.")); } finally { URL.revokeObjectURL(url); }
    };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Impossible de lire cette image.")); };
    image.src = url;
  });
}

function EmailChange({ onDone }) {
  const [email, setEmail] = useState(""), [sent, setSent] = useState(null), [code, setCode] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function run(job) { setBusy(true); setError(""); try { await job(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  const send = () => run(async () => { setSent(await call("/api/users/me/email/send", "POST", { email })); setCode(""); });
  const verify = () => run(async () => { const done = await call("/api/users/me/email/verify", "POST", { id: sent.id, code }); await onDone(done.email); });
  return <form className="rp-modal" onSubmit={(e) => { e.preventDefault(); if (sent) verify(); else send(); }}>
    <input className="rp-field" type="email" autoComplete="email" required aria-label="Nouvelle adresse e-mail" placeholder="Nouvelle adresse e-mail" value={email} onChange={(e) => { setEmail(e.target.value); setSent(null); }} />
    {sent && <><p className="rp-note">Un code a été envoyé à {sent.email}. Il est valable 10 minutes.</p><input className="rp-field" inputMode="numeric" autoComplete="one-time-code" maxLength={6} aria-label="Code reçu par e-mail" placeholder="Code à 6 chiffres" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} /></>}
    {error && <ErrorCard text={error} />}
    <button className="rp-btn white" disabled={busy || (sent ? code.length !== 6 : !email)}>{sent ? "Valider" : "Recevoir le code"}</button>
    {sent && <button type="button" className="rp-btn" disabled={busy} onClick={send}>Renvoyer le code</button>}
  </form>;
}

function NameChange({ name, onDone }) {
  const [value, setValue] = useState(name || ""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  async function save(event) {
    event.preventDefault(); setBusy(true); setError("");
    try { await onDone(value); } catch (e) { setError(e.message); setBusy(false); }
  }
  return <form className="rp-modal" onSubmit={save}>
    <input className="rp-field" autoComplete="name" required maxLength={100} aria-label="Nom et prénom" value={value} onChange={(e) => setValue(e.target.value)} />
    <p className="rp-note">Mettez votre vrai nom : il ne pourra plus être changé une fois validé.</p>
    {error && <ErrorCard text={error} />}
    <button className="rp-btn white" disabled={busy || value.trim().length < 2}>Enregistrer</button>
  </form>;
}

/** Mon profil : photo, nom, chiffres du client, puis les informations à toucher pour les modifier. */
export default function ProfileIdentity({ mode = "rider" }) {
  const toast = useToast(), { update } = useSession();
  const [user, setUser] = useState(null), [info, setInfo] = useState(null), [error, setError] = useState("");
  const [sheet, setSheet] = useState(""), [reason, setReason] = useState(""), [phone, setPhone] = useState(""), [uploading, setUploading] = useState(false);
  const file = useRef(null);
  const load = async () => {
    try {
      const [me, identity] = await Promise.all([call(`/api/users/me?view=${mode}`), call("/api/users/me/identity").catch(() => null)]);
      // Le profil s’affiche même si les vérifications ne répondent pas.
      setUser(me.user); setInfo(identity || { email: me.user.email }); setError("");
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!user || !info) return error ? <ErrorCard text={error} /> : <Loading label="Chargement du profil…" />;

  const pending = info.photoRequest?.status === "pending";
  async function upload(event) {
    const picked = event.target.files?.[0];
    event.target.value = "";
    if (!picked || uploading) return;
    setUploading(true);
    try {
      const res = await call("/api/users/me/avatar", "POST", { avatar: await prepareAvatar(picked), ...(info.locked ? { reason } : {}) });
      if (res.avatar) { setUser((u) => ({ ...u, avatar: res.avatar })); await update({ avatar: res.avatar }); toast("Photo mise à jour", "success"); }
      else toast("Demande envoyée. Votre photo actuelle reste affichée en attendant.", "success");
      setSheet(""); await load();
    } catch (e) { toast(e.message, "error"); } finally { setUploading(false); }
  }
  const touchPhoto = () => pending ? toast("Votre nouvelle photo est en cours de vérification.", "info") : info.locked ? (setReason(""), setSheet("photo")) : file.current?.click();
  async function patch(body, message) {
    const res = await call(`/api/users/me?view=${mode}`, "PATCH", body);
    setUser((u) => ({ ...u, ...res.user })); setSheet("");
    await update({ name: res.user.name }); toast(message, "success"); await load();
  }
  const row = (Icon, label, value, state, onClick, locked) => <button type="button" className="rp-row pi-row" onClick={onClick}>
    <span className="rp-ic"><Icon size={20} /></span>
    <span className="rp-grow"><small>{label}{state !== null && value && <i className={state ? "rp-ok" : "rp-warn"}>{state ? "Vérifié" : "À vérifier"}</i>}</small><b className={value ? "" : "pi-add"}>{value || "Ajouter"}</b></span>
    {locked ? <Lock size={17} aria-label="Validé, non modifiable" /> : <ChevronRight size={18} />}
  </button>;

  return <div className="rp-modal pi">
    <div className="pi-head">
      <button type="button" className="pi-photo" onClick={touchPhoto} disabled={uploading} aria-label={info.locked ? "Demander un changement de photo" : "Changer la photo"}>
        <Avatar name={user.name} src={user.avatar} size="lg" /><span>{uploading ? <span className="spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> : <Camera size={14} />}</span>
      </button>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} hidden />
      <div><h2>{user.name}</h2><p>Membre depuis {new Date(user.createdAt).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</p></div>
    </div>
    {pending && <p className="rp-note">Nouvelle photo en cours de vérification.</p>}
    {info.refused && <p role="status" className="rp-error">{info.refused.kind === "photo" ? "Nouvelle photo refusée" : "À corriger"} : {info.refused.note}</p>}
    {mode === "rider" && <div className="pi-stats"><div><b>{Number(user.rating?.average ?? 5).toFixed(2).replace(".", ",")}</b><small>Note</small></div><div><b>{info.rides === undefined ? "—" : Number(info.rides).toLocaleString("fr-FR")}</b><small>Courses</small></div></div>}
    <div className="rp-box">
      {row(UserRound, "Nom", user.name, info.locked ? true : null, () => setSheet("name"), info.locked)}
      {row(Phone, "Téléphone", user.phone, PHONE_SMS_ENABLED ? info.phoneVerified ?? null : null, () => { setPhone(user.phone || ""); setSheet("phone"); })}
      {row(Mail, "E-mail", info.email, info.emailVerified ?? null, () => setSheet("email"))}
    </div>
    <Modal open={sheet === "name"} onClose={() => setSheet("")} title="Nom et prénom" portal keyboardSafe>{info.locked ? <div className="rp-modal"><p>{LOCKED_NAME}</p></div> : <NameChange name={user.name} onDone={(name) => patch({ name }, "Nom enregistré")} />}</Modal>
    <Modal open={sheet === "phone"} onClose={() => setSheet("")} title="Téléphone" portal keyboardSafe><div className="rp-modal">
      <input className="rp-field" type="tel" autoComplete="tel" aria-label="Numéro de téléphone" placeholder="06 12 34 56 78" value={phone} onChange={(e) => setPhone(e.target.value)} />
      {!PHONE_SMS_ENABLED ? <button type="button" className="rp-btn white" disabled={!phone.trim() || phone === user.phone} onClick={() => patch({ phone }, "Numéro enregistré").catch((e) => toast(e.message, "error"))}>Enregistrer</button>
        : info.phoneVerified && phone === user.phone ? <p className="rp-note">Ce numéro est vérifié. Tapez-en un autre pour le changer.</p>
        : <PhoneVerification phone={phone} onVerified={(proof) => patch({ phone: proof.phone, phoneVerificationId: proof.id }, "Numéro vérifié").catch((e) => toast(e.message, "error"))} />}
    </div></Modal>
    <Modal open={sheet === "email"} onClose={() => setSheet("")} title="Adresse e-mail" portal keyboardSafe><EmailChange onDone={async () => { await supabase.auth.refreshSession().catch(() => {}); setSheet(""); toast("Adresse e-mail changée", "success"); await load(); }} /></Modal>
    <Modal open={sheet === "photo"} onClose={() => setSheet("")} title="Changer de photo" portal><div className="rp-modal">
      <p>Votre photo est validée. Vous pouvez demander un changement si votre apparence a beaucoup changé.</p>
      <div className="rp-box">{PHOTO_REASONS.map((text) => <button type="button" key={text} className="rp-row pi-reason" aria-pressed={reason === text} onClick={() => setReason(text)}><b className="rp-grow">{text}</b><i /></button>)}</div>
      <button type="button" className="rp-btn white" disabled={!reason || uploading} onClick={() => file.current?.click()}>{uploading ? "Envoi…" : "Choisir la nouvelle photo"}</button>
    </div></Modal>
  </div>;
}

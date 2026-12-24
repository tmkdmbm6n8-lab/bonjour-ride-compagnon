import ErrorCard from "@/components/ui/ErrorCard";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUp, Car, ChevronRight, CreditCard, MessagesSquare, ShoppingBag, UserRound } from "lucide-react";
import { money } from "@/components/ui/bits";
import TypingDots, { humanFollows } from "@/components/ui/TypingDots";
import Modal from "@/components/ui/Modal";
import SwipeInboxItem from "@/components/driver/SwipeInboxItem";
import useRiderInbox, { dropRow, isUnread, markRead, putRow } from "@/hooks/useRiderInbox";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

const TOPICS = [["Une course", "Trajet, chauffeur, retard", Car, true], ["Un paiement", "Prix, reçu, carte", CreditCard, true], ["Objet oublié", "Dans la voiture", ShoppingBag, true], ["Mon compte", "Profil, connexion", UserRound, false]];
const iconFor = (subject) => TOPICS.find(([name]) => String(subject || "").startsWith(name))?.[2] || MessagesSquare;
const stateOf = (row) => row.status === "resolved" ? ["Terminé", ""] : row.waitingHuman ? ["Transmis", ""] : row.messages?.at(-1)?.from === "admin" ? ["Répondu", "rp-ok"] : ["En attente", ""];
const short = (address) => String(address || "Course").split(",")[0];
const total = (ride) => money((ride.status === "completed" ? (ride.fare?.total || 0) + (ride.tip?.amount || 0) : ride.fare?.cancellationFee) || 0);
const stamp = (at) => at ? new Date(at).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const rideText = (ride) => `${short(ride.dropoff?.address)}, ${new Date(ride.completedAt || ride.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })}`;

function RideLine({ ride, hint, onClick }) {
  const at = new Date(ride.completedAt || ride.createdAt);
  return <button type="button" className="rp-row" onClick={onClick}><span className="rp-date"><b>{at.getDate()}</b><span>{at.toLocaleDateString("fr-FR", { month: "short" })}</span></span><span className="rp-grow">{hint && <small>{hint}</small>}<b>{short(ride.dropoff?.address)} · {total(ride)}</b>{!hint && <small>{at.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}{ride.driver?.name ? ` · avec ${ride.driver.name}` : ""}</small>}</span><ChevronRight size={18} /></button>;
}

/** Inbox du client : choisir son problème, la course concernée, puis écrire. `start` ouvre directement une demande. */
export default function HelpDesk({ start = null }) {
  const { rows, read, error: listError, reload: load } = useRiderInbox();
  const [target, setTarget] = useState(null); // conversation à supprimer
  const [deleting, setDeleting] = useState(false);
  const [rides, setRides] = useState([]);
  const [step, setStep] = useState(start ? { topic: start.topic, about: start.about, text: start.text } : null); // {topic, needsRide} puis {topic, about}
  const [openId, setOpenId] = useState("");
  const [text, setText] = useState(start?.text || "");
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const end = useRef(null);
  useEffect(() => {
    load();
    apiFetch("/api/rides?page=1&limit=10&view=rider").then((res) => res.json()).then((data) => setRides((data.rides || []).filter((ride) => ["completed", "cancelled"].includes(ride.status)))).catch(() => {});
  }, [load]);
  useEffect(() => { if (!openId) return undefined; const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [openId, load]);
  const open = rows?.find((row) => row.id === openId);
  useEffect(() => { if (open) markRead(open); }, [open]);
  async function remove() {
    setDeleting(true); setError("");
    try {
      const res = await apiFetch("/api/users/me/support", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: target.id, expectedUpdatedAt: target.updatedAt }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Suppression impossible");
      dropRow(target.id);
    } catch (e) { setError(e.message); }
    finally { setDeleting(false); setTarget(null); }
  }
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [openId, open?.messages?.length, pending]);
  // Écran affiché : une réponse tardive ne ramène pas sur une conversation que l’on a quittée.
  const shown = useRef(null);
  shown.current = openId || step;
  async function send(event) {
    event.preventDefault();
    const message = text.trim();
    if (pending || !message) return;
    // Le message s’affiche et le champ se vide tout de suite ; l’envoi continue derrière.
    setPending(message); setText(""); setError("");
    try {
      const res = await apiFetch("/api/users/me/support", { method: "POST", body: JSON.stringify(open ? { id: open.id, text: message } : { subject: step.about ? `${step.topic} — ${step.about}` : step.topic, text: message }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Envoi impossible. Réessayez.");
      if (data.thread?.id) {
        putRow(data.thread);
        if (shown.current === (open?.id || step)) { setStep(null); setOpenId(data.thread.id); }
      }
      load();
    } catch (e) { setError(e.message); setText((typed) => typed || message); }
    finally { setPending(""); }
  }
  const back = () => { setStep(null); setOpenId(""); setText(""); setError(""); };
  const title = (name) => <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}><button type="button" className="rp-round" onClick={back} aria-label="Retour"><ArrowLeft size={20} /></button><b style={{ fontSize: 17 }}>{name}</b></div>;
  const write = <form className="rp-write" onSubmit={send}><textarea rows={1} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Votre message" aria-label="Votre message" /><button type="submit" className="rp-round white" disabled={Boolean(pending) || !text.trim()} aria-label="Envoyer"><ArrowUp size={20} /></button></form>;
  const waiting = <>{pending && <div className="rp-bubble me">{pending}<small>Envoi</small></div>}{pending && !humanFollows(open) && <div className="rp-bubble"><TypingDots /></div>}<span ref={end} /></>;
  if (open) return <div className="rp-modal">{title(open.subject)}
    {(open.messages || []).map((m, i) => <div key={m.id || i} className={`rp-bubble ${m.from === "admin" ? "" : "me"}`}>{m.text}<small>{m.bot ? "Assistant automatique · " : m.from === "admin" ? "Responsable StrasDrive · " : ""}{stamp(m.createdAt)}</small></div>)}
    {waiting}{error && <ErrorCard text={error} />}{write}</div>;
  if (step?.needsRide) return <div className="rp-modal">{title(step.topic)}<h2 className="rp-title">Quelle course ?</h2><div className="rp-box">{rides.map((ride) => <RideLine key={ride.id} ride={ride} onClick={() => setStep({ topic: step.topic, about: rideText(ride) })} />)}<button type="button" className="rp-row" onClick={() => setStep({ topic: step.topic })}><span className="rp-grow"><b>Une autre course, ou aucune</b></span><ChevronRight size={18} /></button></div></div>;
  if (step) return <div className="rp-modal">{title(step.topic)}{step.about && <p className="rp-note" style={{ margin: "0 4px 8px" }}><Car size={18} />{step.about}</p>}<div className="rp-bubble">{step.topic === "Objet oublié" ? "Décrivez l’objet et l’endroit où vous étiez assis. L’assistant automatique note tout, puis un responsable contacte votre chauffeur." : "Expliquez-nous ce qui s’est passé. L’assistant automatique vous répond tout de suite, et un responsable reprend si besoin."}<small>Assistant automatique</small></div>{waiting}{error && <ErrorCard text={error} />}{write}</div>;
  return <div className="rp-modal">
    <h2 className="rp-title">De quoi s’agit-il ?</h2>
    <div className="dp-tiles">{TOPICS.map(([name, , Icon, needsRide]) => <button key={name} type="button" onClick={() => setStep({ topic: name, needsRide: needsRide && rides.length > 0 })}><Icon size={21} aria-hidden="true" /><b>{name}</b></button>)}</div>
    {rows === null && <p className="rp-empty" role="status">Chargement…</p>}
    {rows?.length > 0 && <><h2 className="rp-title">Vos échanges</h2>
      <div className="rp-box ib-list">{rows.map((row) => { const Icon = iconFor(row.subject), last = row.messages?.at(-1), [state, tone] = stateOf(row); return <SwipeInboxItem key={row.id} label={row.subject} onDelete={() => { setTarget(row); setError(""); }}>
        <button type="button" className={`rp-row${isUnread(row, read) ? " unread" : ""}`} onClick={() => setOpenId(row.id)}><span className="rp-ic"><Icon size={19} /></span><span className="rp-grow"><b>{row.subject.split(" — ")[0]}</b><small>{last?.from === "admin" ? "" : "Vous : "}{last?.text}</small></span><small className={tone}>{state}</small></button>
      </SwipeInboxItem>; })}</div></>}
    <p className="rp-note">Pour une urgence, appelez le 17, le 15 ou le 112.</p>
    {(error || listError) && <ErrorCard text={error || listError} />}
    <Modal open={Boolean(target)} onClose={() => { if (!deleting) setTarget(null); }} title="Supprimer cette conversation ?" portal sheetOnMobile={false} closable={!deleting}>
      <p>Elle disparaît de votre Inbox. StrasDrive garde sa copie, et une nouvelle réponse la fera réapparaître.</p>
      <div className="flex gap-2 mt-4">
        <button type="button" className="btn btn-secondary flex-1" disabled={deleting} onClick={() => setTarget(null)}>Annuler</button>
        <button type="button" className="btn btn-primary flex-1" disabled={deleting} onClick={remove}>{deleting ? "Suppression…" : "Supprimer"}</button>
      </div>
    </Modal>
  </div>;
}

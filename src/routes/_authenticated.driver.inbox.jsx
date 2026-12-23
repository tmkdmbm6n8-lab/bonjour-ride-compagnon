import SwipeInboxItem from "@/components/driver/SwipeInboxItem";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Car, ChevronLeft, ChevronRight, FileText, MapPin, MessagesSquare, Plus, Route as RouteIcon, Send, Shield, ShieldAlert, ShieldCheck, UserRound, Wallet } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import useDriverData from "@/hooks/useDriverData";
import { apiFetch } from "@/lib/archive-fetch";
import { useSession } from "@/lib/archive-auth";
import Modal from "@/components/ui/Modal";
import { Loading } from "@/components/ui/bits";
import WriteTeam from "@/components/driver/WriteTeam";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

const TOPICS = [
  ["Une course", "Course et prise en charge", RouteIcon], ["Un virement", "Portefeuille et virement", Wallet], ["Mes documents", "Documents professionnels", FileText],
  ["Mon véhicule", "Véhicule et gamme", Car], ["Un passager", "Comportement d’un passager", UserRound], ["Autre chose", "Autre demande", Plus],
];
const iconFor = (subject) => /avertissement/i.test(subject) ? ShieldAlert : /oubli/i.test(subject) ? MapPin : TOPICS.find(([, value]) => value === subject)?.[2] || (/virement|paiement|portefeuille/i.test(subject) ? Wallet : /course|annulation/i.test(subject) ? RouteIcon : MessagesSquare);
const stateOf = (entry) => entry.status === "resolved" ? ["Terminé", ""] : entry.messages?.at(-1)?.from === "admin" ? ["Répondu", "rp-ok"] : ["En attente", ""];
const ORDER = ["mild", "medium", "severe", "critical"];
const day = (iso, month = "long") => new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month }).format(new Date(iso));

/** Trois boucliers, chacun de la couleur de son avertissement, puis toutes les informations. */
function Warnings({ open, warnings, onClose, onContest }) {
  const [picked, setPicked] = useState(null);
  useEffect(() => { if (open) setPicked(null); }, [open]);
  const shown = warnings.length === 1 ? warnings[0] : picked;
  const count = Math.min(3, warnings.length), stopped = warnings.some((item) => item.degree === "critical");
  const slots = Array.from({ length: 3 }, (_, i) => stopped ? "#b91c1c" : [...warnings].reverse()[i]?.color);
  return <Modal open={open} onClose={onClose} title={!warnings.length ? "Aucun avertissement" : warnings.length > 1 && !shown ? "Avertissements" : "Avertissement"} portal>
    <div className="rp-modal wn">
      <div className="wn-row">{slots.map((color, i) => <span key={i} style={color ? { color, background: `${color}33` } : undefined}>{color ? <ShieldAlert size={21} /> : <Shield size={21} />}</span>)}</div>
      <p className="wn-count">{stopped ? "Compte suspendu" : `${count} sur 3. À 3, le compte est suspendu.`}</p>
      {!shown && warnings.length > 1 && <div className="rp-box">{warnings.map((item) => <button type="button" key={item.id} className="rp-row" onClick={() => setPicked(item)}>
        <span className="wn-dot" style={{ color: item.color, background: `${item.color}33` }}><ShieldAlert size={20} /></span>
        <span className="rp-grow"><b>{item.reason}</b><small>{day(item.receivedAt, "short")} · {item.expiresAt ? `jusqu’au ${day(item.expiresAt, "short")}` : "sans limite"}</small></span>
        <b style={{ color: item.color, fontSize: 14 }}>{item.label}</b><ChevronRight size={17} />
      </button>)}</div>}
      {shown && <>
        <div className="rp-box wn-info"><b>{shown.reason}</b><p>Un signalement a été vérifié par notre équipe.</p>
          <dl className="dp-list"><div><dt>Reçu le</dt><dd>{day(shown.receivedAt)}</dd></div><div><dt>Gravité</dt><dd style={{ color: shown.color }}>{shown.label}</dd></div><div><dt>{shown.expiresAt ? "Disparaît le" : "Durée"}</dt><dd>{shown.expiresAt ? day(shown.expiresAt) : "Sans limite"}</dd></div></dl>
        </div>
        <button type="button" className="rp-btn white" onClick={() => onContest(shown)}>Contester</button>
        {warnings.length > 1 && <button type="button" className="rp-btn text" onClick={() => setPicked(null)}><ChevronLeft size={17} />Tous les avertissements</button>}
      </>}
    </div>
  </Modal>;
}

function InboxPage() {
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const hidden = useRef(new Map());
  const [page, setPage] = useState(1);
  const [entries, setEntries] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [read, setRead] = useState({});
  const [warningOpen, setWarningOpen] = useState(false);

  const { data: session } = useSession();
  const readKey = `strasdrive:inbox-read:${session?.user?.id || "account"}`;
  const { data, error, reload } = useDriverData(`/api/drivers/me/inbox?page=${page}`, 15000);
  const { data: warningData } = useDriverData("/api/drivers/me/warnings", 15000);
  const warnings = warningData?.warnings || [];
  const worst = [...warnings].sort((a, b) => ORDER.indexOf(b.degree) - ORDER.indexOf(a.degree))[0];
  const [write, setWrite] = useState(null);

  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(readKey) || "{}");
      setRead(stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {});
    } catch {
      setRead({});
    }
  }, [readKey]);

  useEffect(() => {
    if (!data) return;
    const next = [
      ...data.threads.map((thread) => ({
        id: `support:${thread.id}`,
        targetId: thread.id,
        kind: "support",
        category: "support",
        subject: thread.subject,
        messages: thread.messages,
        status: thread.status,
        updatedAt: thread.updatedAt,
      })),
    ];
    setEntries((previous) =>
      [...new Map([...(page === 1 ? [] : previous), ...next].map((item) => [item.id, item])).values()].filter(item => hidden.current.get(item.id) !== item.updatedAt).sort(
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
      ),
    );
  }, [data, page]);

  const selected = entries.find((entry) => entry.id === selectedId);
  const historyRef = useRef(null), followTail = useRef(true), openedThread = useRef(null);
  useEffect(() => {
    const isNewThread = openedThread.current !== selectedId;
    openedThread.current = selectedId;
    if (!selectedId) return;
    if (isNewThread) followTail.current = true;
    if (followTail.current && historyRef.current) historyRef.current.scrollTop = historyRef.current.scrollHeight;
  }, [selectedId, selected?.messages?.length]);

  function open(entry) {
    setSelectedId(entry.id);
    setText("");
    setSendError("");
    const next = { ...read, [entry.id]: entry.updatedAt };
    setRead(next);
    try {
      localStorage.setItem(readKey, JSON.stringify(next));
    } catch {}
  }

  async function send(event) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    setSendError("");
    try {
      const path = "/api/drivers/me/inbox/support";
      const response = await apiFetch(path, {
        method: "POST",
        body: JSON.stringify({ text, id: selected.targetId }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || "Envoi impossible");

      if (payload.thread) {
        const thread = payload.thread;
        const entry = {
          id: `support:${thread.id}`,
          targetId: thread.id,
          kind: "support",
          category: "support",
          subject: thread.subject,
          messages: thread.messages,
          status: thread.status,
          updatedAt: thread.updatedAt,
        };
        setEntries((old) => [entry, ...old.filter((item) => item.id !== entry.id)]);
        setSelectedId(entry.id);
      }
      followTail.current = true;
      setText("");
      reload();
    } catch (e) {
      setSendError(e.message);
    } finally {
      setSending(false);
    }
  }

  const visible = entries;
  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true); setDeleteError('');
    try {
      const response = await apiFetch('/api/drivers/me/inbox/support', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: deleteTarget.targetId, expectedUpdatedAt: deleteTarget.updatedAt }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Suppression impossible');
      hidden.current.set(deleteTarget.id, deleteTarget.updatedAt);
      setEntries(old => old.filter(item => item.id !== deleteTarget.id));
      if (selectedId === deleteTarget.id) setSelectedId(null);
      setDeleteTarget(null); reload();
    } catch (error) { setDeleteError(error.message); }
    finally { setDeleting(false); }
  }

  return (
    <main className="rp drv-rp">
      <div className="rp-head"><h1>Inbox</h1>
        <button type="button" className="rp-round" aria-label={warnings.length ? `${warnings.length} avertissement${warnings.length > 1 ? "s" : ""}` : "Aucun avertissement"} style={{ color: worst?.color || "#3fbf87" }} onClick={() => setWarningOpen(true)}>{worst ? <ShieldAlert size={21} /> : <ShieldCheck size={21} />}</button>
      </div>
      <h2 className="rp-title">De quoi s’agit-il ?</h2>
      <div className="dp-tiles">{TOPICS.map(([title, value, Icon]) => <button type="button" key={title} onClick={() => setWrite({ subject: value, title })}><Icon size={21} aria-hidden="true" /><b>{title}</b></button>)}</div>
      {error && <p className="rp-bad" role="alert">{error} <button type="button" className="rp-btn" onClick={reload}>Réessayer</button></p>}
      {!data && !entries.length && !error && <Loading label="Chargement des échanges…" />}
      {visible.length > 0 && <>
        <h2 className="rp-title">Vos échanges</h2>
        <div className="rp-box ib-list">{visible.map((entry) => {
          const Icon = iconFor(entry.subject), last = entry.messages?.at(-1), [state, tone] = stateOf(entry), unread = read[entry.id] !== entry.updatedAt && last?.from === "admin";
          return <SwipeInboxItem key={entry.id} label={entry.subject} onDelete={() => { setDeleteTarget(entry); setDeleteError(""); }}>
            <button type="button" className={`rp-row${unread ? " unread" : ""}`} onClick={() => open(entry)}>
              <span className="rp-ic"><Icon size={20} /></span>
              <span className="rp-grow"><b>{entry.subject}</b><small>{last?.from === "driver" ? "Vous : " : ""}{last?.text || "Nouvel échange"}</small></span>
              <small className={tone}>{state}</small>
            </button>
          </SwipeInboxItem>;
        })}</div>
      </>}
      {data?.hasMore && <button type="button" className="rp-btn" onClick={() => setPage((n) => n + 1)}>Voir les échanges plus anciens</button>}
      <Warnings open={warningOpen} warnings={warnings} onClose={() => setWarningOpen(false)} onContest={(item) => { setWarningOpen(false); setWrite({ subject: "Contester un avertissement", title: "Contester", intro: `Avertissement « ${item.reason} » (${item.label}) reçu le ${day(item.receivedAt)}.`, placeholder: "Expliquez pourquoi…" }); }} />
      <WriteTeam {...(write || {})} onClose={() => setWrite(null)} onSent={reload} />

      <Modal open={Boolean(deleteTarget)} onClose={() => { if (!deleting) setDeleteTarget(null); }} title="Supprimer cette conversation ?" portal keyboardSafe sheetOnMobile={false} closable={!deleting}>
        <p>Êtes-vous sûr de vouloir retirer cette conversation de votre Inbox ?</p>
        <p className="small muted mt-2">L’administration conserve sa copie. Une nouvelle réponse fera réapparaître la conversation.</p>
        {deleteError && <p role="alert" className="driver-notice mt-3">{deleteError}</p>}
        <div className="flex gap-2 mt-4">
          <button className="btn btn-secondary flex-1" disabled={deleting} onClick={() => setDeleteTarget(null)}>Annuler</button>
          <button className="btn btn-primary flex-1" disabled={deleting} onClick={confirmDelete}>{deleting ? 'Suppression…' : 'Supprimer'}</button>
        </div>
      </Modal>

      {/* ── Volet de conversation ── */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelectedId(null)}
        title={selected?.subject}
        maxWidth={620}
        fullScreen
        portal
        keyboardSafe
      >
        <div
          className="inbox-conversation admin-inbox-conversation"
        >
          <div className="inbox-messages drv-chat-box" ref={historyRef} onScroll={event => { const list = event.currentTarget; followTail.current = list.scrollHeight - list.scrollTop - list.clientHeight < 48; }} tabIndex={0} aria-label="Messages de la conversation">
            {selected?.messages.map((message) => (
              <div key={message.id} className={`drv-chat-bubble ${message.from === "driver" ? "mine" : "theirs"}`}>
                <div className="drv-chat-meta">
                  <span>
                    {message.bot
                      ? "Assistant automatique"
                      : message.from === "admin"
                      ? "Responsable StrasDrive"
                      : message.from === "driver"
                        ? "Vous"
                        : "Passager"}
                  </span>
                  {message.createdAt && (
                    <time>
                      {new Intl.DateTimeFormat("fr-FR", {
                        timeZone: "Europe/Paris",
                        hour: "2-digit",
                        minute: "2-digit",
                      }).format(new Date(message.createdAt))}
                    </time>
                  )}
                </div>
                <p>{message.text}</p>
              </div>
            ))}
          </div>

          {sendError && (
            <p role="alert" className="driver-notice">
              {sendError}
            </p>
          )}

            <form className="inbox-compose drv-chat-compose" onSubmit={send}>
              <textarea
                className="input drv-textarea"
                aria-label="Votre message"
                placeholder="Écrivez votre message…"
                rows={2}
                required
                maxLength={4000}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <button className="drv-cta-btn" aria-label={sending ? "Envoi en cours" : "Envoyer"} disabled={sending || !text.trim()}>
                <Send size={16} />
                <span>{sending ? "Envoi…" : "Envoyer"}</span>
              </button>
            </form>
        </div>
      </Modal>
    </main>
  );
}

export const Route = createFileRoute("/_authenticated/driver/inbox")({
  head: () => ({ meta: [{"title": "Inbox · StrasDrive"}, {"name": "description", "content": "Messagerie d’assistance entre les chauffeurs et l’administration StrasDrive."}, {"property": "og:title", "content": "Inbox · StrasDrive"}, {"property": "og:description", "content": "Messagerie d’assistance entre les chauffeurs et l’administration StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: () => (
    <DriverLayout>
      <InboxPage />
    </DriverLayout>
  ),
});

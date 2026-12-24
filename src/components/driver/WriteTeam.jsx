import ErrorCard from "@/components/ui/ErrorCard";
import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import Modal from "@/components/ui/Modal";
import TypingDots, { humanFollows } from "@/components/ui/TypingDots";
import { apiFetch } from "@/lib/archive-fetch";

const time = (iso) => iso ? new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "";
const author = (message) => message.bot ? "Assistant automatique" : message.from === "admin" ? "Responsable StrasDrive" : message.from === "driver" ? "Vous" : "Passager";

function Bubble({ who, at, mine, children }) {
  return <div className={`drv-chat-bubble ${mine ? "mine" : "theirs"}`}>{who && <div className="drv-chat-meta"><span>{who}</span>{at && <time>{at}</time>}</div>}{children}</div>;
}

/** Conversation avec l’équipe : le message s’affiche tout de suite, la réponse arrive au même endroit. */
export function TeamConversation({ thread: given, note, onThread }) {
  const [current, setCurrent] = useState(given || null), [text, setText] = useState(""), [pending, setPending] = useState(""), [error, setError] = useState("");
  const list = useRef(null), sending = useRef(false);
  const thread = given && (!current || given.id !== current.id || given.updatedAt > current.updatedAt) ? given : current;
  const id = thread?.id, count = thread?.messages?.length || 0;
  useEffect(() => { if (list.current) list.current.scrollTop = list.current.scrollHeight; }, [id, count, pending]);
  // La réponse d’un responsable apparaît sans fermer la conversation.
  useEffect(() => {
    if (!id) return undefined;
    const timer = setInterval(async () => {
      if (sending.current) return;
      try {
        const res = await apiFetch("/api/drivers/me/inbox?page=1"), data = await res.json(), next = data.threads?.find((item) => item.id === id);
        if (res.ok && next && !sending.current) setCurrent(next);
      } catch { /* prochaine relecture dans 15 s */ }
    }, 15000);
    return () => clearInterval(timer);
  }, [id]);
  async function send(event) {
    event.preventDefault();
    const message = text.trim();
    if (!message || sending.current) return;
    sending.current = true;
    setPending(message); setText(""); setError("");
    const feedback = !thread && note?.feedback;
    try {
      const res = await apiFetch(feedback ? "/api/drivers/me/feedback" : "/api/drivers/me/inbox/support", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(thread ? { id, text: message } : feedback ? { kind: feedback, message, chat: true } : { subject: note.subject, text: note.intro ? `${note.intro}\n${message}` : message }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Envoi impossible. Réessayez.");
      if (data.thread) setCurrent(data.thread);
      onThread?.(data.thread);
    } catch (e) { setError(e.message); setText((typed) => typed || message); }
    finally { sending.current = false; setPending(""); }
  }
  return <div className="inbox-conversation admin-inbox-conversation">
    <div className="inbox-messages drv-chat-box" ref={list} tabIndex={0} aria-label="Messages de la conversation">
      {!thread && <Bubble who="Assistant automatique"><p>{note?.placeholder || "Expliquez-nous ce qui se passe. Je vous réponds tout de suite, et un responsable reprend si besoin."}</p></Bubble>}
      {thread?.messages?.map((message, i) => <Bubble key={message.id || i} who={author(message)} at={time(message.createdAt)} mine={message.from === "driver"}><p style={{ whiteSpace: "pre-line" }}>{message.text}</p></Bubble>)}
      {pending && <Bubble who="Vous" mine><p>{pending}</p></Bubble>}
      {pending && !humanFollows(thread) && <Bubble><TypingDots /></Bubble>}
    </div>
    {error && <ErrorCard text={error} />}
    <form className="inbox-compose drv-chat-compose" onSubmit={send}>
      <textarea className="input drv-textarea" aria-label="Votre message" placeholder="Écrivez votre message…" rows={2} maxLength={note?.feedback ? 2000 : 3800} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="drv-cta-btn" aria-label="Envoyer" disabled={Boolean(pending) || !text.trim()}><Send size={16} /><span>Envoyer</span></button>
    </form>
  </div>;
}

/** Écrire à l’équipe : l’objet est déjà choisi, la conversation s’ouvre directement. */
export default function WriteTeam({ subject, title, intro = "", placeholder = "", feedback, onClose, onSent }) {
  return <Modal open={Boolean(subject)} onClose={onClose} title={title || subject || ""} maxWidth={620} fullScreen portal keyboardSafe>
    <TeamConversation key={`${subject}${intro}`} note={{ subject, intro, placeholder, feedback }} onThread={onSent} />
  </Modal>;
}

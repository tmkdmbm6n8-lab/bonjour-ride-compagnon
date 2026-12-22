import { useState } from "react";
import { ChevronDown, MessagesSquare, Phone } from "lucide-react";
import { apiFetch } from "@/lib/archive-fetch";
import useDriverData from "@/hooks/useDriverData";
import { DRIVER_FAQ, DRIVER_SAFETY } from "@/lib/driver-help";

function Folds({ title, items }) {
  return <section><h3 className="drv-help-title">{title}</h3><div className="drv-panel drv-folds">
    {items.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>)}
  </div></section>;
}

/** Message à l'équipe : nouvelle demande, ou réponse à une discussion ouverte. */
function Write({ thread, onSent }) {
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function send(event) {
    event.preventDefault();
    if (busy || !text.trim() || (!thread && !subject.trim())) return;
    setBusy(true); setError("");
    try {
      const response = await apiFetch("/api/drivers/me/inbox/support", { method: "POST", body: JSON.stringify({ text: text.trim(), ...(thread ? { id: thread.id } : { subject: subject.trim() }) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Envoi impossible");
      setText(""); setSubject(""); onSent();
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  return <form onSubmit={send} className="flex-col gap-2">
    {!thread && <input className="input" aria-label="Objet" placeholder="Objet" maxLength={120} value={subject} onChange={(e) => setSubject(e.target.value)} />}
    <textarea className="input" aria-label="Votre message" placeholder="Votre message" rows={3} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
    {error && <p role="alert" style={{ color: "#ff5c5c" }}>{error}</p>}
    <button className="btn btn-primary" disabled={busy || !text.trim() || (!thread && !subject.trim())}>{busy ? "Envoi…" : "Envoyer"}</button>
  </form>;
}

export function DriverSupport() {
  const { data, error, reload } = useDriverData("/api/drivers/me/inbox?page=1", 15000);
  const [writing, setWriting] = useState(false);
  const threads = (data?.threads || []).slice(0, 5);
  return <div className="flex-col gap-4">
    {writing ? <Write onSent={() => { setWriting(false); reload(); }} /> :
      <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}><MessagesSquare size={18} aria-hidden="true" /> Écrire à l’équipe</button>}
    {error && <p role="alert">{error}</p>}
    {threads.length > 0 && <section><h3 className="drv-help-title">Vos discussions</h3><div className="drv-panel drv-folds">
      {threads.map((thread) => <details key={thread.id}><summary>{thread.subject}<ChevronDown size={18} aria-hidden="true" /></summary>
        {(thread.messages || []).slice(-6).map((m, i) => <p key={i}><strong>{m.from === "admin" ? "StrasDrive" : "Vous"} : </strong>{m.text}</p>)}
        <div style={{ padding: "4px 0 14px" }}><Write thread={thread} onSent={reload} /></div></details>)}
    </div></section>}
    <Folds title="Questions fréquentes" items={DRIVER_FAQ} />
  </div>;
}

const NUMBERS = [["15", "SAMU"], ["17", "Police"], ["18", "Pompiers"], ["114", "Par SMS"]];

export function DriverSafety({ onReport }) {
  return <div className="flex-col gap-4">
    <a href="tel:112" className="drv-emergency"><Phone size={21} aria-hidden="true" /><span><strong>Appeler les secours</strong><small>112 · gratuit, 24 h/24</small></span></a>
    <div className="flex gap-2">{NUMBERS.map(([number, name]) => <a key={number} href={`${number === "114" ? "sms" : "tel"}:${number}`} className="drv-panel flex-1 text-center" style={{ padding: 10 }}><strong style={{ fontSize: 18 }}>{number}</strong><br /><small className="muted">{name}</small></a>)}</div>
    <button type="button" className="btn btn-secondary" onClick={onReport}>Signaler un problème</button>
    {DRIVER_SAFETY.map(([title, items]) => <Folds key={title} title={title} items={items} />)}
    <a href="/terms" className="small muted text-center">Lire les conditions d’utilisation</a>
  </div>;
}

export function DriverFaq({ onSupport }) {
  return <div className="drv-faq-list">
    {DRIVER_FAQ.map(([question, answer]) => <div className="drv-faq-item" key={question}><h4>{question}</h4><p>{answer}</p></div>)}
    <button type="button" className="btn btn-primary" onClick={onSupport}>Contacter l’assistance</button>
  </div>;
}

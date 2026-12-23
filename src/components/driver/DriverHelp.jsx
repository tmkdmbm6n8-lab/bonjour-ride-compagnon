import { useState } from "react";
import { Armchair, Banknote, CarFront, ChevronDown, ChevronRight, CircleCheck, FileText, Flag, Lightbulb, MessageSquare, Moon, Package, Phone, Route, Scale, Search, ShieldAlert, Wallet } from "lucide-react";
import PageHead from "@/components/driver/PageHead";
import WriteTeam from "@/components/driver/WriteTeam";
import DriverFeedback from "@/components/driver/DriverFeedback";
import { DRIVER_FAQ, DRIVER_SAFETY, DRIVER_TOPICS } from "@/lib/driver-help";

const TOPIC_ICONS = { wallet: Wallet, route: Route, cash: Banknote, documents: FileText };
const plain = (value) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

function Folds({ items }) {
  return <div className="rp-box dp-folds">{items.map(([question, answer]) => <details key={question}><summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p></details>)}</div>;
}

export function DriverSupport({ onBack }) {
  const [query, setQuery] = useState(""), [topic, setTopic] = useState(null), [write, setWrite] = useState(null), [idea, setIdea] = useState(false);
  const words = plain(query).split(/\s+/).filter((word) => word.length > 1);
  const found = words.length ? DRIVER_TOPICS.flatMap(([, , items]) => items).filter(([question, answer]) => words.every((word) => plain(`${question} ${answer}`).includes(word))) : null;
  return <main className="rp drv-rp">
    <PageHead title={topic ? topic[0] : "Assistance"} onBack={topic ? () => setTopic(null) : onBack} />
    {topic ? <Folds items={topic[2]} /> : <>
      <h2 className="dp-ask">Comment vous aider ?</h2>
      <label className="dp-search"><Search size={19} /><input type="search" placeholder="Chercher une réponse" aria-label="Chercher une réponse" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
      {found ? found.length ? <Folds items={found} /> : <p className="rp-note">Rien trouvé. Écrivez-nous, on vous répond dans Inbox.</p>
        : <div className="dp-tiles">{DRIVER_TOPICS.map((item) => { const Icon = TOPIC_ICONS[item[1]]; return <button type="button" key={item[0]} onClick={() => setTopic(item)}><Icon size={21} aria-hidden="true" /><b>{item[0]}</b></button>; })}</div>}
    </>}
    <h2 className="rp-title">Pas trouvé ?</h2>
    <div className="rp-box">
      <button type="button" className="rp-row" onClick={() => setWrite({ subject: "Autre demande", title: "Écrire à l’équipe" })}><MessageSquare size={20} /><b className="rp-grow">Écrire à l’équipe</b><ChevronRight size={18} /></button>
      <button type="button" className="rp-row" onClick={() => setIdea(true)}><Lightbulb size={20} /><b className="rp-grow">Proposer une idée</b><ChevronRight size={18} /></button>
      <button type="button" className="rp-row" onClick={() => setWrite({ subject: "Problème de GPS ou d’application", title: "Signaler un problème" })}><Flag size={20} /><b className="rp-grow">Signaler un problème</b><ChevronRight size={18} /></button>
    </div>
    <WriteTeam {...(write || {})} onClose={() => setWrite(null)} />
    {idea && <DriverFeedback kind="idea" onClose={() => setIdea(false)} />}
  </main>;
}

const NUMBERS = [["15", "SAMU"], ["17", "Police"], ["18", "Pompiers"], ["114", "Par SMS"]];
const CASE_ICONS = [CarFront, ShieldAlert, Package, Moon];
const ACCIDENT = [["Arrêtez-vous", "Feux de détresse, tout le monde à l’abri."], ["Un blessé ? Appelez le 112", "Ne le déplacez pas."], ["Remplissez un constat", "Prenez aussi des photos."], ["Prévenez votre assureur", "Puis signalez-nous l’accident."]];
const Emergency = () => <a href="tel:112" className="sf-call"><Phone size={23} aria-hidden="true" /><span><b>Appeler les secours</b><small>112 · gratuit, 24 h/24</small></span></a>;

export function DriverSafety({ onBack }) {
  const [page, setPage] = useState(null), [write, setWrite] = useState(null);
  const [[, cases], [, habits], [, charter]] = DRIVER_SAFETY;
  const report = (title = "Signaler un problème", subject = "Course et prise en charge") => setWrite({ subject, title });
  const send = <WriteTeam {...(write || {})} onClose={() => setWrite(null)} />;
  if (page) return <main className="rp drv-rp">
    <PageHead title={page.title} onBack={() => setPage(null)} />
    {page.steps ? <div className="rp-box">{page.steps.map(([title, detail], i) => <div className="rp-row sf-step" key={title}><i>{i + 1}</i><span className="rp-grow"><b>{title}</b><small>{detail}</small></span></div>)}</div>
      : page.items ? <Folds items={page.items} /> : <div className="rp-card"><p style={{ margin: 0, lineHeight: 1.55 }}>{page.text}</p></div>}
    {!page.items && <><Emergency /><button type="button" className="rp-btn" onClick={() => report(page.report, page.subject)}><Flag size={17} />{page.report || "Signaler un problème"}</button></>}
    {send}
  </main>;
  return <main className="rp drv-rp">
    <PageHead title="Sécurité" onBack={onBack} />
    <h2 className="rp-title">Que se passe-t-il ?</h2>
    <div className="dp-tiles">{cases.map(([title, text], i) => { const Icon = CASE_ICONS[i] || Armchair; return <button type="button" key={title} onClick={() => setPage(i === 0 ? { title: "Accident", steps: ACCIDENT } : { title: ["", "Client agressif", "Objet oublié", "Fatigue"][i], text, ...(i === 2 ? { report: "Signaler l’objet", subject: "Objet oublié" } : {}) })}><Icon size={21} aria-hidden="true" /><b>{title}</b></button>; })}</div>
    <Emergency />
    <div className="sf-numbers">{NUMBERS.map(([number, name]) => <a key={number} href={`${number === "114" ? "sms" : "tel"}:${number}`}><b>{number}</b><small>{name}</small></a>)}</div>
    <div className="rp-box">
      <button type="button" className="rp-row" onClick={() => report()}><Flag size={20} /><b className="rp-grow">Signaler un problème</b><ChevronRight size={18} /></button>
      <button type="button" className="rp-row" onClick={() => setPage({ title: "Les bons réflexes", items: habits })}><CircleCheck size={20} /><b className="rp-grow">Les bons réflexes</b><ChevronRight size={18} /></button>
      <button type="button" className="rp-row" onClick={() => setPage({ title: "Charte du chauffeur", items: charter })}><Scale size={20} /><b className="rp-grow">Charte du chauffeur</b><ChevronRight size={18} /></button>
    </div>
    {send}
  </main>;
}

/** Fenêtre « ? » de l’accueil. */
export function DriverFaq({ onSupport }) {
  return <div className="rp-modal">
    <Folds items={DRIVER_FAQ} />
    <button type="button" className="rp-btn white" onClick={onSupport}>Contacter l’assistance</button>
  </div>;
}

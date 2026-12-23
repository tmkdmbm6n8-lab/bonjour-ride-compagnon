import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Banknote, ChevronLeft, ChevronRight, CreditCard, Pencil, Wallet } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import Link from "@/lib/archive-navigation";
import Modal from "@/components/ui/Modal";
import { Loading } from "@/components/ui/bits";
import useDriverData from "@/hooks/useDriverData";
import { apiFetch } from "@/lib/archive-fetch";
import { mondayOf, parisDay, shiftDay, workDuration } from "@/lib/vtc-dates";
import { periodRange, sumDays } from "@/lib/driver-revenue";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

const euro = (value, cents = true) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 }).format(Number(value) || 0);
const label = (day, options) => new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
const upper = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const MONTHS = ["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];
const RING = 2 * Math.PI * 88;
const weekText = (start) => {
  const end = shiftDay(start, 6);
  return `${label(start, start.slice(0, 7) === end.slice(0, 7) ? { day: "numeric" } : { day: "numeric", month: "short" })} – ${label(end, { day: "numeric", month: "short" })}`;
};

function EarningsPage() {
  const today = parisDay();
  const [period, setPeriod] = useState("day");
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(today.slice(0, 7)); // mois affiché dans le calendrier
  const [editing, setEditing] = useState(false);
  const { data, error, reload } = useDriverData(`/api/drivers/me/revenue?year=${view.slice(0, 4)}`, 30000);
  // Le total choisi reste affiché pendant qu’on feuillette une autre année.
  const [kept, setKept] = useState(null);
  useEffect(() => { if (data && data.year === day.slice(0, 4)) setKept(data); }, [data, day]);
  const main = kept || data;
  if (!main)
    return <main className="rp drv-rp"><h1>Revenus</h1>{error ? <p role="alert" className="rp-bad">{error} <button className="rp-btn" onClick={reload}>Réessayer</button></p> : <Loading label="Chargement des revenus…" />}</main>;

  const [from, to] = periodRange(period, day);
  const now = from <= today && today < to;
  const sum = sumDays(main.days, from, to);
  const goal = main.goals[period];
  const missing = goal - sum.total;
  const name = period === "day" ? (now ? "Aujourd’hui" : upper(label(day, { weekday: "long", day: "numeric", month: "short" }))) : period === "week" ? (now ? "Cette semaine" : weekText(from)) : upper(label(day, { month: "long", ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: "numeric" }) }));
  const tabs = [
    ["day", period === "day" && !now ? label(day, { day: "numeric", month: "short" }) : "Aujourd’hui"],
    ["week", period === "week" && !now ? weekText(from) : "Semaine"],
    ["month", period === "month" && !now ? upper(label(day, { month: "long" })) : "Mois"],
  ];
  const pick = (next) => { setDay(next); setView(next.slice(0, 7)); setOpen(false); };
  const touch = (key) => {
    if (open && key === period) { setOpen(false); return; }
    if (key !== period) { setPeriod(key); setDay(today); setView(today.slice(0, 7)); }
    setOpen(true);
  };
  const last = main.last;
  return (
    <main className="rp drv-rp">
      <div className="rp-head"><h1>Revenus</h1><button type="button" className="rp-pill" onClick={() => setEditing(true)}><Pencil size={15} />Objectif</button></div>
      {error && <p role="alert" className="rp-bad">{error}</p>}
      <div className="rv-tabs">{tabs.map(([key, text]) => <button type="button" key={key} aria-pressed={period === key} aria-expanded={open && period === key} onClick={() => touch(key)}>{text}</button>)}</div>
      {open ? (
        <Picker period={period} day={day} today={today} view={view} setView={setView} days={data?.days || {}} mainDays={main.days} loading={!data} pick={pick} />
      ) : (
        <div className="rv-ring">
          <div>
            <svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="88" /><circle className="on" cx="100" cy="100" r="88" strokeDasharray={`${RING * Math.max(0.0001, Math.min(1, sum.total / goal))} ${RING}`} opacity={sum.total > 0 ? 1 : 0} /></svg>
            <p><small>{name}</small><b>{euro(sum.total, sum.total < 1000)}</b><small>sur {euro(goal, false)}</small></p>
          </div>
          <span>{missing <= 0 ? <b>Objectif atteint</b> : now ? <>Encore <b>{euro(missing)}</b> pour votre objectif</> : <>Il manquait <b>{euro(missing)}</b></>}</span>
        </div>
      )}
      <div className="rv-nums">
        <div><b>{workDuration(sum.seconds)}</b><small>en ligne</small></div>
        <div><b>{sum.trips}</b><small>course{sum.trips > 1 ? "s" : ""}</small></div>
        <div><b>{sum.perHour === null ? "—" : euro(sum.perHour)}</b><small>par heure</small></div>
      </div>
      <Link href="/driver/wallet" className="rp-box rp-row"><Wallet size={21} /><span className="rp-grow"><b>Solde</b><small>Virement lundi {new Intl.DateTimeFormat("fr-FR", { day: "numeric", timeZone: "Europe/Paris" }).format(new Date(main.nextPayoutAt))}</small></span><b>{euro(main.balance)}</b><ChevronRight size={19} /></Link>
      {last && (
        <Link href="/driver/trips" className="rp-box rv-last">
          <small>Dernière course</small>
          <span className="rp-row"><span className="rp-ic">{last.cash ? <Banknote size={20} /> : <CreditCard size={20} />}</span><span className="rp-grow"><b>{last.title}</b><small>{new Intl.DateTimeFormat("fr-FR", { ...(parisDay(last.at) === today ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).format(new Date(last.at))}{last.minutes ? ` · ${last.minutes} min` : ""} · {last.cash ? "Espèces" : "Carte"}</small></span><b className="rp-ok">+{euro(last.earnings)}</b></span>
        </Link>
      )}
      <Goals open={editing} goals={main.goals} onClose={() => setEditing(false)} onSaved={(goals) => { setKept({ ...main, goals }); setEditing(false); reload(); }} />
    </main>
  );
}

/** Prend la place de l’anneau ; se referme dès qu’on a choisi. */
function Picker({ period, day, today, view, setView, days, mainDays, loading, pick }) {
  const [year, month] = view.split("-").map(Number);
  const nav = (title, back, next, nextOff) => <div className="rv-nav"><button type="button" aria-label="Avant" onClick={back}><ChevronLeft size={17} /></button><b>{title}</b><button type="button" aria-label="Après" disabled={nextOff} onClick={next}><ChevronRight size={17} /></button></div>;
  const move = (n) => { const date = new Date(Date.UTC(year, month - 1 + n, 1)); setView(date.toISOString().slice(0, 7)); };
  if (period === "week") {
    const weeks = Array.from({ length: 12 }, (_, index) => shiftDay(mondayOf(today), -7 * index));
    return <div className="rv-pick list">{weeks.map((start, index) => <button type="button" key={start} className={mondayOf(day) === start ? "on" : ""} onClick={() => pick(start)}><span><b>{weekText(start)}</b>{index < 2 && <small>{index ? "Semaine dernière" : "Cette semaine"}</small>}</span><b>{euro(sumDays({ ...days, ...mainDays }, start, shiftDay(start, 7)).total)}</b></button>)}</div>;
  }
  if (period === "month")
    return <div className="rv-pick">
      {nav(year, () => setView(`${year - 1}-${view.slice(5)}`), () => setView(`${year + 1}-${view.slice(5)}`), year >= Number(today.slice(0, 4)))}
      <div className="rv-months" aria-busy={loading}>{MONTHS.map((text, index) => {
        const first = `${year}-${String(index + 1).padStart(2, "0")}-01`;
        const total = sumDays(days, ...periodRange("month", first)).total;
        return <button type="button" key={text} disabled={first > today} className={`${day.slice(0, 7) === first.slice(0, 7) ? "on" : ""}${total ? "" : " off"}`} onClick={() => pick(first)}><b>{text}</b>{total > 0 && <small>{euro(total, false)}</small>}</button>;
      })}</div>
    </div>;
  const first = `${view}-01`;
  const shift = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return <div className="rv-pick">
    {nav(upper(label(first, { month: "long", year: "numeric" })), () => move(-1), () => move(1), view >= today.slice(0, 7))}
    <div className="rv-days" aria-busy={loading}>
      {["L", "M", "M", "J", "V", "S", "D"].map((text, index) => <small key={index}>{text}</small>)}
      {Array.from({ length: shift }, (_, index) => <i key={`v${index}`} />)}
      {Array.from({ length: count }, (_, index) => {
        const value = `${view}-${String(index + 1).padStart(2, "0")}`;
        return <button type="button" key={value} disabled={value > today} className={value === day ? "on" : ""} aria-label={`${label(value, { day: "numeric", month: "long" })}${days[value]?.[1] ? `, ${euro(days[value][0])}` : ""}`} onClick={() => pick(value)}><b>{index + 1}</b><u className={days[value]?.[1] ? "rode" : ""} /></button>;
      })}
    </div>
  </div>;
}

function Goals({ open, goals, onClose, onSaved }) {
  const [form, setForm] = useState(goals), [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (open) { setForm(goals); setError(""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save(event) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      const res = await apiFetch("/api/drivers/me/revenue", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ goals: form }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Objectif non enregistré");
      onSaved(data.goals);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  return <Modal open={open} onClose={onClose} title="Vos objectifs" portal keyboardSafe><form className="rp-modal rv-goals" onSubmit={save}>
    {[["day", "Par jour", 2000], ["week", "Par semaine", 10000], ["month", "Par mois", 40000]].map(([key, text, max]) => <label key={key}><span>{text}</span><input type="number" inputMode="numeric" min="10" max={max} step="1" required value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /><b>€</b></label>)}
    {error && <p role="alert" className="rp-bad">{error}</p>}
    <button className="rp-btn white" disabled={busy}>{busy ? "Enregistrement…" : "Enregistrer"}</button>
  </form></Modal>;
}

export const Route = createFileRoute("/_authenticated/driver/earnings")({
  head: () => ({ meta: [{"title": "Revenus · StrasDrive"}, {"name": "description", "content": "Consultez vos gains, courses et versements chauffeur StrasDrive."}, {"property": "og:title", "content": "Revenus · StrasDrive"}, {"property": "og:description", "content": "Consultez vos gains, courses et versements chauffeur StrasDrive."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: () => (
    <DriverLayout>
      <EarningsPage />
    </DriverLayout>
  ),
});

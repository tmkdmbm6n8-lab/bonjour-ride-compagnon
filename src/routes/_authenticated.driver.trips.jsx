import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Banknote, CalendarDays, Car, ChevronLeft, ChevronRight, CreditCard, Flag, Heart, Package } from "lucide-react";
import DriverLayout from "@/components/DriverLayout";
import WriteTeam from "@/components/driver/WriteTeam";
import { Loading } from "@/components/ui/bits";
import Link from "@/lib/archive-navigation";
import { apiFetch } from "@/lib/archive-fetch";
import useDriverData from "@/hooks/useDriverData";
import { parisDay, shiftDay } from "@/lib/vtc-dates";
import "@/styles/rider-pages.css";
import "@/styles/driver-pages.css";

const euro = (value) => new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(Number(value) || 0);
const text = (iso, options) => new Intl.DateTimeFormat("fr-FR", { ...options, timeZone: "Europe/Paris" }).format(new Date(iso));
const hour = (iso) => text(iso, { hour: "2-digit", minute: "2-digit" });
const upper = (value) => value.charAt(0).toUpperCase() + value.slice(1);
const FILTERS = [["all", "Toutes"], ["completed", "Terminées"], ["cancelled", "Annulées"]];
function when(iso) {
  const day = parisDay(iso), today = parisDay();
  const name = day === today ? "Aujourd’hui" : day === shiftDay(today, -1) ? "Hier" : day > shiftDay(today, -7) ? upper(text(iso, { weekday: "long" })) : upper(text(iso, { weekday: "short", day: "numeric", month: "short" }));
  return `${name}, ${hour(iso)}`;
}

/** Le trajet en petit : sa forme seulement, sur un fond dessiné. */
function Shape({ shape, large }) {
  const points = shape?.map(([x, y]) => `${14 + x * 0.72},${14 + y * 0.72}`).join(" ");
  return <svg className={`tr-shape${large ? " large" : ""}`} viewBox={large ? "-60 0 220 100" : "0 0 100 100"} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <rect x="-60" width="220" height="100" fill="#1c1d20" />
    <g stroke="#303237" strokeWidth="6" fill="none"><path d="M16 -5L30 105M74 -5L66 105M-60 40L160 18M-60 84L160 66M-34 -5L-22 105M128 -5L122 105" /></g>
    {points && <><polyline points={points} fill="none" stroke="#000" strokeOpacity=".5" strokeWidth={large ? 5 : 8} strokeLinecap="round" strokeLinejoin="round" /><polyline points={points} fill="none" stroke="#fff" strokeWidth={large ? 3 : 5} strokeLinecap="round" strokeLinejoin="round" /></>}
  </svg>;
}

function DriverTripsPage() {
  const [month, setMonth] = useState(parisDay().slice(0, 7)), [filter, setFilter] = useState("all"), [picking, setPicking] = useState(false), [open, setOpen] = useState(null), [write, setWrite] = useState(null);
  const { data, error, reload } = useDriverData(`/api/drivers/me/trips?month=${month}&status=${filter}`, 60000);
  const label = (value) => upper(text(`${value}-15T12:00:00Z`, { month: "long", year: "numeric" }));
  const months = Array.from({ length: 12 }, (_, i) => { const now = parisDay(); return new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5, 7)) - 1 - i, 1)).toISOString().slice(0, 7); });
  async function thank(trip) {
    setOpen({ ...trip, thanked: true });
    try { const res = await apiFetch(`/api/rides/${trip.id}/thank`, { method: "POST", body: "{}" }); if (!res.ok) throw new Error(); reload(); } catch { setOpen(trip); }
  }
  if (open) {
    const done = open.status === "completed";
    const about = `Course ${open.from} → ${open.to}, le ${text(open.at, { day: "numeric", month: "long" })} à ${hour(open.at)} (réf. ${open.id.slice(0, 8)}).`;
    return <main className="rp drv-rp">
      <div className="rp-head"><div className="rp-lead"><button type="button" className="rp-round" aria-label="Retour" onClick={() => setOpen(null)}><ChevronLeft size={20} /></button><h1 className="tr-title">{open.from} → {open.to}</h1></div></div>
      <Shape shape={open.shape} large />
      <dl className="rp-box dp-list">
        <div><dt>{upper(text(open.at, { weekday: "long", day: "numeric", month: "long" }))}</dt><dd>{done ? `${hour(open.startAt)} → ${hour(open.at)}` : hour(open.at)}</dd></div>
        {open.km > 0 && <div><dt>Distance</dt><dd>{String(open.km).replace(".", ",")} km</dd></div>}
        <div><dt>Payée par</dt><dd>{open.cash ? "Espèces" : "Carte"}</dd></div>
      </dl>
      {done ? <dl className="rp-box dp-list">
        <div><dt>Prix de la course</dt><dd>{euro(open.price)}</dd></div>
        {open.commission > 0 && <div><dt>Commission StrasDrive ({open.commissionRate} %)</dt><dd>−{euro(open.commission)}</dd></div>}
        {open.tip > 0 && <div><dt>Pourboire</dt><dd className="rp-ok">+{euro(open.tip)}</dd></div>}
        <div><dt>Vous gagnez</dt><dd className="rp-ok">{euro(open.earnings + (open.tip || 0))}</dd></div>
      </dl> : <p className="rp-note">Cette course a été annulée.</p>}
      {open.tip > 0 && <button type="button" className="rp-btn white" disabled={open.thanked} onClick={() => thank(open)}><Heart size={18} />{open.thanked ? "Client remercié" : "Remercier le client"}</button>}
      <div className="rp-box">
        <button type="button" className="rp-row" onClick={() => setWrite({ subject: "Objet oublié", title: "Un objet a été oublié", intro: about, placeholder: "Décrivez l’objet trouvé…" })}><Package size={20} /><b className="rp-grow">Un objet a été oublié</b><ChevronRight size={18} /></button>
        <button type="button" className="rp-row" onClick={() => setWrite({ subject: "Course et prise en charge", title: "Signaler un problème", intro: about })}><Flag size={20} /><b className="rp-grow">Signaler un problème</b><ChevronRight size={18} /></button>
      </div>
      <WriteTeam {...(write || {})} onClose={() => setWrite(null)} />
    </main>;
  }
  return <main className="rp drv-rp">
    <div className="rp-head"><div className="rp-lead"><Link href="/driver/earnings" className="rp-round" aria-label="Retour aux revenus"><ChevronLeft size={20} /></Link><h1>Mes courses</h1></div></div>
    <div className="tr-bar">
      <button type="button" className="rp-pill" aria-expanded={picking} onClick={() => setPicking(!picking)}><CalendarDays size={17} />{label(month)}</button>
      <button type="button" className="rp-pill" onClick={() => setFilter(FILTERS[(FILTERS.findIndex(([key]) => key === filter) + 1) % 3][0])}>{FILTERS.find(([key]) => key === filter)[1]}</button>
    </div>
    {picking && <div className="rv-pick list">{months.map((value) => <button type="button" key={value} className={value === month ? "on" : ""} onClick={() => { setMonth(value); setPicking(false); }}><b>{label(value)}</b></button>)}</div>}
    {error && <p role="alert" className="rp-bad">{error} <button type="button" className="rp-btn" onClick={reload}>Réessayer</button></p>}
    {!data && !error && <Loading label="Chargement des courses…" />}
    {data && !data.trips.length && <div className="rp-hero"><span className="rp-ring"><Car size={32} /></span><h2>Aucune course</h2><p>Rien pour {label(month).toLowerCase()}.</p></div>}
    {data?.trips.map((trip) => <button type="button" key={trip.id} className="rp-box tr-card" onClick={() => { setOpen(trip); window.scrollTo(0, 0); }}>
      <Shape shape={trip.shape} />
      <span className="rp-grow"><small>{when(trip.at)}</small><b>{trip.from}</b><b>{trip.to}</b></span>
      <span className="tr-end">{trip.status === "completed" ? <b className="rp-ok">+{euro(trip.earnings + (trip.tip || 0))}</b> : <b className="tr-off">Annulée</b>}{trip.cash ? <Banknote size={18} aria-label="Espèces" /> : <CreditCard size={18} aria-label="Carte" />}</span>
    </button>)}
  </main>;
}

export const Route = createFileRoute('/_authenticated/driver/trips')({head:()=>({meta:[{title:"Historique chauffeur · StrasDrive"},{name:'description',content:"StrasDrive — historique chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:title',content:"Historique chauffeur · StrasDrive"},{property:'og:description',content:"StrasDrive — historique chauffeur, service de mise en relation VTC et tarifs en euros."},{property:'og:type',content:'website'},{name:'twitter:card',content:'summary_large_image'}]}),component:() => <DriverLayout><DriverTripsPage/></DriverLayout>});

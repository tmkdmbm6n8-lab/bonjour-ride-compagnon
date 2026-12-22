import { useCallback, useEffect, useState } from "react";
import { ArrowLeftRight, Briefcase, Clock, Dumbbell, GraduationCap, Plus, Repeat2 } from "lucide-react";
import RiderLayout from "@/components/RiderLayout";
import Modal from "@/components/ui/Modal";
import CloseControl from "@/components/ui/CloseControl";
import TripFields, { EMPTY_PLACE } from "@/components/rider/TripFields";
import PriceSheet from "@/components/rider/PriceSheet";
import { apiFetch } from "@/lib/archive-fetch";
import "@/styles/rider-pages.css";

const API = "/api/riders/me/scheduled-requests";
const WEEK = [[1, "L", "lundi"], [2, "M", "mardi"], [3, "M", "mercredi"], [4, "J", "jeudi"], [5, "V", "vendredi"], [6, "S", "samedi"], [0, "D", "dimanche"]];
const ICONS = { Travail: Briefcase, École: GraduationCap, Loisirs: Dumbbell };
const short = (address) => String(address || "").split(",")[0];
const shift = (time, minutes) => { const [h, m] = time.split(":").map(Number); const total = Math.min(1435, Math.max(0, h * 60 + m + minutes)); return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`; };
const dayTime = (at) => new Date(at).toLocaleString("fr-FR", { weekday: "long", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" }).replace(/^./, (c) => c.toUpperCase());

function NewTrip({ onSaved, onClose }) {
  const [label, setLabel] = useState("Travail");
  const [from, setFrom] = useState(EMPTY_PLACE);
  const [to, setTo] = useState(EMPTY_PLACE);
  const [days, setDays] = useState([1, 2, 4, 5]);
  const [time, setTime] = useState("07:30");
  const [back, setBack] = useState(false);
  const [backTime, setBackTime] = useState("18:00");
  const [price, setPrice] = useState(false);
  const [error, setError] = useState("");
  const rides = days.length * (back ? 2 : 1);
  function check() {
    if (!from.point || !to.point) return setError("Choisissez le départ et l’arrivée dans la liste.");
    if (!days.length) return setError("Choisissez au moins un jour.");
    if (back && backTime <= time) return setError("L’heure du retour doit être après celle de l’aller.");
    setError(""); setPrice(true);
  }
  async function save(choice) {
    const res = await apiFetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...choice, kind: "recurring", label, weekdays: days, localTime: time, returnTime: back ? backTime : undefined,
      pickupAddress: from.point.address, dropoffAddress: to.point.address, pickup: from.point, dropoff: to.point }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Enregistrement impossible");
    onSaved();
  }
  return <div className="rp">
    <div className="rp-head"><h1>Trajets récurrents</h1>{onClose && <CloseControl onClick={onClose} label="Fermer" />}</div>
    <div className="rp-seg">{["Travail", "École", "Loisirs", "Autre"].map((name) => <button key={name} type="button" aria-pressed={label === name} onClick={() => setLabel(name)}>{name}</button>)}</div>
    <TripFields from={from} to={to} onFrom={setFrom} onTo={setTo} onError={setError} />
    <h2 className="rp-title">Quels jours ?</h2>
    <div className="rp-week">{WEEK.map(([value, letter, name]) => <button key={value} type="button" aria-label={name} aria-pressed={days.includes(value)} onClick={() => setDays((old) => old.includes(value) ? old.filter((d) => d !== value) : [...old, value])}>{letter}</button>)}</div>
    <h2 className="rp-title">À quelle heure ?</h2>
    <div className="rp-hour"><button type="button" onClick={() => setTime(shift(time, -5))} aria-label="5 minutes plus tôt">−</button><input type="time" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label="Heure de départ" /><button type="button" onClick={() => setTime(shift(time, 5))} aria-label="5 minutes plus tard">+</button></div>
    <div className="rp-box" style={{ marginTop: 14 }}><div className="rp-row"><ArrowLeftRight size={20} /><span className="rp-grow"><b>Ajouter le retour</b><small>Même trajet dans l’autre sens</small></span>
      {back && <input type="time" className="rp-time" value={backTime} onChange={(e) => e.target.value && setBackTime(e.target.value)} aria-label="Heure du retour" />}
      <button type="button" role="switch" aria-checked={back} aria-label="Ajouter le retour" className="rp-switch" onClick={() => setBack(!back)} /></div></div>
    <p className="rp-note"><Repeat2 size={19} /><span><b style={{ color: "#fff" }}>{days.length} jour{days.length > 1 ? "s" : ""} par semaine</b> · {rides} course{rides > 1 ? "s" : ""}</span></p>
    {error && <p role="alert" className="rp-error">{error}</p>}
    <button type="button" className="rp-btn white" onClick={check}>Voir le prix</button>
    <PriceSheet open={price} onClose={() => setPrice(false)} pickup={from.point} dropoff={to.point} summary={`Prix d’une course. ${rides} course${rides > 1 ? "s" : ""} par semaine, vous pouvez arrêter quand vous voulez.`} confirmLabel="Enregistrer ce trajet" onConfirm={save} />
  </div>;
}

export default function RecurringTrips() {
  const [trips, setTrips] = useState(null);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      const res = await apiFetch(API);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Chargement impossible");
      setTrips(data.trips || []); setError("");
    } catch (e) { setError(e.message); setTrips((old) => old || []); }
  }, []);
  useEffect(() => { load(); }, [load]);
  async function act(groupId, action, occurrenceId) {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const res = await apiFetch(API, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groupId, action, occurrenceId }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Modification impossible");
      setTrips(data.trips || []);
      if (action === "delete") setOpenId(null);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  if (trips === null) return <RiderLayout><div className="rp"><h1>Trajets récurrents</h1><p className="rp-empty">Chargement…</p></div></RiderLayout>;
  if (adding || (!trips.length && !error)) return <RiderLayout><NewTrip onSaved={() => { setAdding(false); load(); }} onClose={trips.length ? () => setAdding(false) : null} /></RiderLayout>;
  const open = trips.find((trip) => trip.id === openId);
  const next = trips.filter((trip) => !trip.paused).flatMap((trip) => trip.occurrences.filter((o) => o.status !== "skipped").map((o) => ({ ...o, label: trip.label }))).sort((a, b) => new Date(a.at) - new Date(b.at))[0];
  const toggle = (trip) => <button type="button" role="switch" className="rp-switch" aria-checked={!trip.paused} aria-label={trip.paused ? "Reprendre ce trajet" : "Mettre ce trajet en pause"} disabled={busy} onClick={() => act(trip.id, trip.paused ? "resume" : "pause")} />;
  return <RiderLayout><div className="rp">
    <div className="rp-head"><h1>Trajets récurrents</h1><button type="button" className="rp-round white" onClick={() => setAdding(true)} aria-label="Ajouter un trajet"><Plus size={21} /></button></div>
    {trips.map((trip) => { const Icon = ICONS[trip.label] || Repeat2; return <div key={trip.id} className="rp-card">
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <button type="button" className="rp-row" style={{ minHeight: 0, padding: 0, flex: 1, minWidth: 0, opacity: trip.paused ? 0.5 : 1 }} onClick={() => setOpenId(trip.id)}><span className="rp-ic"><Icon size={21} /></span><span className="rp-grow"><b style={{ display: "block" }}>{trip.label}</b><small style={{ whiteSpace: "nowrap" }}>{short(trip.pickup)} → {short(trip.dropoff)}</small></span></button>
        {toggle(trip)}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 13, opacity: trip.paused ? 0.5 : 1 }}>
        <span className="rp-dots" aria-label={WEEK.filter(([v]) => trip.days.includes(v)).map(([, , n]) => n).join(", ")}>{WEEK.map(([value, letter]) => <span key={value} className={trip.days.includes(value) ? "on" : ""} aria-hidden="true">{letter}</span>)}</span>
        <b style={{ fontSize: 20 }}>{trip.time}</b>
      </div>
    </div>; })}
    {next && <p className="rp-note"><Clock size={20} /><span>Prochain : <b style={{ color: "#fff" }}>{dayTime(next.at)}</b>, {next.label}</span></p>}
    {error && <p role="alert" className="rp-error">{error}</p>}
    <button type="button" className="rp-btn" onClick={() => setAdding(true)}><Plus size={19} />Ajouter un trajet</button>
    <Modal portal open={Boolean(open)} onClose={() => setOpenId(null)} title={open?.label} maxWidth={480}>
      {open && <div className="rp-modal">
        <div className="rp-box"><div className="rp-row"><span className="rp-grow"><b>{open.pickup}</b><small>→ {open.dropoff}</small></span>{toggle(open)}</div>
          <div className="rp-row"><Clock size={20} /><span className="rp-grow"><b>Aller</b></span><b>{open.time}</b></div>
          {open.returnTime && <div className="rp-row"><ArrowLeftRight size={20} /><span className="rp-grow"><b>Retour</b></span><b>{open.returnTime}</b></div>}</div>
        <h2 className="rp-title">Les 7 prochains jours</h2>
        <div className="rp-box">
          {(open.paused || !open.occurrences.length) && <p className="rp-empty">{open.paused ? "Ce trajet est en pause." : "Aucune course prévue."}</p>}
          {!open.paused && open.occurrences.map((item) => <div key={item.id} className="rp-row"><span className="rp-grow"><b>{dayTime(item.at)}</b><small className={item.status === "confirmed" ? "rp-ok" : ""}>{item.status === "confirmed" ? "Chauffeur trouvé" : item.status === "skipped" ? "Sautée" : "Prévue"}{item.back ? " · retour" : ""}</small></span>
            <button type="button" className="rp-small" disabled={busy} onClick={() => act(open.id, item.status === "skipped" ? "unskip" : "skip", item.id)}>{item.status === "skipped" ? "Remettre" : "Sauter"}</button></div>)}
        </div>
        {error && <p role="alert" className="rp-error">{error}</p>}
        <button type="button" className="rp-btn danger" disabled={busy} onClick={() => { if (window.confirm("Supprimer ce trajet et ses prochaines courses ?")) act(open.id, "delete"); }}>Supprimer ce trajet</button>
      </div>}
    </Modal>
  </div></RiderLayout>;
}

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, MapPin, Plane, TrainFront, Clock } from "lucide-react";
import RiderLayout from "@/components/RiderLayout";
import Modal from "@/components/ui/Modal";
import TripFields, { EMPTY_PLACE } from "@/components/rider/TripFields";
import PriceSheet from "@/components/rider/PriceSheet";
import { money } from "@/components/ui/bits";
import useDriverData from "@/hooks/useDriverData";
import { apiFetch } from "@/lib/archive-fetch";
import { clock, parisDay } from "@/lib/vtc-dates";
import { AIRPORT, STATION } from "@/lib/vtc-transport";
import { clearRideDraft, readRideDraft } from "@/lib/ride-draft";
import "@/styles/rider-pages.css";

const API = "/api/riders/me/scheduled-requests";
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const timeKey = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const longDate = (at) => new Date(at).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });

function firstSlot() {
  const at = new Date(Date.now() + 60 * 60000);
  at.setMinutes(Math.ceil(at.getMinutes() / 5) * 5, 0, 0);
  return at;
}

export default function PassengerTraffic() {
  const [mode, setMode] = useState("address"); // address | flight | train
  const [direction, setDirection] = useState("departure");
  const [search, setSearch] = useState("");
  const [transport, setTransport] = useState(null);
  const [from, setFrom] = useState(EMPTY_PLACE);
  const [to, setTo] = useState(EMPTY_PLACE);
  const [when, setWhen] = useState(firstSlot);
  const [price, setPrice] = useState(false);
  const [editing, setEditing] = useState(null);
  const [listOpen, setListOpen] = useState(false);
  const [requests, setRequests] = useState([]);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const { data: board, error: boardError } = useDriverData("/api/riders/me/transport-board?day=" + parisDay());

  const load = useCallback(async () => {
    try {
      const res = await apiFetch(API);
      const data = await res.json();
      if (res.ok) setRequests((data.requests || []).filter((item) => item.kind === "transport" && item.status !== "canceled"));
    } catch { /* La liste se recharge toute seule. */ }
  }, []);
  useEffect(() => { load(); const timer = setInterval(load, 20000); return () => clearInterval(timer); }, [load]);
  // « Plus tard » depuis Voyager : le trajet est déjà rempli.
  useEffect(() => {
    const draft = readRideDraft();
    if (!draft) return;
    setFrom({ text: draft.pickupText, point: draft.pickup });
    setTo({ text: draft.dropoffText, point: draft.dropoff });
    clearRideDraft();
  }, []);

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; }), []);
  const beyond = !days.some((d) => dayKey(d) === dayKey(when));
  const setDay = (key) => setWhen((old) => new Date(`${key}T${timeKey(old)}:00`));
  const setTime = (value) => { if (value) setWhen((old) => new Date(`${dayKey(old)}T${value}:00`)); };
  const move = (minutes) => setWhen((old) => { const next = new Date(old.getTime() + minutes * 60000); return dayKey(next) === dayKey(old) ? next : old; });

  const items = (board?.items || []).filter((item) => item.kind === mode && item.direction === direction && !["completed", "cancelled"].includes(item.status)
    && (!search.trim() || `${item.number} ${item.city || ""}`.toLowerCase().includes(search.trim().toLowerCase())));

  function choose(item) {
    const hub = item.kind === "flight" ? AIRPORT : STATION;
    const place = { text: hub.name, point: { lat: hub.lat, lng: hub.lng, address: hub.name } };
    const at = new Date(item.estimated || item.scheduled).getTime();
    const arrival = item.direction === "arrival";
    // Arrivée : 20 min pour sortir. Départ : 1 h 45 avant un vol, 40 min avant un train.
    setWhen(new Date(at + (arrival ? 20 : item.kind === "flight" ? -105 : -40) * 60000));
    if (arrival) { setFrom(place); if (to.text === hub.name) setTo(EMPTY_PLACE); } else { setTo(place); if (from.text === hub.name) setFrom(EMPTY_PLACE); }
    setTransport(item); setMode("address"); setError("");
  }
  function check() {
    setInfo("");
    if (!from.point || !to.point) return setError("Choisissez le départ et l’arrivée dans la liste.");
    if (when.getTime() < Date.now() + 20 * 60000) return setError("Réservez au moins 20 minutes à l’avance. Pour partir tout de suite, utilisez Voyager.");
    setError(""); setPrice(true);
  }
  async function save(choice) {
    const body = { ...choice, pickupAddress: from.point.address, dropoffAddress: to.point.address, pickup: from.point, dropoff: to.point, scheduledAt: when.toISOString() };
    const res = await apiFetch(API, { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editing ? { ...body, id: editing } : { ...body, kind: "transport", transportType: transport?.kind || "flight", transportNumber: transport?.number || "RESERVATION" }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Réservation impossible");
    setPrice(false); setInfo(editing ? "Réservation modifiée." : "C’est réservé. Vous serez prévenu dès qu’un chauffeur accepte.");
    setEditing(null); setTransport(null); setFrom(EMPTY_PLACE); setTo(EMPTY_PLACE); setWhen(firstSlot());
    load();
  }
  function edit(item) {
    setEditing(item.id); setTransport(null); setMode("address"); setListOpen(false); setInfo("");
    setFrom({ text: item.pickup_address, point: null }); setTo({ text: item.dropoff_address, point: null });
    setWhen(new Date(item.scheduled_at));
    setError("Choisissez de nouveau les adresses dans la liste, puis validez.");
  }
  async function cancel(item) {
    if (!window.confirm("Annuler cette réservation ?")) return;
    const res = await apiFetch(API, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) window.alert(data.error || "Annulation impossible");
    load();
  }

  return (
    <RiderLayout>
      <div className="rp">
        <div className="rp-head">
          <h1>Réservation</h1>
          <button type="button" className="rp-pill" onClick={() => setListOpen(true)} aria-label={`Mes réservations : ${requests.length}`}><CalendarDays size={16} />{requests.length}</button>
        </div>
        <div className="rp-seg">
          {[["address", "Adresse", MapPin], ["flight", "Vol", Plane], ["train", "Train", TrainFront]].map(([key, label, Icon]) => (
            <button key={key} type="button" aria-pressed={mode === key} onClick={() => { setMode(key); setSearch(""); }}><Icon size={17} />{label}</button>
          ))}
        </div>
        {mode === "address" ? <>
          {transport && <div className="rp-note" style={{ margin: "0 4px 12px" }}>{transport.kind === "flight" ? <Plane size={18} /> : <TrainFront size={18} />}<span style={{ flex: 1 }}>{transport.number} · {transport.city || "Strasbourg"} · {clock(transport.estimated || transport.scheduled)}</span><button type="button" className="rp-small" onClick={() => setTransport(null)}>Retirer</button></div>}
          <TripFields from={from} to={to} onFrom={setFrom} onTo={setTo} onError={setError} />
          <h2 className="rp-title">Quel jour ?</h2>
          <div className="rp-days">
            {days.map((d, i) => <button key={dayKey(d)} type="button" aria-pressed={dayKey(d) === dayKey(when)} onClick={() => setDay(dayKey(d))}>
              <small>{i === 0 ? "Auj." : d.toLocaleDateString("fr-FR", { weekday: "short" }).replace(/^./, (c) => c.toUpperCase())}</small><b>{d.getDate()}</b></button>)}
          </div>
          <label className="rp-note" style={{ marginTop: 10 }}><CalendarDays size={18} /><span style={{ flex: 1 }}>{beyond ? when.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) : "Une date plus loin"}</span>
            <input type="date" className="rp-field" style={{ width: 150, minHeight: 42, padding: "6px 12px" }} min={dayKey(new Date())} value={dayKey(when)} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Choisir une date" /></label>
          <h2 className="rp-title">À quelle heure ?</h2>
          <div className="rp-hour"><button type="button" onClick={() => move(-5)} aria-label="5 minutes plus tôt">−</button><input type="time" value={timeKey(when)} onChange={(e) => setTime(e.target.value)} aria-label="Heure de départ" /><button type="button" onClick={() => move(5)} aria-label="5 minutes plus tard">+</button></div>
          {error && <p role="alert" className="rp-error">{error}</p>}
          {info && <p role="status" className="rp-info">{info}</p>}
          <button type="button" className="rp-btn white" style={{ marginTop: 14 }} onClick={check}>Voir le prix</button>
          {editing && <button type="button" className="rp-btn text" onClick={() => { setEditing(null); setError(""); setFrom(EMPTY_PLACE); setTo(EMPTY_PLACE); }}>Ne plus modifier</button>}
        </> : <>
          <div className="rp-seg soft">
            <button type="button" aria-pressed={direction === "departure"} onClick={() => setDirection("departure")}>Je pars</button>
            <button type="button" aria-pressed={direction === "arrival"} onClick={() => setDirection("arrival")}>J’arrive</button>
          </div>
          <input className="rp-field" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={mode === "flight" ? "Numéro de vol ou ville" : "Numéro de train ou ville"} aria-label="Rechercher" />
          <h2 className="rp-title">{direction === "departure" ? "Prochains départs" : "Prochaines arrivées"}</h2>
          <div className="rp-box">
            {!items.length && <p className="rp-empty">{boardError ? "Horaires indisponibles pour le moment." : board ? (mode === "flight" ? "Aucun vol pour le moment." : "Aucun train pour le moment.") : "Chargement…"}</p>}
            {items.map((item) => <div key={item.id} className="rp-row">
              <b style={{ width: 52, fontSize: 17 }}>{clock(item.scheduled)}</b>
              <span className="rp-grow"><b style={{ display: "block" }}>{item.city || "Strasbourg"}</b><small className={item.status === "delayed" ? "rp-warn" : ""}>{item.number}{item.platform ? ` · Voie ${item.platform}` : ""} · {item.statusText}</small></span>
              <button type="button" className="rp-small white" onClick={() => choose(item)}>Choisir</button>
            </div>)}
          </div>
          <p className="rp-note"><Clock size={20} /><span>L’adresse {mode === "flight" ? "de l’aéroport" : "de la gare"} et l’heure se remplissent toutes seules.</span></p>
        </>}
      </div>
      <PriceSheet open={price} onClose={() => setPrice(false)} pickup={from.point} dropoff={to.point} summary={longDate(when)} confirmLabel={editing ? "Enregistrer" : "Réserver"} onConfirm={save} />
      <Modal portal open={listOpen} onClose={() => setListOpen(false)} title="Mes réservations" maxWidth={520}>
        <div className="rp-modal">
          {!requests.length && <p className="rp-empty">Aucune réservation à venir.</p>}
          {requests.map((item) => <div key={item.id} className="rp-card">
            <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><b>{longDate(item.scheduled_at)}</b>{item.estimated_price != null && <b>{money(item.estimated_price)}</b>}</div>
            <small style={{ marginTop: 8 }}>{item.pickup_address}</small><small>→ {item.dropoff_address}</small>
            <small className={item.status === "confirmed" ? "rp-ok" : "rp-warn"} style={{ marginTop: 8, fontWeight: 600 }}>{item.status === "confirmed" ? "Chauffeur trouvé" : item.status === "modified_pending" ? "Le chauffeur doit confirmer la modification" : "En attente d’un chauffeur"}{item.recurring ? ` · ${item.label || "Trajet récurrent"}` : ""}</small>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>{!item.recurring && <button type="button" className="rp-small" onClick={() => edit(item)}>Modifier</button>}<button type="button" className="rp-small rp-bad" onClick={() => cancel(item)}>Annuler</button></div>
          </div>)}
        </div>
      </Modal>
    </RiderLayout>
  );
}

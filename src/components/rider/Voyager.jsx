import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Briefcase, Clock, History, Home, MapPin, Plane, Search, TrainFront } from "lucide-react";
import MapView from "@/components/ArchiveMap";
import PlaceSearch from "@/components/maps/PlaceSearch";
import TripFields from "@/components/rider/TripFields";
import { money } from "@/components/ui/bits";
import { apiFetch } from "@/lib/archive-fetch";
import { AIRPORT, STATION } from "@/lib/vtc-transport";
import "@/styles/rider-pages.css";

const short = (address) => String(address || "").split(",")[0];
const hub = (spot) => ({ lat: spot.lat, lng: spot.lng, address: spot.name });

export function useRiderPlaces() {
  const [places, setPlaces] = useState({ home: null, work: null, recent: [], last: null });
  const load = useCallback(() => apiFetch("/api/riders/me/places").then(async (res) => { if (res.ok) setPlaces(await res.json()); }).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  async function save(key, place) {
    const res = await apiFetch("/api/riders/me/places", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, place }) });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Adresse non enregistrée. Réessayez.");
    setPlaces(data);
  }
  return { places, save };
}

/** Affiché seulement quand personne ne peut venir : le passager ne voit rien des chauffeurs. */
export function NoDriverBadge({ availability }) {
  if (!availability || Object.values(availability).some((entry) => entry.count > 0)) return null;
  return <div className="voy-near none" role="status"><i />Aucun chauffeur disponible pour le moment</div>;
}

/** Voyager au repos : destination, quatre raccourcis et dernier trajet. */
export function VoyagerPanel({ places, onSearch, onGo, onSetPlace, busy }) {
  const spots = [["home", "Maison", Home, places.home], ["work", "Travail", Briefcase, places.work], ["station", "Gare", TrainFront, hub(STATION)], ["airport", "Aéroport", Plane, hub(AIRPORT)]];
  return <div className="voy-panel animate-in">
    <button type="button" className="voy-go" onClick={onSearch}><Search size={21} aria-hidden="true" />Où allez-vous ?</button>
    <div className="voy-spots">{spots.map(([key, name, Icon, place]) => <button key={key} type="button" disabled={busy} onClick={() => place ? onGo(place) : onSetPlace(key)}><Icon size={20} aria-hidden="true" /><b>{name}</b><small>{key === "station" ? "Centrale" : key === "airport" ? "Entzheim" : place ? short(place.address) : "Ajouter"}</small></button>)}</div>
    {busy ? <p className="rp-note" role="status"><span className="spinner" /> Recherche de votre position…</p>
      : places.last && <button type="button" className="rp-row" onClick={() => onGo(places.last)}><span className="rp-ic"><History size={19} /></span><span className="rp-grow"><b style={{ display: "block", whiteSpace: "nowrap" }}>{short(places.last.address)}</b><small>Dernier trajet</small></span>{places.last.total ? <small>{money(places.last.total)}</small> : null}</button>}
  </div>;
}

function Row({ icon: Icon, title, text, onClick, side }) {
  return <div className="rp-row" style={{ minHeight: 58 }}><button type="button" className="rp-row" style={{ flex: 1, minWidth: 0, minHeight: 0, padding: 0 }} onClick={onClick}><span className="rp-ic"><Icon size={19} /></span><span className="rp-grow"><b style={{ display: "block", whiteSpace: "nowrap" }}>{title}</b>{text && <small style={{ whiteSpace: "nowrap" }}>{text}</small>}</span></button>{side}</div>;
}

/** Page pleine : départ et arrivée, adresses enregistrées, récentes, ou un point sur la carte. */
export function TripPage({ from, to, onFrom, onTo, onClose, onLater, places, onSavePlace, setting, onSetting, geo, estimating, notify }) {
  const [text, setText] = useState("");
  const [picking, setPicking] = useState(false);
  const [spot, setSpot] = useState(null);
  const [busy, setBusy] = useState(false);
  const go = (place) => onTo({ text: place.address, point: place });
  async function saveSpot(place) {
    setBusy(true);
    try { await onSavePlace(setting, { address: place.address, lat: place.lat, lng: place.lng }); onSetting(null); setText(""); go(place); }
    catch (e) { notify(e.message); }
    finally { setBusy(false); }
  }
  async function usePoint() {
    setBusy(true);
    let address = "Point sur la carte";
    try { const res = await apiFetch(`/api/geo/search?reverse=1&lat=${spot.lat}&lng=${spot.lng}`); address = (await res.json()).results?.[0]?.address || address; } catch { /* Libellé générique. */ }
    setBusy(false); setPicking(false); go({ ...spot, address });
  }
  const names = { home: "Maison", work: "Travail" };
  const change = (key) => <button type="button" className="rp-small" onClick={() => onSetting(key)}>{places[key] ? "Changer" : "Ajouter"}</button>;
  const body = <div className="voy-trip" role="dialog" aria-modal="true" aria-label="Votre trajet"><div className="rp">
    <div className="rp-head"><div className="rp-lead"><button type="button" className="rp-round" aria-label="Retour" onClick={() => picking ? setPicking(false) : setting ? onSetting(null) : onClose()}><ArrowLeft size={20} /></button><h1 style={{ fontSize: 24 }}>{setting ? names[setting] : picking ? "Sur la carte" : "Votre trajet"}</h1></div>
      {!setting && !picking && <button type="button" className="rp-pill" onClick={onLater}><Clock size={16} />Plus tard</button>}</div>
    {setting ? <><p className="rp-note" style={{ margin: "0 4px 12px" }}>Une seule fois : l’adresse reste enregistrée sur votre compte.</p><PlaceSearch value={text} onChangeText={setText} onSelect={saveSpot} placeholder={`Adresse : ${names[setting].toLowerCase()}`} bias={geo || undefined} autoFocus /></>
      : picking ? <><div className="rp-ride"><div className="rp-mapbox" style={{ height: "56dvh" }}><MapView center={spot || geo || undefined} zoom={14} dropoff={spot || undefined} onClick={setSpot} /></div></div><p className="rp-note">{spot ? "Touchez ailleurs pour déplacer le point." : "Touchez la carte à l’endroit où vous allez."}</p><button type="button" className="rp-btn white" disabled={!spot || busy} onClick={usePoint}>Aller ici</button></>
        : <>
          <TripFields from={from} to={to} onFrom={onFrom} onTo={onTo} onError={notify} bias={geo || undefined} autoFocus={Boolean(from.point)} />
          {estimating && <p className="rp-note" role="status"><span className="spinner" /> Calcul des prix…</p>}
          <div className="rp-box" style={{ marginTop: 12 }}>
            <Row icon={Home} title="Maison" text={places.home?.address} onClick={() => places.home ? go(places.home) : onSetting("home")} side={change("home")} />
            <Row icon={Briefcase} title="Travail" text={places.work?.address} onClick={() => places.work ? go(places.work) : onSetting("work")} side={change("work")} />
          </div>
          {places.recent.length > 0 && <><h2 className="rp-title">Récents</h2><div className="rp-box">{places.recent.map((place) => <Row key={place.address} icon={History} title={short(place.address)} text={place.address.split(",").slice(1).join(",").trim()} onClick={() => go(place)} />)}</div></>}
          <button type="button" className="rp-btn" style={{ marginTop: 14 }} onClick={() => setPicking(true)}><MapPin size={19} />Choisir sur la carte</button>
        </>}
  </div></div>;
  return typeof document === "undefined" ? null : createPortal(<div className="shell-dark">{body}</div>, document.body);
}

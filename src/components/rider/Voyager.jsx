import { useCallback, useEffect, useState } from "react";
import { Briefcase, Home, Plane, Search, TrainFront } from "lucide-react";
import PlaceSearch from "@/components/maps/PlaceSearch";
import TripFields from "@/components/rider/TripFields";
import CloseControl from "@/components/ui/CloseControl";
import { apiFetch } from "@/lib/archive-fetch";
import { AIRPORT, STATION } from "@/lib/vtc-transport";
import "@/styles/rider-pages.css";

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

const NAMES = { home: "Maison", work: "Travail" };

/** Voyager : un seul bouton. Au toucher, le clavier, le départ, l’arrivée et quatre logos apparaissent sur la carte. */
export function VoyagerPanel({ open, onOpen, onClose, from, to, onFrom, onTo, places, onGo, onSavePlace, geo, busy, notify }) {
  const [setting, setSetting] = useState(null);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const spots = [["home", "Maison", Home, places.home], ["work", "Travail", Briefcase, places.work], ["station", "Gare", TrainFront, hub(STATION)], ["airport", "Aéroport", Plane, hub(AIRPORT)]];
  async function saveSpot(place) {
    setSaving(true);
    try { await onSavePlace(setting, { address: place.address, lat: place.lat, lng: place.lng }); setSetting(null); setText(""); onGo(place); }
    catch (error) { notify(error.message); }
    finally { setSaving(false); }
  }
  // Appui long (ou clic droit) sur Maison ou Travail : changer l’adresse enregistrée.
  const change = (key) => NAMES[key] ? (event) => { event.preventDefault(); setSetting(key); } : undefined;
  if (busy || saving) return <div className="voy-go is-busy" role="status"><span className="spinner" />Calcul de votre trajet…</div>;
  if (!open) return <button type="button" className="voy-go animate-in" onClick={onOpen}><Search size={19} aria-hidden="true" />Où allez-vous ?</button>;
  return <div className="voy-panel animate-in">
    {setting ? <>
      <div className="voy-head"><b>Adresse : {NAMES[setting].toLowerCase()}</b><button type="button" className="rp-small" onClick={() => { setSetting(null); setText(""); }}>Annuler</button></div>
      <div className="voy-one"><PlaceSearch value={text} onChangeText={setText} onSelect={saveSpot} placeholder="Écrivez l’adresse" bias={geo || undefined} autoFocus /></div>
    </> : <>
      <div className="voy-trip"><TripFields from={from} to={to} onFrom={onFrom} onTo={onTo} onError={notify} bias={geo || undefined} autoFocus /><CloseControl onClick={onClose} label="Fermer" /></div>
      {(!to.text || to.point) && <div className="voy-spots">{spots.map(([key, name, Icon, place]) => <button key={key} type="button" aria-label={name} title={name} onContextMenu={change(key)} onClick={() => place ? onGo(place) : setSetting(key)}><Icon size={20} aria-hidden="true" /></button>)}</div>}
    </>}
  </div>;
}

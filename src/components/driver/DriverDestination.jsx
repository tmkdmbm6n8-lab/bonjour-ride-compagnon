import { useEffect, useRef, useState } from "react";
import { Building2, CircleCheck, House, Pencil, Pin, Plane, Star, TrainFront } from "lucide-react";
import PlaceSearch from "@/components/maps/PlaceSearch";
import Modal from "@/components/ui/Modal";
import { apiFetch } from "@/lib/archive-fetch";

import { useSession } from "@/lib/archive-auth";
import { AIRPORT, STATION } from "@/lib/vtc-transport";

const SHORTCUTS = [
  { id: "home", label: "Maison", icon: House },
  { id: "favorite", label: "Favori", icon: Star },
  { id: "center", label: "Centre-ville", icon: Building2, place: { address: "Place Kléber, 67000 Strasbourg", lat: 48.5833, lng: 7.7458 } },
  { id: "station", label: "Gare", icon: TrainFront, place: { address: STATION.name, lat: STATION.lat, lng: STATION.lng } },
  { id: "airport", label: "Aéroport", icon: Plane, place: { address: AIRPORT.name, lat: AIRPORT.lat, lng: AIRPORT.lng } },
];

/** Nom court de la destination en cours : Maison, Gare… ou l’adresse. */
export function destinationName(address, userId) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(`strasdrive:destination-shortcuts:${userId}`) || "{}") || {}; } catch { /* Stockage indisponible. */ }
  const found = SHORTCUTS.find((s) => (s.place || saved[s.id])?.address === address);
  return { label: found?.label || String(address || "").split(",")[0], icon: found?.icon || Pin, short: Boolean(found) };
}

export default function DriverDestination({ destination, reload, position }) {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const storageKey = userId ? `strasdrive:destination-shortcuts:${userId}` : null;
  const [saved, setSaved] = useState({});
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({ text: "", place: null });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [target, setTarget] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const pending = useRef(false);
  const mode = result && result.previous === destination ? result.value : destination;
  const isActive = mode?.active === true && Boolean(mode.target);

  useEffect(() => {
    if (!open || !storageKey) {
      setSaved({});
      return;
    }
    try {
      setSaved(JSON.parse(localStorage.getItem(storageKey) || "{}") || {});
    } catch {
      setSaved({});
    }
  }, [open, storageKey]);

  useEffect(() => {
    if (!open || mode) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setLoadError("Le serveur met trop de temps à répondre.");
    }, 10000);

    async function load() {
      try {
        const response = await apiFetch("/api/drivers/me/destination", { signal: controller.signal });
        const value = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(value.error || "Impossible de charger les activations.");
        if (!Number.isInteger(value?.remaining)) throw new Error("Le quota est indisponible.");
        setResult({ previous: destination, value });
        reload();
      } catch (err) {
        if (!controller.signal.aborted) setLoadError(err.message || "Connexion indisponible.");
      } finally {
        clearTimeout(timeout);
      }
    }

    void load();
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [open, mode, destination, attempt, reload]);

  function retry() {
    setLoadError("");
    setAttempt((current) => current + 1);
  }

  function show() {
    setText("");
    setTarget(null);
    setEditing(null);
    setError("");
    retry();
    reload();
    setOpen(true);
  }

  async function change(action, place = target) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/drivers/me/destination", {
        method: "POST",
        body: JSON.stringify({ action, target: place }),
      });
      const value = await response.json();
      if (!response.ok) throw new Error(value.error || "Modification impossible");
      setResult({ previous: destination, value });
      setText("");
      setTarget(null);
      if (action === "activate") setOpen(false);
      reload();
    } catch (err) {
      setError(err.message || "Connexion indisponible");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function selectPlace(place) {
    setText(place.address);
    setTarget(place);
    setError("");
  }

  function editShortcut(shortcut) {
    const place = saved[shortcut.id] || null;
    setDraft({ text: place?.address || "", place });
    setEditing(shortcut);
    setError("");
  }

  function saveShortcut() {
    if (!draft.place || !editing) return;
    try {
      if (!storageKey) throw new Error();
      const next = { ...saved, [editing.id]: draft.place };
      localStorage.setItem(storageKey, JSON.stringify(next));
      setSaved(next);
      setEditing(null);
      setError("");
    } catch {
      setError("Impossible d’enregistrer cette adresse sur cet appareil.");
    }
  }

  function choose(shortcut) {
    const place = shortcut.place || saved[shortcut.id];
    if (!place) return editShortcut(shortcut);
    setText("");
    setTarget({ ...place, label: shortcut.label });
    setError("");
  }

  return <>
    <button type="button"
      className={`drv-island-btn drv-destination-shortcut${isActive ? " is-active" : ""}`}
      aria-label="Mode Destination" aria-haspopup="dialog" aria-expanded={open}
      title="Mode Destination" onClick={show}>
      <Pin size={18} aria-hidden="true" />
    </button>
    <Modal open={open} title={editing ? editing.label : isActive ? "Mode Destination" : "Où allez-vous ?"} portal onClose={() => !busy && (editing ? setEditing(null) : setOpen(false))}><div className="rp-modal ds-sheet">
      {editing ? <>
        <PlaceSearch key={editing.id} value={draft.text} committedValue={draft.place?.address}
          bias={position} icon={Pin} placeholder="Rechercher une adresse"
          onChangeText={(value) => setDraft({ text: value, place: null })}
          onSelect={(place) => setDraft({ text: place.address, place })} />
        <button type="button" className="rp-btn white" disabled={!draft.place} onClick={saveShortcut}>Enregistrer</button>
      </> : mode ? isActive ? <>
        <p><strong>Vers {destinationName(mode.target.address, userId).label}</strong><br /><small>{mode.target.address}</small></p>
        <button type="button" className="rp-btn" disabled={busy} onClick={() => change("deactivate")}>Arrêter</button>
      </> : <>
        <p className="ds-left">{mode.remaining > 0 ? `${mode.remaining} fois restante${mode.remaining > 1 ? "s" : ""} aujourd’hui` : "Déjà utilisé deux fois aujourd’hui"}</p>
        <PlaceSearch value={text} committedValue={target?.address} bias={position} icon={Pin}
          placeholder="Une autre adresse"
          onChangeText={(value) => { setText(value); setTarget(null); }}
          onSelect={selectPlace} />
        <div className="ds-list">{SHORTCUTS.map((shortcut) => {
          const { icon: Icon } = shortcut, place = shortcut.place || saved[shortcut.id];
          const selected = Boolean(place && target?.address === place.address);
          return <div key={shortcut.id} className={selected ? "on" : ""}>
            <button type="button" aria-pressed={selected} disabled={busy} onClick={() => choose(shortcut)}><i><Icon size={19} aria-hidden="true" /></i><span><b>{shortcut.label}</b><small>{place?.address || "Ajouter une adresse"}</small></span></button>
            {!shortcut.place && <button type="button" className="ds-edit" aria-label={`Modifier ${shortcut.label}`} onClick={() => editShortcut(shortcut)}><Pencil size={17} /></button>}
            {selected && <CircleCheck size={21} aria-hidden="true" />}
          </div>;
        })}</div>
        <button type="button" className="rp-btn white" disabled={!target || busy || mode.remaining <= 0} onClick={() => change("activate")}>{busy ? "Un instant…" : target ? `Activer vers ${target.label || target.address.split(",")[0]}` : "Activer"}</button>
      </> : loadError ? <>
        <p role="alert">{loadError}</p>
        <button type="button" className="rp-btn" onClick={retry}>Réessayer</button>
      </> : <p role="status">Chargement…</p>}
      {error && <p role="alert" className="rp-bad">{error}</p>}
    </div></Modal>
  </>;
}

/** Bandeau de l’accueil quand le mode est actif : « Vers Maison » et « Arrêter ». */
export function DestinationBar({ target, reload }) {
  const { data: session } = useSession();
  const [busy, setBusy] = useState(false);
  const { label, icon: Icon, short } = destinationName(target.address, session?.user?.id);
  async function stop() {
    setBusy(true);
    try { await apiFetch("/api/drivers/me/destination", { method: "POST", body: JSON.stringify({ action: "deactivate" }) }); reload(); } finally { setBusy(false); }
  }
  return <div className="ds-bar"><i><Icon size={20} aria-hidden="true" /></i><span><b>Vers {label}</b>{short && <small>{target.address}</small>}</span><button type="button" disabled={busy} onClick={stop}>Arrêter</button></div>;
}

/** Itinéraire vers la destination active, demandé une seule fois par destination. */
export function useDestinationLine(destination, position) {
  const key = destination?.active && destination.target ? `${destination.target.lat},${destination.target.lng}` : "";
  const from = useRef(position), [line, setLine] = useState({ key: "", geometry: null });
  from.current = position;
  const located = Boolean(position);
  useEffect(() => {
    if (!key || !located) return undefined;
    let live = true;
    apiFetch(`/api/drivers/me/destination?from=${from.current.lat},${from.current.lng}`).then((r) => r.json())
      .then((value) => live && setLine({ key, geometry: value.routeGeometry || null })).catch(() => {});
    return () => { live = false; };
  }, [key, located]);
  return key && line.key === key ? line.geometry : null;
}

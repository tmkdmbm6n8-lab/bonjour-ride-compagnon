import { useEffect, useRef, useState } from "react";
import { Building2, House, Pin, Plane, Star, TrainFront } from "lucide-react";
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

export default function DriverDestination({ destination, reload, position }) {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const storageKey = userId ? `strasdrive:destination-shortcuts:${userId}` : null;
  const [saved, setSaved] = useState({});
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState({ text: "", place: null });
  const pressTimer = useRef(null);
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
    return () => clearTimeout(pressTimer.current);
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
      if (action === "deactivate") {
        setText("");
        setTarget(null);
      }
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
    clearTimeout(pressTimer.current);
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

  function useShortcut(shortcut) {
    if (!shortcut.place && !saved[shortcut.id]) {
      editShortcut(shortcut);
    } else if (isActive) {
      setError("Désactivez d’abord la destination en cours.");
    } else if (mode.remaining <= 0) {
      setError("Vous avez utilisé vos deux activations du jour.");
    } else if (shortcut.place) {
      selectPlace(shortcut.place);
    } else {
      void change("activate", saved[shortcut.id]);
    }
  }

  return <>
    <button type="button"
      className={`drv-island-btn drv-destination-shortcut${isActive ? " is-active" : ""}`}
      aria-label="Mode Destination" aria-haspopup="dialog" aria-expanded={open}
      title="Mode Destination" onClick={show}>
      <Pin size={18} aria-hidden="true" />
    </button>
    <Modal open={open} title="Mode Destination" portal keyboardSafe onClose={() => !busy && (editing ? setEditing(null) : setOpen(false))}>
      {editing ? <>
        <p><strong>{editing.label}</strong></p>
        <PlaceSearch key={editing.id} value={draft.text} committedValue={draft.place?.address}
          bias={position} icon={Pin} placeholder="Rechercher une adresse"
          onChangeText={(value) => setDraft({ text: value, place: null })}
          onSelect={(place) => setDraft({ text: place.address, place })} />
        <button type="button" className="btn btn-primary btn-full mt-4" disabled={!draft.place}
          onClick={saveShortcut}>Enregistrer</button>
      </> : mode ? <>
        <p>{mode.remaining} / 2 activations restantes aujourd’hui</p>
        <div className="drv-destination-presets" role="group" aria-label="Raccourcis de destination">
          {SHORTCUTS.map((shortcut) => {
            const { icon: Icon } = shortcut;
            const editable = !shortcut.place;
            const place = shortcut.place || saved[shortcut.id];
            const selected = Boolean(place && (isActive ? mode.target : target)?.address === place.address);
            return <div className="drv-destination-preset" key={shortcut.id}>
              <button type="button" className={`drv-island-btn${selected ? " is-active" : ""}`}
                aria-label={shortcut.label} aria-pressed={selected} disabled={busy}
                onClick={() => useShortcut(shortcut)}
                onPointerDown={editable ? (event) => {
                  if (event.button !== 0) return;
                  clearTimeout(pressTimer.current);
                  pressTimer.current = setTimeout(() => editShortcut(shortcut), 500);
                } : undefined}
                onPointerUp={() => clearTimeout(pressTimer.current)}
                onPointerCancel={() => clearTimeout(pressTimer.current)}
                onPointerLeave={() => clearTimeout(pressTimer.current)}
                onContextMenu={editable ? (event) => { event.preventDefault(); editShortcut(shortcut); } : undefined}>
                <Icon size={20} aria-hidden="true" />
              </button>
              <span>{shortcut.label}</span>
            </div>;
          })}
        </div>
        <small className="drv-destination-preset-hint">Appui long sur Maison ou Favori pour modifier l’adresse.</small>
        {isActive ? <>
          <p><strong>Destination active</strong><br />{mode.target.address}</p>
          <button type="button" className="btn btn-secondary btn-full" disabled={busy}
            onClick={() => change("deactivate")}>Désactiver</button>
        </> : mode.remaining > 0 && <>
          <PlaceSearch value={text} committedValue={target?.address} bias={position} icon={Pin}
            placeholder="Rechercher une adresse"
            onChangeText={(value) => { setText(value); setTarget(null); }}
            onSelect={selectPlace} />
          <button type="button" className="btn btn-primary btn-full mt-4" disabled={!target || busy}
            onClick={() => change("activate")}>Activer</button>
        </>}
      </> : loadError ? <>
        <p role="alert">{loadError}</p>
        <button type="button" className="btn btn-secondary btn-full" onClick={retry}>Réessayer</button>
      </> : <p role="status">Chargement des activations…</p>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  </>;
}

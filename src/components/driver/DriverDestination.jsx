import { useEffect, useRef, useState } from "react";
import { Pin } from "lucide-react";
import PlaceSearch from "@/components/maps/PlaceSearch";
import Modal from "@/components/ui/Modal";
import { apiFetch } from "@/lib/archive-fetch";

export default function DriverDestination({ destination, reload, position }) {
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
    setError("");
    retry();
    reload();
    setOpen(true);
  }

  async function change(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await apiFetch("/api/drivers/me/destination", {
        method: "POST",
        body: JSON.stringify({ action, target }),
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

  return <>
    <button type="button"
      className={`drv-island-btn drv-destination-shortcut${isActive ? " is-active" : ""}`}
      aria-label="Mode Destination" aria-haspopup="dialog" aria-expanded={open}
      title="Mode Destination" onClick={show}>
      <Pin size={18} aria-hidden="true" />
    </button>
    <Modal open={open} title="Mode Destination" portal keyboardSafe onClose={() => !busy && setOpen(false)}>
      {mode ? <>
        <p>{mode.remaining} / 2 activations restantes aujourd’hui</p>
        {isActive ? <>
          <p><strong>Destination active</strong><br />{mode.target.address}</p>
          <button type="button" className="btn btn-secondary btn-full" disabled={busy}
            onClick={() => change("deactivate")}>Désactiver</button>
        </> : mode.remaining > 0 && <>
          <PlaceSearch value={text} committedValue={target?.address} bias={position} icon={Pin}
            placeholder="Rechercher une adresse"
            onChangeText={(value) => { setText(value); setTarget(null); }}
            onSelect={(place) => { setTarget(place); setText(place.address); }} />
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

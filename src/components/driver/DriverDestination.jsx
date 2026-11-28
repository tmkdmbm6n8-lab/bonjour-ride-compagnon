import { useRef, useState } from "react";
import { Flag } from "lucide-react";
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
  const pending = useRef(false);
  const mode = result && result.previous === destination ? result.value : destination;

  function show() {
    setText("");
    setTarget(null);
    setError("");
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
      className={`drv-island-btn driver-destination-button ${mode?.active ? "is-active" : ""}`}
      aria-label="Mode Destination" aria-haspopup="dialog" aria-expanded={open}
      title="Mode Destination" onClick={show}>
      <Flag size={18} aria-hidden="true" />
    </button>
    <Modal open={open} title="Mode Destination" portal keyboardSafe onClose={() => !busy && setOpen(false)}>
      {mode ? <>
        <p>{mode.remaining} / 2 activations restantes aujourd’hui</p>
        {mode.active ? <>
          <p><strong>Destination active</strong><br />{mode.target.address}</p>
          <button type="button" className="btn btn-secondary btn-full" disabled={busy}
            onClick={() => change("deactivate")}>Désactiver</button>
        </> : mode.remaining > 0 && <>
          <PlaceSearch value={text} committedValue={target?.address} bias={position} icon={Flag}
            placeholder="Rechercher une adresse"
            onChangeText={(value) => { setText(value); setTarget(null); }}
            onSelect={(place) => { setTarget(place); setText(place.address); }} />
          <button type="button" className="btn btn-primary btn-full mt-4" disabled={!target || busy}
            onClick={() => change("activate")}>Activer</button>
        </>}
      </> : <p role="status">Chargement des activations…</p>}
      {error && <p role="alert">{error}</p>}
    </Modal>
  </>;
}

import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import Modal from "@/components/ui/Modal";

export default function FinishRideButton({ onConfirm, disabled = false, onOpenChange = undefined, compact = false }) {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const pending = useRef(false);
  // Prévient la page : tant que la fenêtre est ouverte, la carte native ne doit plus capter les touchers.
  useEffect(() => {
    onOpenChange?.(open);
    return () => onOpenChange?.(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [error, setError] = useState("");
  async function confirm() {
    if (pending.current || disabled) return;
    setError("");
    pending.current = true;
    setBusy(true);
    try {
      if ((await onConfirm()) !== false) setOpen(false);
    } catch {
      setError("La course n’a pas pu être terminée. Réessayez.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={compact ? "drv-b-pause" : "btn btn-primary btn-lg btn-full finish-ride-main"}
        aria-label="Terminer la course"
        onClick={() => {
          document.activeElement?.blur?.();
          setOpen(true);
        }}
        disabled={disabled}
      >
        <CheckCircle2 size={18} />
        {!compact && "Terminer la course"}
      </button>
      <Modal
        portal
        keyboardSafe
        sheetOnMobile={false}
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        closable={!busy}
        title="Terminer cette course ?"
      >
        <p className="small mb-4">
          Le passager est-il descendu du véhicule ? Vous pouvez terminer la course maintenant, même avant la destination
          prévue.
        </p>
        {error && (
          <p role="alert" className="input-error-msg mb-3">
            {error}
          </p>
        )}
        <div className="finish-ride-confirm-actions">
          <button type="button" className="btn btn-secondary btn-full" disabled={busy} onClick={() => setOpen(false)}>
            Non, continuer la course
          </button>
          <button type="button" className="btn btn-primary btn-full" disabled={busy || disabled} onClick={confirm}>
            {busy ? "Validation…" : "Oui, terminer la course"}
          </button>
        </div>
      </Modal>
    </>
  );
}

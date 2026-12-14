import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "@/lib/archive-auth";
import { authenticateOwner, biometricLockEnabled, biometricPluginAvailable } from "@/lib/native-biometric";

// Délai passé en arrière-plan avant de redemander Face ID.
const LOCK_AFTER_MS = 2 * 60 * 1000;

/** Écran de verrouillage : Face ID / Touch ID (ou code de l'iPhone) au démarrage et après un moment en arrière-plan. */
export default function BiometricLock() {
  const { status } = useSession();
  const [locked, setLocked] = useState(false);
  const hiddenAt = useRef(null);
  const checking = useRef(false);
  const started = useRef(false);

  const unlock = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      if (await authenticateOwner()) setLocked(false);
    } finally {
      checking.current = false;
    }
  }, []);

  // Démarrage de l'app : verrouillé tout de suite si le chauffeur l'a demandé.
  useEffect(() => {
    if (status !== "authenticated" || started.current || !biometricPluginAvailable()) return;
    started.current = true;
    if (biometricLockEnabled()) setLocked(true);
  }, [status]);

  // Retour au premier plan après un moment : on reverrouille, sauf pendant une course.
  useEffect(() => {
    if (!biometricPluginAvailable()) return undefined;
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
      hiddenAt.current = null;
      if (away >= LOCK_AFTER_MS && biometricLockEnabled() && !window.__sdNoLock) setLocked(true);
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    if (locked) void unlock();
  }, [locked, unlock]);

  if (!locked) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="StrasDrive verrouillé"
      style={{
        position: "fixed", inset: 0, zIndex: 2147483000, background: "#08090c", color: "#fafaf9",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 18, padding: 24,
      }}
    >
      <strong style={{ fontSize: 28, letterSpacing: 0.5, color: "#f5b800" }}>StrasDrive</strong>
      <p style={{ margin: 0, color: "#a8a29e", textAlign: "center" }}>Application verrouillée</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => void unlock()}>Déverrouiller</button>
    </div>
  );
}

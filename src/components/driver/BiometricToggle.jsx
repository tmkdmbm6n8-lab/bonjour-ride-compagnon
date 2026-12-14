import { useEffect, useState } from "react";
import { biometricLockEnabled, biometricStatus, setBiometricLockEnabled, authenticateOwner } from "@/lib/native-biometric";

/** Réglage « Verrouiller l'app » : visible seulement dans l'app iPhone, quand Face ID, Touch ID ou un code est configuré. */
export default function BiometricToggle() {
  const [info, setInfo] = useState(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let alive = true;
    biometricStatus().then((status) => { if (alive) { setInfo(status); setOn(biometricLockEnabled()); } });
    return () => { alive = false; };
  }, []);

  if (!info?.available) return null;
  const label = info.type === "faceid" ? "Face ID" : info.type === "touchid" ? "Touch ID" : "le code de l’iPhone";

  async function toggle() {
    if (!on && !(await authenticateOwner("Activer le verrouillage de StrasDrive"))) return;
    const next = !on;
    setBiometricLockEnabled(next);
    setOn(next);
  }

  return (
    <label className="sd-cash-choice">
      <span><strong>Verrouiller l’app</strong><small>Demander {label} à l’ouverture et après un moment hors de l’app.</small></span>
      <input type="checkbox" checked={on} onChange={() => void toggle()} />
    </label>
  );
}

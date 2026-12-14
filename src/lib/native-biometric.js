// Verrouillage de l'app par Face ID / Touch ID (code de l'iPhone en secours). Sans effet hors de l'app iPhone.
import { Capacitor, registerPlugin } from "@capacitor/core";

const Biometric = registerPlugin("StrasDriveBiometric");
const KEY = "sd-biometric-lock";

export function biometricPluginAvailable() {
  try {
    return Boolean(Capacitor.isNativePlatform?.() && Capacitor.isPluginAvailable?.("StrasDriveBiometric"));
  } catch {
    return false;
  }
}

/** { available, type } : type vaut « faceid », « touchid » ou « passcode ». */
export async function biometricStatus() {
  if (!biometricPluginAvailable()) return { available: false, type: "none" };
  try {
    return await Biometric.isAvailable();
  } catch {
    return { available: false, type: "none" };
  }
}

export async function authenticateOwner(reason = "Déverrouiller StrasDrive") {
  try {
    const result = await Biometric.authenticate({ reason });
    return Boolean(result?.success);
  } catch {
    return false;
  }
}

export function biometricLockEnabled() {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setBiometricLockEnabled(on) {
  try { if (on) localStorage.setItem(KEY, "1"); else localStorage.removeItem(KEY); } catch { /* mémoire indisponible */ }
}

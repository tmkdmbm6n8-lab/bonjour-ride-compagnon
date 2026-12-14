// Fonctions de l'iPhone : vibration, écran allumé. Sans effet dans un navigateur ou sur Android sans le plugin.
import { Capacitor, registerPlugin } from "@capacitor/core";

const Device = registerPlugin("StrasDriveDevice");

function available() {
  try {
    return Boolean(Capacitor.isNativePlatform?.() && Capacitor.isPluginAvailable?.("StrasDriveDevice"));
  } catch {
    return false;
  }
}

/** Vibre selon un motif [vibration, pause, vibration, …] en millisecondes (iPhone natif, sinon navigateur). */
export function vibrate(pattern) {
  try {
    if (available()) {
      Device.vibrate({ pattern: Array.isArray(pattern) ? pattern : [Number(pattern) || 0] }).catch(() => {});
      return;
    }
    navigator.vibrate?.(pattern);
  } catch { /* non pris en charge */ }
}

/** Pastille rouge sur l'icône de l'app (0 = aucune). */
export function setAppBadge(count) {
  try {
    if (available()) Device.setBadge({ count: Math.max(0, Math.round(Number(count) || 0)) }).catch(() => {});
  } catch { /* non pris en charge */ }
}

/** Empêche (ou autorise de nouveau) la mise en veille de l'écran. */
export function keepScreenAwake(on) {
  try {
    if (available()) Device.keepAwake({ on: Boolean(on) }).catch(() => {});
  } catch { /* non pris en charge */ }
}

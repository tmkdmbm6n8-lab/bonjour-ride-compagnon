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

/** Remplace les rappels de réservation de l'iPhone : [{ id, title, body, at (ms) }]. Les rappels déjà passés sont ignorés. */
export function scheduleReminders(items) {
  try {
    if (!available()) return;
    const list = (Array.isArray(items) ? items : [])
      .filter((i) => i && i.id && Number(i.at) > Date.now() + 5000)
      .slice(0, 40)
      .map((i) => ({ id: String(i.id), title: String(i.title || "StrasDrive"), body: String(i.body || ""), at: Number(i.at) }));
    Device.scheduleReminders({ items: list }).catch(() => {});
  } catch { /* non pris en charge */ }
}

const REVIEW_KEY = "sd-review-asked-at";
const RIDES_KEY = "sd-completed-rides";

/** À appeler après chaque course terminée : demande un avis App Store après 5 courses, au plus tous les 120 jours. */
export function noteCompletedRide() {
  try {
    if (!available()) return;
    const count = (Number(localStorage.getItem(RIDES_KEY)) || 0) + 1;
    localStorage.setItem(RIDES_KEY, String(count));
    const last = Number(localStorage.getItem(REVIEW_KEY)) || 0;
    if (count < 5 || Date.now() - last < 120 * 24 * 3600 * 1000) return;
    localStorage.setItem(REVIEW_KEY, String(Date.now()));
    setTimeout(() => { Device.requestReview().catch(() => {}); }, 4000);
  } catch { /* non pris en charge */ }
}

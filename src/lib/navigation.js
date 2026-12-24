// Driver turn-by-turn: external GPS apps (Google Maps / Waze). In-app legs come from the server (see vtc-routing.js).

export const NAV_APPS = { google: "Google Maps", waze: "Waze", apple: "Plans" };
const APP_KEY = "strasdrive.navApp";
const AUTO_KEY = "strasdrive.navAuto";
let memoryNavApp = null;

/** Le chauffeur appuie sur l’icône : le trajet part dans son application. */
export const NAV_NOTE = "L’application choisie apparaît sur la carte pendant vos courses. La carte StrasDrive reste votre navigation.";

/** Deep link that opens the chosen GPS app in driving navigation to `dest` ({lat,lng}). */
export function navigationUrl(app, dest) {
  if (dest?.lat == null && dest?.address) {
    const place = encodeURIComponent(dest.address);
    if (app === "apple") return `https://maps.apple.com/?daddr=${place}&dirflg=d`;
    if (app === "waze") return `https://waze.com/ul?q=${place}&navigate=yes`;
    return `https://www.google.com/maps/dir/?api=1&destination=${place}&travelmode=driving&dir_action=navigate`;
  }
  const lat = Number(dest?.lat),
    lng = Number(dest?.lng);
  if (
    dest?.lat == null ||
    dest?.lng == null ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    Math.abs(lat) > 90 ||
    Math.abs(lng) > 180
  )
    return null;
  if (app === "apple") return `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=d`;
  if (app === "waze") return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving&dir_action=navigate`;
}

export function getNavApp() {
  try {
    const app = localStorage.getItem(APP_KEY);
    return Object.hasOwn(NAV_APPS, app) ? app : null;
  } catch {
    return memoryNavApp;
  }
}
export function setNavApp(app) {
  memoryNavApp = Object.hasOwn(NAV_APPS, app) ? app : null;
  try {
    if (memoryNavApp) localStorage.setItem(APP_KEY, memoryNavApp);
    else localStorage.removeItem(APP_KEY);
  } catch {
    /* Retain the explicit choice in memory if storage is unavailable. */
  }
}
export function getNavAuto() {
  try {
    return localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    return true;
  }
}
export function setNavAuto(on) {
  try {
    localStorage.setItem(AUTO_KEY, on ? "1" : "0");
  } catch {
    /* private mode */
  }
}

/** Dispatch a normal same-tab link, so iOS can hand it to the installed GPS app.
 * A null window.open result does not indicate failure for mobile app handoffs.
 * True means the link was dispatched, not confirmation that an app is installed.
 */
export function openNavigation(app, dest) {
  const url = navigationUrl(app, dest);
  if (!url) return false;
  const link = document.createElement("a");
  link.href = url;
  link.target = "_self";
  link.hidden = true;
  try {
    document.body.appendChild(link);
    link.click();
    return true;
  } catch {
    return false;
  } finally {
    link.remove();
  }
}

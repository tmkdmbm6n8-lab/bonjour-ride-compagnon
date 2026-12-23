// Connexion Google ou Apple demandée par l'app iPhone ou Android : le site s'en souvient le temps de l'aller-retour.
const KEY = "strasdrive:app-login";
const LIFETIME_MS = 10 * 60 * 1000;

export function rememberAppLogin(value) {
  sessionStorage.setItem(KEY, JSON.stringify({ ...value, at: Date.now() }));
}
export function pendingAppLogin() {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) || "null");
    return value?.challenge && Date.now() - value.at < LIFETIME_MS ? value : null;
  } catch { return null; }
}
export function forgetAppLogin() {
  try { sessionStorage.removeItem(KEY); } catch { /* Stockage indisponible. */ }
}

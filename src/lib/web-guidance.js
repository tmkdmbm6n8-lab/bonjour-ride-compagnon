// Guidage affiché sur le site pendant une course (l'app a son propre guidage natif et n'utilise pas ce fichier).
import { haversineDistance } from "./utils/geo";

const RAD = Math.PI / 180;
const meters = (a, b) => haversineDistance(a[1], a[0], b[1], b[0]) * 1000;

/** Prépare un itinéraire : distance cumulée de chaque point, et point de chaque manœuvre. */
export function prepareRoute(route) {
  const line = route?.geometry;
  if (!Array.isArray(line) || line.length < 2) return null;
  const at = [0];
  for (let i = 1; i < line.length; i++) at.push(at[i - 1] + meters(line[i - 1], line[i]));
  let from = 0;
  const steps = (route.steps || []).map((step) => {
    // Les manœuvres se suivent : on cherche toujours plus loin que la précédente (demi-tours, routes parallèles).
    let best = from, distance = Infinity;
    for (let i = from; i < line.length; i++) {
      const d = meters(line[i], step.location);
      if (d < distance) { best = i; distance = d; }
      if (d < 1) break;
    }
    from = best;
    return { ...step, at: at[best] };
  });
  return { line, at, steps, limits: route.limits || [], total: at.at(-1), seconds: route.durationSeconds || 0 };
}

/** Place du chauffeur sur l'itinéraire, ou null s'il en est à plus de 60 m. */
export function locate(ready, position, minimum = 0) {
  if (!ready || !Number.isFinite(position?.lat) || !Number.isFinite(position?.lng)) return null;
  const { line, at } = ready;
  const sx = 111195 * Math.cos(position.lat * RAD), sy = 111195;
  const moving = Number.isFinite(position.heading) && position.speed > 1;
  let best = null;
  for (let i = 0; i < line.length - 1; i++) {
    if (at[i + 1] < minimum - 40) continue; // pas de retour en arrière sur le trajet
    const ax = (line[i][0] - position.lng) * sx, ay = (line[i][1] - position.lat) * sy;
    const dx = (line[i + 1][0] - line[i][0]) * sx, dy = (line[i + 1][1] - line[i][1]) * sy;
    const len = dx * dx + dy * dy;
    if (!len) continue;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
    const off = Math.hypot(ax + t * dx, ay + t * dy);
    // Deux sens d'une même avenue : celui où l'on roule l'emporte.
    const turn = moving ? Math.abs(((Math.atan2(dx, dy) / RAD - position.heading + 540) % 360) - 180) : 0;
    const score = off + (turn > 100 ? 30 : 0);
    if (!best || score < best.score - 1) best = { score, off, index: i, done: at[i] + t * (at[i + 1] - at[i]) };
  }
  return best && best.off <= 60 ? best : null;
}

const ICONS = { uturn: "uturn", "sharp left": "left", left: "left", "slight left": "slight-left", "sharp right": "right", right: "right", "slight right": "slight-right", straight: "straight" };

/** Consigne, reste à faire et limitation à l'endroit où se trouve le chauffeur. */
export function guidanceAt(ready, place) {
  if (!ready || !place) return null;
  const step = ready.steps.find((s) => s.type !== "depart" && s.at > place.done + 5) || ready.steps.at(-1);
  const left = Math.max(0, ready.total - place.done);
  const limit = ready.limits.filter((l) => l[0] <= place.index).pop()?.[1] || 0;
  let next = null;
  if (step && step.type !== "depart") {
    const round = /roundabout|rotary/.test(step.type || "");
    const arrive = step.type === "arrive";
    next = {
      icon: arrive ? "arrive" : round ? "roundabout" : ICONS[step.modifier] || "straight",
      arrive,
      street: arrive ? "" : step.name || step.instruction || "",
      distance: spoken(Math.max(0, step.at - place.done)),
      // Voies : à l'approche seulement, comme dans l'app.
      lanes: step.at - place.done <= 400 ? step.lanes || [] : [],
      exit: round && step.exit ? `${step.exit === 1 ? "1re" : `${step.exit}e`} sortie` : "",
    };
  }
  return { next, limit, meters: left, seconds: ready.total > 0 ? (ready.seconds * left) / ready.total : 0 };
}

/** « 40 m », « 350 m », « 1,2 km » : arrondi pour être lu d'un coup d'œil. */
export function spoken(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(1).replace(".", ",")} km`;
  return `${m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50} m`;
}

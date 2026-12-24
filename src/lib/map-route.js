import { projectRoute } from "./navigation-progress";
const rendered = new WeakMap();
const drawing = new WeakSet();
const WIDTH = ['interpolate', ['exponential', 1.5], ['zoom'], 10, 1.5, 13, 2.5, 15, 4, 16, 6, 17, 9, 18, 14, 19, 22, 20, 32, 22, 60];
/** Nette près de la voiture, douce au loin. */
const GRADIENT = ['interpolate', ['linear'], ['line-progress'], 0, '#ffffff', 0.45, '#d5d7dc', 1, '#6c6f78'];
const plain = new WeakSet();
/** Page de course du chauffeur : ligne blanche partout, sans dégradé, comme dans le guidage de l'app. */
export const plainRoute = (map) => plain.add(map);
// Mêmes largeurs, même bord bleu et mêmes traits que le guidage de l'app (la route du logo : 7 m de trait, 8 m de vide).
// Pour enlever les traits : passer ROAD_DASHES à false.
const ROAD_DASHES = true;
const DASH = 7, PERIOD = 15, DASH_AHEAD = 1300;
const wide = (k) => ['interpolate', ['linear'], ['zoom'], 10, 8 * k, 13, 9 * k, 16, 11 * k, 19, 22 * k, 22, 28 * k];
const plainLayers = [
  { id: 'route-edge', source: 'route', paint: { 'line-color': '#2f7ac6', 'line-width': wide(1.5) } },
  { id: 'route-line', source: 'route', paint: { 'line-color': '#ffffff', 'line-width': wide(1) } },
  { id: 'route-dashes', source: 'route-dashes', flat: true, paint: {
    'line-color': '#44403c', 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1.4, 16, 1.9, 17, 2.5, 19, 3.8],
    'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.4, 0, 15.2, 1],
  } },
];

/** Traits entiers devant la voiture. Comptés depuis l'arrivée : ils ne bougent pas quand la ligne raccourcit. */
export function roadDashes(path) {
  if (!path || path.length < 2) return [];
  const steps = path.slice(1).map((p, i) => meters(path[i], p));
  let left = steps.reduce((a, b) => a + b, 0);
  const start = left, out = [];
  let current = null;
  for (let i = 0; i < steps.length && start - left < DASH_AHEAD; i++) {
    const size = steps[i], end = left - size;
    while (left - end > 0.001) {
      const inside = left % PERIOD || PERIOD; // reste jusqu'au prochain multiple, en allant vers l'arrivée
      const drawing = inside <= DASH + 0.001;
      const step = Math.max(0.01, Math.min(left - end, drawing ? inside : inside - DASH));
      const at = (rest) => { const t = 1 - (rest - end) / size; return [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t]; };
      if (drawing) { current ??= { whole: inside > DASH - 0.01, line: [at(left)] }; current.line.push(at(Math.max(end, left - step))); }
      else if (current) { if (current.whole) out.push(current.line); current = null; }
      left -= step;
    }
    left = end;
  }
  if (current?.whole) out.push(current.line);
  return out;
}

function drawDashes(map, geometry) {
  const lines = ROAD_DASHES ? roadDashes(geometry) : [];
  const key = lines.length ? `${lines.length}|${lines[0][0].map((n) => n.toFixed(5))}` : '';
  const source = map.getSource('route-dashes');
  if (source && map.__sdDashes === key) return; // redessinés seulement quand la voiture en dépasse un
  const data = { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } };
  if (source) source.setData(data); else map.addSource('route-dashes', { type: 'geojson', data });
  map.__sdDashes = key;
}
const layers = [
  { id: 'route-line', paint: { 'line-color': '#ffffff', 'line-gradient': GRADIENT, 'line-width': WIDTH, 'line-opacity': 1, 'line-opacity-transition': { duration: 350, delay: 0 } } },
];

/** Arrondit les virages : la courbe quitte la route d’au plus quelques mètres. */
export function roundRoute(route, radius = 9) {
  if (!Array.isArray(route) || route.length < 3) return route;
  const k = Math.cos((route[0][1] * Math.PI) / 180);
  const meters = (a, b) => Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
  const toward = (a, b, d, length) => [a[0] + ((b[0] - a[0]) * d) / length, a[1] + ((b[1] - a[1]) * d) / length];
  const out = [route[0]];
  for (let i = 1; i < route.length - 1; i++) {
    const before = route[i - 1], corner = route[i], after = route[i + 1];
    const l1 = meters(corner, before), l2 = meters(corner, after);
    if (!l1 || !l2) continue;
    const cos = ((before[0] - corner[0]) * (after[0] - corner[0]) * (111320 * k) ** 2 + (before[1] - corner[1]) * (after[1] - corner[1]) * 110540 ** 2) / (l1 * l2);
    if (cos < -0.985) { out.push(corner); continue; }
    const from = toward(corner, before, Math.min(radius, l1 / 2), l1), to = toward(corner, after, Math.min(radius, l2 / 2), l2);
    for (let s = 0; s <= 6; s++) {
      const t = s / 6, u = 1 - t;
      out.push([u * u * from[0] + 2 * u * t * corner[0] + t * t * to[0], u * u * from[1] + 2 * u * t * corner[1] + t * t * to[1]]);
    }
  }
  out.push(route[route.length - 1]);
  return out;
}

/** Vrai quand le nouveau tracé prend un autre chemin (et pas seulement un tracé raccourci). */
export function routeChanged(previous, next) {
  if (!previous?.length || !next?.length) return Boolean(next?.length);
  const k = Math.cos((next[0][1] * Math.PI) / 180);
  for (let i = 1; i <= 5; i++) {
    const p = next[Math.floor(((next.length - 1) * i) / 5)];
    let near = Infinity;
    for (let j = 0; j < previous.length - 1; j++) {
      const ax = (previous[j][0] - p[0]) * 111320 * k, ay = (previous[j][1] - p[1]) * 110540;
      const dx = (previous[j + 1][0] - previous[j][0]) * 111320 * k, dy = (previous[j + 1][1] - previous[j][1]) * 110540;
      const len = dx * dx + dy * dy;
      const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
      near = Math.min(near, Math.hypot(ax + t * dx, ay + t * dy));
    }
    if (near > 40) return true;
  }
  return false;
}

/** Nouveau trajet : la ligne apparaît en douceur au lieu de sauter. */
export function fadeRoute(map) {
  if (!map.getLayer?.('route-line')) return;
  map.setPaintProperty('route-line', 'line-opacity-transition', { duration: 0, delay: 0 });
  map.setPaintProperty('route-line', 'line-opacity', 0);
  setTimeout(() => {
    try {
      if (!map.getLayer('route-line')) return;
      map.setPaintProperty('route-line', 'line-opacity-transition', { duration: 350, delay: 0 });
      map.setPaintProperty('route-line', 'line-opacity', 1);
    } catch { /* carte fermée entre-temps */ }
  }, 60);
}

/** Recover missing layers even when the GeoJSON source already exists. */
export function drawRoute(map, geometry) {
  if (drawing.has(map)) return false;
  drawing.add(map);
  try {
    if (!map.isStyleLoaded()) return false;
    let source = map.getSource('route');
    const previous = rendered.get(map);
    // idle also calls this helper: avoid setData -> render -> idle loops.
    if (!source || previous?.source !== source || previous.geometry !== geometry) {
      const data = {
        type: 'FeatureCollection',
        features: geometry?.length >= 2 ? [{
          type: 'Feature', properties: {},
          geometry: { type: 'LineString', coordinates: geometry },
        }] : [],
      };
      if (source) source.setData(data);
      else {
        map.addSource('route', { type: 'geojson', lineMetrics: true, data });
        source = map.getSource('route');
      }
      rendered.set(map, { source, geometry });
    }
    if (plain.has(map)) drawDashes(map, geometry);
    for (const { flat, ...layer } of plain.has(map) ? plainLayers : layers) {
      if (map.getLayer(layer.id)) continue;
      map.addLayer({ source: 'route', ...layer, type: 'line', layout: { 'line-join': 'round', 'line-cap': flat ? 'butt' : 'round' } });
    }
    return true;
  } catch (error) {
    console.warn('[MapView] Route rendering failed:', error?.message);
    return false;
  } finally {
    drawing.delete(map);
  }
}

const meters = (a, b) => Math.hypot((b[0] - a[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (b[1] - a[1]) * 110540);
const length = (path) => path.slice(1).reduce((sum, point, i) => sum + meters(path[i], point), 0);

/** Chemin de la voiture entre deux positions : le long du trajet, pour suivre les virages ; tout droit si elle roule ailleurs. */
export function glidePath(routes, from, to) {
  const start = [from.lng, from.lat], end = [to.lng, to.lat];
  for (const route of routes) {
    const a = projectRoute(route, from), b = projectRoute(route, to);
    if (!a || !b || a.distance >= 30 || b.distance >= 30 || b.index < a.index || (b.index === a.index && b.t < a.t)) continue;
    const path = [start, ...route.slice(a.index + 1, b.index + 1), end];
    if (length(path) <= meters(start, end) * 1.8 + 40) return path;
  }
  return [start, end];
}

/** Ce qui reste du chemin quand la voiture en a fait la part `t` : le premier point est la voiture. */
export function glideLeft(path, t) {
  if (path.length < 2 || t >= 1) return path.slice(-1);
  let left = length(path) * Math.max(0, t);
  for (let i = 1; i < path.length; i++) {
    const step = meters(path[i - 1], path[i]);
    if (left < step) {
      const [a, b] = [path[i - 1], path[i]], f = left / step;
      return [[a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], ...path.slice(i)];
    }
    left -= step;
  }
  return path.slice(-1);
}

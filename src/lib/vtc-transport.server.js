import { parisDay, validDay, shiftDay } from './vtc-dates';
import { parseAirportBoard, withFlightDuration, parseTrainSchedule, mergeTrainRealtime, withOtherPlatforms, AIRPORT, STATION } from './vtc-transport';
import { haversineDistance } from './utils/geo';
import { airportReturnHint, stationReturnHint } from './vtc-opportunities';
const cache = new Map();
async function cached(key, ttl, load) {
  const old = cache.get(key);
  if (old && old.until > Date.now()) return old.promise;
  if (cache.size > 80) cache.delete(cache.keys().next().value);
  const entry = { until: Date.now() + ttl, promise: null };
  entry.promise = load().catch((error) => { if (cache.get(key) === entry) cache.delete(key); throw error; });
  cache.set(key, entry); return entry.promise;
}
async function get(url, json = true, headers = {}) {
  const response = await fetch(url, { headers: { 'User-Agent': 'StrasDrive/1.0', ...headers }, signal: AbortSignal.timeout(7000) });
  if (!response.ok) throw new Error('Source momentanément indisponible');
  return json ? response.json() : response.text();
}
export async function flightsForDay(day) {
  return cached(`flights:${day}`, 60000, async () => {
    const fetchedAt = new Date().toISOString();
    // The airport splits already operated flights (histo=1) from upcoming flights.
    const source = await cached('airport-public-pages', 60000, async () => {
      const results = await Promise.allSettled([
        get('https://www.strasbourg.aeroport.fr/app/data.php?temps_reel=arrivee&histo=1', false),
        get('https://www.strasbourg.aeroport.fr/app/data.php?temps_reel=arrivee', false),
      ]);
      const pages = results.filter((result) => result.status === 'fulfilled').map((result) => result.value);
      if (!pages.length) throw new Error('Tableau aéroport indisponible');
      return { pages, partial: pages.length < 2 };
    });
    const items = [...new Map(source.pages.flatMap((html) => parseAirportBoard(html, day, fetchedAt)).map((item) => [item.id, withFlightDuration(item)])).values()];
    if (!items.length && source.pages.every((html) => !html.includes('all_vols'))) throw new Error('Format aéroport indisponible');
    return { items, source: 'Aéroport de Strasbourg', sourceUrl: 'https://www.strasbourg.aeroport.fr/passagers/voyager/vols-du-jour-en-temps-reel/', fetchedAt, warning: items.length ? source.partial ? 'Une partie du tableau aéroport est indisponible ; les vols accessibles restent affichés.' : 'Tableau public : certains détails ne sont pas publiés par l’aéroport.' : 'L’aéroport ne publie pas les horaires de cette date dans son tableau public actuel.' };
  });
}
/** Tableaux des autres gares : les 12 premières utiles seulement, sans jamais retarder la page de plus de 2 s. */
async function otherPlatforms(items, day) {
  const now = Date.now();
  const codes = [...new Set(items
    .filter((item) => item.otherStation && item.status !== 'cancelled' && Date.parse(item.estimated || item.scheduled) > now)
    .sort((a, b) => Date.parse(a.scheduled) - Date.parse(b.scheduled))
    .map((item) => item.otherStation))].slice(0, 12);
  if (!codes.length) return items;
  const boards = {};
  const loads = Promise.all(codes.map((code) => cached(`station:${code}`, 60000, () => get(`https://api.trainnomade.fr/gare/${code}.json`)).then((board) => { boards[code] = board; }).catch(() => {})));
  let timer;
  await Promise.race([loads, new Promise((resolve) => { timer = setTimeout(resolve, 2000); })]);
  clearTimeout(timer);
  return withOtherPlatforms(items, boards, day, now);
}
export async function trainsForDay(day) {
  const schedule = await cached('train-schedule', 3600000, () => get('https://api.trainnomade.fr/gares/horaires/gare-de-strasbourg.json'));
  let items = parseTrainSchedule(schedule, day), warning = '', liveAt = null;
  if (day === parisDay()) {
    try {
      const live = await cached('train-live', 60000, () => get('https://api.trainnomade.fr/gare/87212027.json'));
      items = await otherPlatforms(mergeTrainRealtime(items, live, day), day);
      if (Date.parse(live.perime_apres) <= Date.now()) warning = 'Temps réel ferroviaire indisponible : horaires prévus affichés.';
      liveAt = live.donnee_du || live.collecte_le;
    } catch { warning = 'Temps réel ferroviaire indisponible : horaires prévus affichés.'; }
  } else warning = 'Horaires prévus ; les retards et voies seront disponibles lorsqu’ils seront publiés.';
  if (day < schedule.du || day > schedule.au) warning = `Horaires SNCF publiés du ${schedule.du} au ${schedule.au} uniquement.`;
  return { items, source: 'SNCF · Train Nomade · ODbL', sourceUrl: 'https://trainnomade.fr/api/', fetchedAt: new Date().toISOString(), liveAt, warning };
}
export async function discoverBoard(day = parisDay()) {
  if (!validDay(day) || Math.abs(Date.parse(day) - Date.parse(parisDay())) > 366 * 86400000) throw new Error('Date invalide');
  const results = await Promise.allSettled([flightsForDay(day), trainsForDay(day)]);
  const feeds = results.map((result, i) => result.status === 'fulfilled' ? { kind: i ? 'train' : 'flight', available: true, ...result.value } : { kind: i ? 'train' : 'flight', items: [], available: false, warning: i ? 'Source ferroviaire indisponible. Réessayez dans un instant.' : 'Source aérienne indisponible. Réessayez dans un instant.' });
  return { day, fetchedAt: new Date().toISOString(), items: feeds.flatMap((feed) => feed.items).sort((a, b) => Date.parse(a.estimated || a.scheduled) - Date.parse(b.estimated || b.scheduled)), feeds: feeds.map(({ items, ...metadata }) => metadata) };
}
async function returnHintNear(ride, approachSeconds, routeBetween, hub, getArrivals, matchArrival, { timeout = 1200, estimateLocalTravel = false } = {}) {
  if (ride.is_test || !Number.isFinite(ride.dropoff?.lat) || !Number.isFinite(ride.dropoff?.lng)) return null;
  const distance = haversineDistance(ride.dropoff.lat, ride.dropoff.lng, hub.lat, hub.lng);
  if (distance > 20) return null;
  const request = (async () => {
    try {
      const road = distance > 5
        ? await cached(`transport-road:${hub.lat},${hub.lng}:${ride.dropoff.lat.toFixed(4)},${ride.dropoff.lng.toFixed(4)}`, 600000, () => routeBetween(ride.dropoff, hub))
        : null;
      const near = distance <= 5 || Boolean(road && !road.approximate && road.durationSeconds <= 300);
      if (!near) return null;
      const arrivals = await getArrivals(parisDay());
      return matchArrival(ride, arrivals.items, {
        approachSeconds,
        airportTravelSeconds: road?.durationSeconds || (estimateLocalTravel ? distance * 120 : 0),
        nearAirport: near,
      });
    } catch {
      return null;
    }
  })();
  let timer;
  try { return await Promise.race([request, new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeout); })]); } finally { clearTimeout(timer); }
}

export function returnHintForRide(ride, approachSeconds, routeBetween) {
  return returnHintNear(ride, approachSeconds, routeBetween, AIRPORT, flightsForDay, airportReturnHint);
}

export async function goldReturnHintForRide(ride, approachSeconds, routeBetween) {
  const options = { timeout: 2500, estimateLocalTravel: true };
  // Airport only: the return-potential hint no longer covers the train station (owner's choice, Dec 2026).
  return returnHintNear(ride, approachSeconds, routeBetween, AIRPORT, flightsForDay, airportReturnHint, options);
}

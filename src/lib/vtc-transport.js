import { parisDay, parisInstant, shiftDay } from './vtc-dates';
export const AIRPORT = { lat: 48.5385, lng: 7.6282, name: 'Aéroport de Strasbourg · SXB' };
export const STATION = { lat: 48.5851, lng: 7.7346, name: 'Gare de Strasbourg' };
const clean = (value = '') => String(value).replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0*39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
function clockNearScheduled(day, match, scheduled) {
  if (!match) return null;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60;
  let at = parisInstant(day, seconds);
  const delta = Date.parse(at) - Date.parse(scheduled);
  if (delta < -12 * 3600000) at = parisInstant(shiftDay(day, 1), seconds);
  else if (delta > 12 * 3600000) at = parisInstant(shiftDay(day, -1), seconds);
  return at;
}
export function parseAirportBoard(html, day, fetchedAt) {
  const items = [];
  const sections = [...html.matchAll(/<div class="(depart|arrivee) all_vols[^\"]*">([\s\S]*?)(?=<div class="(?:depart|arrivee) all_vols|<\/div>\s*<\/div>\s*<\/div>\s*$|$)/g)];
  for (const [, section, body] of sections) {
    const direction = section === 'arrivee' ? 'arrival' : 'departure';
    for (const [, localTime, block] of body.matchAll(/<div class="vol[^\"]*" data-date="([^\"]+)">([\s\S]*?)(?=<div class="vol|$)/g)) {
      if (localTime.slice(0, 10) !== day) continue;
      const time = localTime.slice(11, 16).split(':').map(Number);
      const scheduled = parisInstant(day, time[0] * 3600 + time[1] * 60);
      const number = clean(block.match(/id=['"]numvol['"]>([\s\S]*?)<\/p>/)?.[1]);
      if (!number || !scheduled) continue;
      const statusText = clean(block.match(/id=['"]status['"]>([\s\S]*?)<\/span>/)?.[1]);
      const city = clean(block.match(/class="destination"><p>([\s\S]*?)<\/p>/)?.[1]);
      const estimatedClock = statusText.match(/(?:PR[ÉE]VU|RETARD[ÉE]?|ESTIM[ÉE])[\s:]+(\d{1,2})[:h](\d{2})/i);
      const estimated = clockNearScheduled(day, estimatedClock, scheduled);
      const actualClock = statusText.match(/(?:ARRIV[ÉE]|D[ÉE]COLL[ÉE]|PARTI)\s*(?:[ÀA]\s*)?(\d{1,2})[:h](\d{2})/i);
      const actual = clockNearScheduled(day, actualClock, scheduled);
      items.push({ id: `flight:${direction}:${day}:${number}:${scheduled}`, kind: 'flight', direction, number, city, scheduled, estimated, actual, status: /ANNUL|CANCEL|D[ÉE]ROUT/i.test(statusText) ? 'cancelled' : actual ? 'completed' : /RETARD/i.test(statusText) || estimated && Date.parse(estimated) > Date.parse(scheduled) + 60000 ? 'delayed' : 'published', statusText: statusText || 'Prévu', carrier: clean(block.match(/images\/comp\/([^".]+)\./)?.[1]).replace(/_/g, ' '), gate: '', platform: '', terminal: '', live: day === parisDay(fetchedAt) && Boolean(statusText), updatedAt: fetchedAt, source: 'Aéroport de Strasbourg' });
    }
  }
  return items;
}
export function parseTrainSchedule(data, day) {
  const offset = Math.round((Date.parse(day) - Date.parse(data.du)) / 86400000);
  if (offset < 0 || offset > 30 || day > data.au) return [];
  return (data.trains || []).flatMap(([number, product, origin, destination, arrival, departure, mask]) => {
    if (!(mask & (1 << offset)) || data.familles?.[product] === 'CAR' || /^car\b|coach|bus/i.test(data.produits?.[product] || '')) return [];
    return [['arrival', arrival], ['departure', departure]].filter(([, value]) => value != null).map(([direction, minutes]) => ({ id: `train:${direction}:${day}:${number}:${minutes}`, kind: 'train', direction, number: String(number), city: direction === 'arrival' ? origin : destination, scheduled: parisInstant(day, minutes * 60), estimated: null, actual: null, status: 'scheduled', statusText: 'Prévu', carrier: data.produits?.[product] || '', platform: '', gate: '', terminal: '', live: false, updatedAt: null, source: 'SNCF · Train Nomade' }));
  });
}
export function mergeTrainRealtime(schedule, data, day, now = Date.now()) {
  const fresh = data?.jour === day && Date.parse(data.perime_apres) > now;
  if (!fresh) return schedule;
  const result = [...schedule];
  for (const passage of data.passages || []) {
    if (/bus|coach|road/i.test(passage.pr || '')) continue;
    for (const [direction, time, delay] of [['arrival', passage.a, passage.ra], ['departure', passage.d, passage.rd]]) {
      if (time == null) continue;
      const scheduled = parisInstant(day, time);
      if (!scheduled || parisDay(scheduled) !== day) continue;
      const existing = result.findIndex((item) => item.direction === direction && item.number === String(passage.n) && Math.abs(Date.parse(item.scheduled) - Date.parse(scheduled)) < 60000);
      const cancelled = Boolean(passage.an || passage.x);
      const live = !passage.nm;
      const item = { ...(result[existing] || {}), id: result[existing]?.id || `train:${direction}:${day}:${passage.n}:${time / 60}`, kind: 'train', direction, number: String(passage.n), scheduled, estimated: live && !cancelled ? parisInstant(day, time + (delay || 0)) : null, actual: null, city: data.noms?.[direction === 'arrival' ? passage.o : passage.de] || result[existing]?.city || '', carrier: result[existing]?.carrier || passage.pr || 'Train', platform: passage.v || '', otherStation: String(direction === 'arrival' ? passage.o ?? '' : passage.de ?? '').match(/87\d{6}/)?.[0] || '', otherPlatform: '', status: cancelled ? 'cancelled' : !live ? 'scheduled' : (delay || 0) >= 60 ? 'delayed' : 'published', statusText: cancelled ? 'Supprimé' : !live ? 'Prévu' : delay >= 60 ? `Retard +${Math.round(delay / 60)} min` : passage.p ? direction === 'arrival' ? 'Arrivée constatée' : 'Départ constaté' : 'À l’heure', live, updatedAt: data.donnee_du || data.collecte_le, source: 'SNCF · Train Nomade' };
      if (existing >= 0) result[existing] = item; else result.push(item);
    }
  }
  return result;
}
export function transportChanges(previous, current) {
  const old = new Map(previous.map((item) => [item.id, item]));
  return current.filter((item) => old.has(item.id) && ['status', 'estimated', 'platform', 'gate', 'terminal'].some((field) => (old.get(item.id)[field] || '') !== (item[field] || '')));
}
/** Voie, porte ou terminal modifiés depuis la lecture précédente : texte affiché sur la carte concernée. */
export function transportNotes(previous, current, notes = {}) {
  const old = new Map(previous.map((item) => [item.id, item]));
  const next = { ...notes };
  for (const item of current) {
    for (const [field, label] of [['platform', 'Voie'], ['gate', 'Porte'], ['terminal', 'Terminal']]) {
      const before = old.get(item.id)?.[field];
      if (before && item[field] && before !== item[field]) next[item.id] = { ...next[item.id], [field]: `${label} changée : ${before} → ${item[field]}`.replace('Terminal changée', 'Terminal changé') };
    }
  }
  return next;
}
/** Voie dans l'autre gare (Paris Est, Mulhouse…), lue sur le tableau de cette gare ; vide si elle n'est pas publiée. */
export function withOtherPlatforms(items, boards, day, now = Date.now()) {
  return items.map((item) => {
    const board = boards[item.otherStation];
    if (!board || board.jour !== day || !(Date.parse(board.perime_apres) > now)) return item;
    const passage = (board.passages || []).find((row) => String(row.n) === item.number && row.v && (item.direction === 'arrival' ? row.d : row.a) != null);
    return passage ? { ...item, otherPlatform: String(passage.v) } : item;
  });
}

/** Durée habituelle d'un vol avec Strasbourg : l'aéroport ne publie pas l'heure à l'autre bout. */
const FLIGHT_MINUTES = [
  [/ajaccio|bastia|calvi|figari/i, 90], [/lyon/i, 60], [/paris/i, 70], [/bordeaux|nantes|toulouse|nice|marseille|montpellier|biarritz|perpignan|toulon|brest|rennes/i, 85],
  [/londres|london|bruxelles|amsterdam/i, 80], [/barcelone|palma|rome|venise|naples|madrid|valence/i, 120], [/lisbonne|porto|faro|malaga|s[ée]ville|alicante/i, 155],
  [/alger|oran|constantine|b[ée]ja[iï]a|tunis|djerba|monastir/i, 135], [/marrakech|casablanca|agadir|f[èe]s|oujda|nador|tanger|rabat/i, 190], [/istanbul|izmir|ankara|antalya|kayseri/i, 185],
];
export function withFlightDuration(item) {
  if (item.kind !== 'flight') return item;
  return { ...item, durationMinutes: FLIGHT_MINUTES.find(([city]) => city.test(item.city || ''))?.[1] || 110 };
}

/** Place de l'avion sur la ligne (0 au départ, 1 à l'arrivée) et phrase à afficher dessous. */
export function flightProgress(item, now = Date.now()) {
  if (item.status === 'cancelled') return { at: null, text: 'Ce vol est annulé' };
  const here = Date.parse(item.actual || item.estimated || item.scheduled);
  const duration = (item.durationMinutes || 110) * 60000;
  const minutes = Math.max(1, Math.round((here - now) / 60000));
  const wait = minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
  if (item.direction === 'departure') {
    if (now < here) return { at: 0, text: `Décolle dans ${wait}` };
    return { at: Math.min(1, (now - here) / duration), text: 'En vol' };
  }
  if (now >= here || item.status === 'completed') return { at: 1, text: 'Atterri' };
  if (now < here - duration) return { at: 0, text: 'Pas encore parti' };
  return { at: 1 - (here - now) / duration, text: `Atterrit dans ${wait}` };
}

/** Trafic encore utile : à venir, et les vols jusqu'à 20 minutes après. */
export function stillShown(item, now = Date.now()) {
  const at = Date.parse(item.actual || item.estimated || item.scheduled);
  if (item.kind === 'flight') return at > now - 20 * 60000;
  return item.status !== 'completed' && at > now;
}

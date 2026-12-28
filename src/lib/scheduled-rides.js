// Règles pures des réservations et des trajets récurrents (heure de Paris).

export const DAY_NAMES = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
/** Transport number of a week's ride created from a recurring trip. */
export const RECURRING_NUMBER = "RECURRENT";
/** The search for a driver starts this long before the pickup time… */
export const LAUNCH_BEFORE_MS = 10 * 60 * 1000;
/** …and goes on until this long after it. */
export const SEARCH_AFTER_MS = 5 * 60 * 1000;
/** The confirmed driver is reminded this long before. */
export const REMIND_BEFORE_MS = 45 * 60 * 1000;
/** The confirmed driver may set off for the rider ("Démarrer") from this long before the booked time. */
export const START_BEFORE_MS = REMIND_BEFORE_MS;
/** Free time left to the rider after the booked time before "absent". */
export const NO_SHOW_AFTER_MS = 7 * 60 * 1000;
export const TRIP_LABELS = ["Travail", "École", "Loisirs", "Autre"];
export const validTime = (value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(value || ""));

const parisParts = (date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return { day: `${get("year")}-${get("month")}-${get("day")}`, time: `${get("hour")}:${get("minute")}` };
};

/** Instant of a Paris wall-clock date and time, summer and winter time included. */
export function parisInstant(day, time) {
  const wanted = Date.parse(`${day}T${time}:00Z`);
  let at = wanted;
  for (let i = 0; i < 2; i++) {
    const seen = parisParts(new Date(at));
    at += wanted - Date.parse(`${seen.day}T${seen.time}:00Z`);
  }
  return new Date(at);
}

/** Dates (Paris) of a weekly trip over the next seven days, only those still ahead. */
export function weekOccurrences(weekday, time, now = Date.now()) {
  const today = parisParts(new Date(now)).day;
  const out = [];
  for (let i = 0; i <= 7; i++) {
    const day = new Date(Date.parse(`${today}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    if (new Date(`${day}T12:00:00Z`).getUTCDay() !== Number(weekday)) continue;
    const at = parisInstant(day, String(time).slice(0, 5));
    if (at.getTime() > now + LAUNCH_BEFORE_MS && at.getTime() <= now + 7 * 86400000) out.push({ day, at });
  }
  return out;
}

/** Un trajet récurrent « avec mon chauffeur favori » lui est d'abord proposé à lui seul, 24 heures au plus (moins si la course est proche). */
export const favoriteUntil = (at, now = Date.now()) => new Date(now + Math.min(24 * 3600000, Math.max(0, (new Date(at).getTime() - now) / 2))).toISOString();
/** Vrai tant que la course reste réservée au favori du client : les autres chauffeurs ne la voient pas encore. */
export const heldForFavorite = (plan, uid, now = Date.now()) =>
  Boolean(plan?.favoriteDriverId) && plan.favoriteDriverId !== uid && !plan.favoriteOpen && now < Date.parse(plan.favoriteUntil || "");

/** What to do with a reservation right now. */
export function reservationStep(request, now = Date.now()) {
  if (!["pending", "confirmed", "modified_pending"].includes(request?.status)) return null;
  const at = Date.parse(request.scheduled_at || "");
  if (!Number.isFinite(at)) return null;
  if (now >= at - LAUNCH_BEFORE_MS && now < at + SEARCH_AFTER_MS) return "launch";
  if (request.status === "confirmed" && request.favorite_driver_id && now >= at - REMIND_BEFORE_MS && now < at - LAUNCH_BEFORE_MS) return "remind";
  return null;
}

/** Whether the driver who holds this reservation may set off now. */
export function canStart(request, now = Date.now()) {
  const at = Date.parse(request?.scheduled_at || "");
  return request?.status === "confirmed" && Number.isFinite(at) && now >= at - START_BEFORE_MS && now < at + SEARCH_AFTER_MS;
}

/** A booked ride keeps looking for a driver until a few minutes after its time. */
export function keepSearching(ride, now = Date.now()) {
  const at = Date.parse(ride?.route?.scheduledFor || "");
  return Number.isFinite(at) && now < at + SEARCH_AFTER_MS;
}

/** The rider is never "absent" before the booked time, whatever the driver's arrival. */
export function noShowTooEarly(ride, now = Date.now()) {
  const at = Date.parse(ride?.route?.scheduledFor || "");
  return Number.isFinite(at) && now < at + NO_SHOW_AFTER_MS;
}

/** Weekly rows of one trip (one per day, and per direction) gathered into the card shown to the rider. */
export function groupTrips(rows, plans, occurrences, now = Date.now()) {
  const groups = new Map();
  for (const row of rows) {
    const plan = plans.get(row.id) || {};
    const id = plan.groupId || row.id;
    const group = groups.get(id) || { id, ids: [], days: [], occurrences: [], label: plan.label || "Trajet", paused: plan.paused === true, vehicleType: plan.vehicleType || "economy", favorite: Boolean(plan.favoriteDriverId) };
    const back = plan.leg === "return";
    group.ids.push(row.id);
    if (!group.days.includes(row.weekday)) group.days.push(row.weekday);
    if (back) group.returnTime = String(row.local_time).slice(0, 5);
    if (!back || !group.pickup) {
      group.time = back ? group.time || null : String(row.local_time).slice(0, 5);
      group.pickup = back ? row.dropoff_address : row.pickup_address;
      group.dropoff = back ? row.pickup_address : row.dropoff_address;
      group.price = row.estimated_price == null ? null : Number(row.estimated_price);
      group.paymentMethod = row.payment_method || "cash";
    }
    for (const item of occurrences.get(row.id) || []) {
      if (Date.parse(item.at) > now) group.occurrences.push({ ...item, back });
    }
    groups.set(id, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    days: group.days.sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)),
    occurrences: group.occurrences.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
  }));
}

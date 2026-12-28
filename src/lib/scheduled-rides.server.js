import { createHash } from "node:crypto";
import { geoSearch } from "./vtc-geocoding.server";
import { pushUsers } from "./vtc-push.server";
import {
  DAY_NAMES, LAUNCH_BEFORE_MS, RECURRING_NUMBER, REMIND_BEFORE_MS, SEARCH_AFTER_MS, START_BEFORE_MS,
  canStart, favoriteUntil, groupTrips, reservationStep, validTime, weekOccurrences,
} from "./scheduled-rides";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const TABLE = "rider_scheduled_requests";
/** Extra details of a reservation (class, coordinates, name of the trip, pause), kept without a schema change. */
export const PLAN_TOPIC = "reservation_plan";
const PLAN_EMAIL = "internal-reservations@strasdrive.invalid";
const planName = (id) => `Reservation ${id}`;
const OPEN = ["pending", "confirmed", "modified_pending"];
const UUID = /^[0-9a-f-]{36}$/i;
const VEHICLES = ["economy", "comfort", "pet", "xl"];

/** Same reservation, same id: two servers can never create the ride twice. */
export function stableId(...parts) {
  const hex = createHash("sha256").update(["strasdrive", ...parts].join(":")).digest("hex").slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = "89ab"[parseInt(hex[16], 16) % 4];
  const text = hex.join("");
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}

export async function readPlans(admin, ids) {
  const plans = new Map();
  for (let i = 0; i < ids.length; i += 80) {
    const rows = required(await admin.from("contact_messages").select("name,message").eq("topic", PLAN_TOPIC).eq("email", PLAN_EMAIL)
      .in("id", ids.slice(i, i + 80).map((id) => stableId("plan", id))));
    for (const row of rows) {
      try { plans.set(row.name.replace("Reservation ", ""), JSON.parse(row.message)); } catch { /* Ligne illisible : ignorée. */ }
    }
  }
  return plans;
}

async function writePlans(admin, entries) {
  if (!entries.length) return;
  const at = new Date().toISOString();
  required(await admin.from("contact_messages").upsert(entries.map(([id, plan]) => ({
    id: stableId("plan", id), name: planName(id), email: PLAN_EMAIL, topic: PLAN_TOPIC,
    status: "resolved", resolved_at: at, created_at: at, message: JSON.stringify(plan),
  }))));
}

export async function clearPlans(admin, uid) {
  required(await admin.from("contact_messages").delete().eq("topic", PLAN_TOPIC).eq("email", PLAN_EMAIL).like("message", `%"userId":"${uid}"%`));
}

const point = (value) => {
  const lat = Number(value?.lat), lng = Number(value?.lng);
  return value?.lat != null && value?.lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
};

export function planFrom(body, uid) {
  return {
    userId: uid,
    vehicleType: VEHICLES.includes(body.vehicleType) ? body.vehicleType : "economy",
    pickup: point(body.pickup), dropoff: point(body.dropoff),
  };
}

export const savePlan = (admin, id, plan) => writePlans(admin, [[id, plan]]);

/** Favori actuel des clients dont le trajet récurrent est « avec mon chauffeur favori ». */
async function currentFavorites(admin, items) {
  const riders = [...new Set(items.filter(({ plan }) => plan.favoriteDriverId).map(({ row }) => row.rider_id))];
  const found = new Map();
  for (let i = 0; i < riders.length; i += 80)
    for (const link of required(await admin.from("rider_favorite_drivers").select("rider_id,driver_id").in("rider_id", riders.slice(i, i + 80)))) found.set(link.rider_id, link.driver_id);
  return found;
}

/** Le favori a refusé ou s'est retiré : la course s'ouvre tout de suite aux autres chauffeurs. */
export async function openToOthers(admin, uid, id) {
  if (!UUID.test(String(id || ""))) throw new Error("Réservation invalide");
  const plan = (await readPlans(admin, [id])).get(id);
  if (plan?.favoriteDriverId === uid && !plan.favoriteOpen) await writePlans(admin, [[id, { ...plan, favoriteOpen: true }]]);
  return { ok: true };
}

/** The week's rides of a recurring trip, offered in advance to drivers like any reservation. Never recreated once skipped. */
async function fillWeek(admin, rows, plans, now = Date.now()) {
  const wanted = [];
  for (const row of rows) {
    const plan = plans.get(row.id) || {};
    if (row.status === "canceled" || plan.paused) continue;
    for (const { day, at } of weekOccurrences(row.weekday, row.local_time, now)) wanted.push({ id: stableId("week", row.id, day), row, plan, at });
  }
  if (!wanted.length) return 0;
  const known = new Set();
  for (let i = 0; i < wanted.length; i += 80)
    for (const found of required(await admin.from(TABLE).select("id").in("id", wanted.slice(i, i + 80).map((w) => w.id)))) known.add(found.id);
  const missing = wanted.filter((w) => !known.has(w.id));
  if (!missing.length) return 0;
  const favorites = await currentFavorites(admin, missing);
  await writePlans(admin, missing.map(({ id, row, plan, at }) => [id, {
    userId: row.rider_id, vehicleType: plan.vehicleType, pickup: plan.pickup, dropoff: plan.dropoff, recurringId: row.id, label: plan.label,
    ...(plan.favoriteDriverId && favorites.get(row.rider_id) === plan.favoriteDriverId ? { favoriteDriverId: plan.favoriteDriverId, favoriteUntil: favoriteUntil(at, now) } : {}),
  }]));
  required(await admin.from(TABLE).upsert(missing.map(({ id, row, at }) => ({
    id, rider_id: row.rider_id, kind: "transport", transport_type: "flight", transport_number: RECURRING_NUMBER,
    pickup_address: row.pickup_address, dropoff_address: row.dropoff_address, scheduled_at: at.toISOString(),
    payment_method: row.payment_method, estimated_price: row.estimated_price, adjustment_consent: true,
  })), { onConflict: "id", ignoreDuplicates: true }));
  return missing.length;
}

export async function listReservations(admin, uid, now = Date.now()) {
  const recurring = required(await admin.from(TABLE).select("*").eq("rider_id", uid).eq("kind", "recurring").neq("status", "canceled").order("created_at", { ascending: false }).limit(100));
  const recurringPlans = await readPlans(admin, recurring.map((row) => row.id));
  if (recurring.length) await fillWeek(admin, recurring, recurringPlans, now);
  const rows = required(await admin.from(TABLE).select("*").eq("rider_id", uid).eq("kind", "transport")
    .gte("scheduled_at", new Date(now - SEARCH_AFTER_MS).toISOString()).order("scheduled_at", { ascending: true }).limit(200));
  const [plans, started] = await Promise.all([readPlans(admin, rows.map((row) => row.id)), startedRides(admin, rows, now)]);
  // Réservation déjà partie : elle se suit comme une course, plus dans les réservations.
  const gone = (row) => started.has(row.id) && started.get(row.id).status !== "searching";
  const occurrences = new Map();
  for (const row of rows) {
    if (gone(row)) continue;
    const parent = plans.get(row.id)?.recurringId;
    if (!parent) continue;
    const list = occurrences.get(parent) || [];
    list.push({ id: row.id, at: row.scheduled_at, status: row.status === "canceled" ? "skipped" : row.status === "confirmed" ? "confirmed" : "planned" });
    occurrences.set(parent, list);
  }
  return {
    requests: [
      ...rows.filter((row) => row.status !== "canceled" && !gone(row)).map((row) => ({ ...row, vehicle_type: plans.get(row.id)?.vehicleType || null, recurring: row.transport_number === RECURRING_NUMBER, label: plans.get(row.id)?.label || null })),
      ...recurring.map((row) => ({ ...row, vehicle_type: recurringPlans.get(row.id)?.vehicleType || null })),
    ],
    trips: groupTrips(recurring, recurringPlans, occurrences, now),
  };
}

export async function createRecurring(admin, uid, body, { pickup, dropoff }) {
  const days = [...new Set((Array.isArray(body.weekdays) ? body.weekdays : [body.weekday]).map(Number))];
  const time = String(body.localTime || "").slice(0, 5);
  const back = body.returnTime ? String(body.returnTime).slice(0, 5) : null;
  if (!days.length || days.length > 7 || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) throw new Error("Choisissez au moins un jour");
  if (!validTime(time) || (back && !validTime(back))) throw new Error("Heure invalide");
  if (back && back <= time) throw new Error("L’heure du retour doit être après celle de l’aller");
  const count = required(await admin.from(TABLE).select("id").eq("rider_id", uid).eq("kind", "recurring").neq("status", "canceled").limit(60)).length;
  if (count >= 42) throw new Error("Vous avez déjà beaucoup de trajets récurrents. Supprimez-en un d’abord.");
  const groupId = crypto.randomUUID();
  const favorite = body.favorite === true ? await (await import("./private-clients.server")).recurringFavorite(admin, uid) : null;
  const base = { ...planFrom(body, uid), ...(favorite ? { vehicleType: favorite.vehicleType, favoriteDriverId: favorite.driverId } : {}), groupId, label: String(body.label || "Trajet").trim().slice(0, 30) || "Trajet", paused: false };
  const price = body.estimatedPrice == null || body.estimatedPrice === "" ? NaN : Number(body.estimatedPrice);
  const entries = [];
  for (const day of days) for (const leg of back ? ["out", "return"] : ["out"]) {
    const swap = leg === "return";
    entries.push({
      row: { id: crypto.randomUUID(), rider_id: uid, kind: "recurring", weekday: day, local_time: swap ? back : time,
        pickup_address: swap ? dropoff : pickup, dropoff_address: swap ? pickup : dropoff, favorite_driver_id: null,
        payment_method: body.paymentMethod === "card" ? "card" : "cash", estimated_price: Number.isFinite(price) && price >= 0 ? price : null },
      plan: { ...base, leg, pickup: swap ? base.dropoff : base.pickup, dropoff: swap ? base.pickup : base.dropoff },
    });
  }
  await writePlans(admin, entries.map(({ row, plan }) => [row.id, plan]));
  const rows = required(await admin.from(TABLE).insert(entries.map((entry) => entry.row)).select("*"));
  await fillWeek(admin, rows, new Map(entries.map(({ row, plan }) => [row.id, plan])));
  return { request: rows[0], groupId };
}

/** Courses déjà créées pour ces réservations : id de la réservation → course. */
export async function startedRides(admin, rows, now = Date.now()) {
  const near = rows.filter((row) => Date.parse(row.scheduled_at || "") <= now + START_BEFORE_MS + 120_000);
  if (!near.length) return new Map();
  const byRide = new Map(near.map((row) => [stableId("ride", row.id), row.id]));
  const rides = required(await admin.from("rides").select("id,status,driver_id,declined").in("id", [...byRide.keys()]));
  return new Map(rides.map((ride) => [byRide.get(ride.id), ride]));
}

/**
 * « Démarrer » : le chauffeur part chercher le client d’une réservation qu’il a acceptée. La vraie course est créée
 * et lui est attribuée aussitôt ; le client est prévenu, même app fermée.
 * `launch` crée la course, `accept` la lui attribue (mêmes contrôles qu’une offre acceptée).
 */
export async function startReservation(admin, uid, id, { launch, accept, routeBetween }, now = Date.now()) {
  if (!UUID.test(String(id || ""))) throw new Error("Réservation invalide");
  const row = required(await admin.from(TABLE).select("*").eq("id", id).eq("favorite_driver_id", uid).eq("kind", "transport").in("status", ["confirmed", "modified_pending"]).maybeSingle());
  if (!row) throw new Error("Cette réservation n’est plus disponible");
  if (row.status !== "confirmed") throw new Error("Confirmez d’abord le changement du client");
  const rideId = stableId("ride", row.id);
  const read = async () => required(await admin.from("rides").select("id,status,driver_id,declined").eq("id", rideId).maybeSingle());
  const mine = (ride) => ride?.driver_id === uid && ["accepted", "arrived", "in_progress"].includes(ride.status);
  const before = await read();
  // Deux appuis, ou un second téléphone : la course est déjà partie.
  if (mine(before)) return { rideId };
  if (before && (before.status !== "searching" || (before.declined || []).includes(uid))) throw new Error("Cette réservation n’est plus disponible");
  if (!canStart(row, now)) {
    if (Date.parse(row.scheduled_at) > now) throw new Error(`Vous pourrez démarrer à partir de ${hour(Date.parse(row.scheduled_at) - START_BEFORE_MS)}.`);
    throw new Error("L’heure de cette réservation est passée");
  }
  const driver = required(await admin.from("drivers").select("is_online,location").eq("user_id", uid).single());
  if (!driver.is_online) throw new Error("Passez en ligne pour démarrer cette réservation");
  if (required(await admin.from("rides").select("id").eq("driver_id", uid).in("status", ["accepted", "arrived", "in_progress", "queued"]).limit(1)).length)
    throw new Error("Terminez d’abord votre course en cours");
  if (required(await admin.from("rides").select("id").eq("rider_id", row.rider_id).in("status", ["searching", "accepted", "arrived", "in_progress"]).neq("id", rideId).limit(1)).length)
    throw new Error("Votre client est encore dans une autre course. Réessayez dans quelques minutes.");
  let created = false, pickup = null;
  if (!before) {
    try {
      const plan = (await readPlans(admin, [row.id])).get(row.id) || {};
      const [from, dropoff] = await Promise.all([located(row.pickup_address, plan.pickup), located(row.dropoff_address, plan.dropoff)]);
      pickup = from;
      created = Boolean(await launch(admin, { rideId, request: row, pickup, dropoff, vehicleType: plan.vehicleType || "economy", startedBy: uid }));
    } catch (error) {
      // Carte refusée, solde impayé… : cela ne regarde que le client. La réservation suit son cours normal.
      console.error("Réservation non démarrée", row.id, error?.message || error);
      throw new Error("Cette course ne peut pas démarrer maintenant. Elle sera relancée 10 minutes avant l’heure.");
    }
  }
  try {
    await accept(rideId);
  } catch (error) {
    if (mine(await read())) return { rideId };
    if (created) await dropStarted(admin, rideId);
    throw error;
  }
  const place = pickup || required(await admin.from("rides").select("pickup").eq("id", rideId).single()).pickup;
  const [profile, route] = await Promise.all([
    admin.from("profiles").select("name").eq("id", uid).maybeSingle().then((found) => found.data).catch(() => null),
    Promise.resolve().then(() => routeBetween(driver.location, place)).catch(() => null),
  ]);
  const name = String(profile?.name || "").trim().split(/\s+/)[0] || "Votre chauffeur";
  const minutes = Math.round(Number(route?.durationSeconds) / 60);
  await notify(admin, row.rider_id, "Votre chauffeur est en route",
    `${name} vient vous chercher pour votre réservation de ${hour(row.scheduled_at)}.${minutes > 0 ? ` Arrivée dans ${minutes} min.` : ""}`, "ride_accepted", "/dashboard");
  return { rideId };
}

/** Départ manqué : la course créée à l’instant est retirée, et la réservation reste à sa place. */
async function dropStarted(admin, rideId) {
  const [gone] = required(await admin.from("rides").delete().eq("id", rideId).eq("status", "searching").is("driver_id", null).select("payment"));
  if (gone?.payment?.method !== "card" || !gone.payment.intent_id) return;
  const { cancelRideHold } = await import("./vtc-card-hold.server.js");
  await cancelRideHold(admin, { paymentIntentId: gone.payment.intent_id }).catch((error) => console.error("Libération de l'empreinte (départ manqué)", error?.message || error));
}

/** Annule une réservation et prévient le chauffeur qui l'avait acceptée. */
export async function cancelReservations(admin, uid, ids) {
  if (!ids.length) return [];
  let before = required(await admin.from(TABLE).select("id,status,favorite_driver_id,scheduled_at").eq("rider_id", uid).in("id", ids).in("status", OPEN));
  // Le chauffeur est déjà parti : l’annulation se fait depuis la course.
  const started = await startedRides(admin, before);
  before = before.filter((row) => !started.has(row.id) || started.get(row.id).status === "searching");
  if (!before.length) return [];
  const done = required(await admin.from(TABLE).update({ status: "canceled" }).eq("rider_id", uid).in("id", before.map((row) => row.id)).in("status", OPEN).select("id"));
  const closed = new Set(done.map((row) => row.id));
  // Une seule notification par chauffeur, même quand un trajet récurrent entier est supprimé.
  const told = new Map();
  for (const row of before) if (closed.has(row.id) && row.favorite_driver_id && Date.parse(row.scheduled_at) > Date.now())
    told.set(row.favorite_driver_id, [...(told.get(row.favorite_driver_id) || []), row.scheduled_at]);
  await Promise.all([...told].map(([driver, dates]) => {
    const first = when(dates.sort((a, b) => Date.parse(a) - Date.parse(b))[0]);
    return notify(admin, driver, dates.length > 1 ? "Réservations annulées" : "Réservation annulée",
      dates.length > 1 ? `Le client a annulé ${dates.length} courses, dont celle du ${first}.` : `Le client a annulé la course du ${first}.`, "reservation_canceled", "/driver/reservations");
  }));
  return done;
}

/** Courses acceptées puis annulées par le client : montrées au chauffeur jusqu’à « Compris » ou jusqu’à l’heure prévue. */
export async function canceledForDriver(admin, uid) {
  return required(await admin.from(TABLE).select("id,scheduled_at,pickup_address,dropoff_address,estimated_price").eq("favorite_driver_id", uid).eq("status", "canceled")
    .gte("scheduled_at", new Date().toISOString()).order("scheduled_at", { ascending: true }).limit(50));
}

/** « Compris » : la course annulée n’est plus rattachée au chauffeur. */
export async function dismissCanceled(admin, uid, ids) {
  const list = (Array.isArray(ids) ? ids : []).filter((id) => UUID.test(String(id))).slice(0, 50);
  if (list.length) required(await admin.from(TABLE).update({ favorite_driver_id: null }).eq("favorite_driver_id", uid).eq("status", "canceled").in("id", list));
  return { ok: true };
}

export async function updateRecurring(admin, uid, body) {
  const rows = required(await admin.from(TABLE).select("*").eq("rider_id", uid).eq("kind", "recurring").neq("status", "canceled").limit(100));
  const plans = await readPlans(admin, rows.map((row) => row.id));
  const group = rows.filter((row) => (plans.get(row.id)?.groupId || row.id) === body.groupId);
  if (!group.length) throw new Error("Trajet introuvable");
  const ids = new Set(group.map((row) => row.id));
  const upcoming = async () => {
    const list = required(await admin.from(TABLE).select("*").eq("rider_id", uid).eq("kind", "transport").eq("transport_number", RECURRING_NUMBER)
      .gt("scheduled_at", new Date().toISOString()).limit(200));
    const linked = await readPlans(admin, list.map((row) => row.id));
    return list.filter((row) => ids.has(linked.get(row.id)?.recurringId));
  };
  const setPaused = (paused) => writePlans(admin, group.map((row) => [row.id, { userId: uid, vehicleType: "economy", ...plans.get(row.id), paused }]));
  if (body.action === "pause") {
    await setPaused(true);
    await cancelReservations(admin, uid, (await upcoming()).map((row) => row.id));
  } else if (body.action === "resume") {
    await setPaused(false);
    const again = (await upcoming()).filter((row) => row.status === "canceled" && Date.parse(row.scheduled_at) > Date.now() + LAUNCH_BEFORE_MS);
    if (again.length) required(await admin.from(TABLE).update({ status: "pending", favorite_driver_id: null }).eq("rider_id", uid).eq("status", "canceled").in("id", again.map((row) => row.id)));
  } else if (body.action === "delete") {
    required(await admin.from(TABLE).update({ status: "canceled" }).eq("rider_id", uid).in("id", [...ids]));
    await cancelReservations(admin, uid, (await upcoming()).map((row) => row.id));
  } else if (body.action === "skip" || body.action === "unskip") {
    const target = UUID.test(String(body.occurrenceId || "")) && (await upcoming()).find((row) => row.id === body.occurrenceId);
    if (!target) throw new Error("Cette course n’est plus modifiable");
    if (body.action === "skip") await cancelReservations(admin, uid, [target.id]);
    else {
      if (Date.parse(target.scheduled_at) <= Date.now() + LAUNCH_BEFORE_MS) throw new Error("Il est trop tard pour remettre cette course");
      required(await admin.from(TABLE).update({ status: "pending", favorite_driver_id: null }).eq("rider_id", uid).eq("id", target.id).eq("status", "canceled"));
    }
  } else throw new Error("Action invalide");
  return listReservations(admin, uid);
}

const when = (at) => new Date(at).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const hour = (at) => new Date(at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const notify = (admin, userId, title, body, type, path) => pushUsers(admin, [userId], {
  notification: { title, body }, data: { type, path },
  android: { priority: "high", notification: { channel_id: "ride_offers" } },
}).catch((error) => console.error("Réservation, notification", error?.message || error));

/** Once per reservation and per kind of notice, across all servers. */
async function once(admin, kind, id) {
  const key = stableId("notice", kind, id);
  const { error } = await admin.from("contact_messages").insert({ id: key, name: `Notice ${id}`, email: PLAN_EMAIL, topic: PLAN_TOPIC, status: "resolved", resolved_at: new Date().toISOString(), message: JSON.stringify({ notice: kind }) });
  if (!error) return true;
  if (error.code === "23505") return false;
  throw new Error(error.message);
}

async function located(address, coordinates) {
  if (coordinates) return { ...coordinates, address };
  const found = (await geoSearch(new URLSearchParams({ q: address }))).results?.[0];
  if (!found || !Number.isFinite(Number(found.lat)) || !Number.isFinite(Number(found.lng))) throw new Error("Adresse introuvable");
  return { lat: Number(found.lat), lng: Number(found.lng), address };
}

/** Réservation à l’origine d’une course lancée par runScheduledRides ; null pour un départ immédiat. */
export async function rideBooking(admin, ride) {
  const at = Date.parse(ride.created_at);
  if (!ride.rider_id || !Number.isFinite(at)) return null;
  const rows = required(await admin.from(TABLE).select("id,created_at,scheduled_at,transport_number").eq("rider_id", ride.rider_id)
    .gte("scheduled_at", new Date(at - SEARCH_AFTER_MS - 60_000).toISOString()).lte("scheduled_at", new Date(at + START_BEFORE_MS + 120_000).toISOString()).limit(20));
  const row = rows.find((r) => stableId("ride", r.id) === ride.id);
  if (!row) return null;
  let bookedAt = row.created_at;
  if (row.transport_number === RECURRING_NUMBER) {
    // Trajet récurrent : la commande date du jour où le client l’a programmé.
    const parent = (await readPlans(admin, [row.id])).get(row.id)?.recurringId;
    if (parent) bookedAt = required(await admin.from(TABLE).select("created_at").eq("id", parent).maybeSingle())?.created_at || bookedAt;
  }
  return { bookedAt, pickupAt: row.scheduled_at };
}

let lastRun = 0;
/**
 * Chaque minute : prépare la semaine des trajets récurrents, rappelle le chauffeur confirmé,
 * puis lance la recherche 10 minutes avant l'heure réservée.
 * `launch` crée la vraie course (voir launchScheduledRide dans vtc.server.js).
 */
export async function runScheduledRides(admin, launch, now = Date.now()) {
  if (now - lastRun < 40000) return { skipped: true };
  lastRun = now;
  const recurring = [];
  for (let page = 0; page < 20; page++) {
    const rows = required(await admin.from(TABLE).select("*").eq("kind", "recurring").neq("status", "canceled").order("id").range(page * 500, page * 500 + 499));
    recurring.push(...rows);
    if (rows.length < 500) break;
  }
  const created = recurring.length ? await fillWeek(admin, recurring, await readPlans(admin, recurring.map((row) => row.id)), now) : 0;
  const due = required(await admin.from(TABLE).select("*").eq("kind", "transport").in("status", OPEN)
    .gt("scheduled_at", new Date(now - SEARCH_AFTER_MS).toISOString()).lte("scheduled_at", new Date(now + REMIND_BEFORE_MS).toISOString())
    .order("scheduled_at", { ascending: true }).limit(200));
  const [plans, started] = await Promise.all([readPlans(admin, due.map((row) => row.id)), startedRides(admin, due, now)]);
  let launched = 0;
  for (const row of due) {
    const step = reservationStep(row, now);
    try {
      if (step === "remind" && !started.has(row.id) && (await once(admin, "remind", row.id)))
        await notify(admin, row.favorite_driver_id, `Réservation à ${hour(row.scheduled_at)}`, "Touchez « Démarrer » dans Réservations quand vous partez. Sinon, elle vous sera proposée 10 minutes avant.", "reservation_reminder", "/driver/reservations");
      if (step !== "launch") continue;
      const rideId = stableId("ride", row.id);
      if (required(await admin.from("rides").select("id").eq("id", rideId).limit(1)).length) continue;
      const plan = plans.get(row.id) || {};
      const [pickup, dropoff] = await Promise.all([located(row.pickup_address, plan.pickup), located(row.dropoff_address, plan.dropoff)]);
      const ride = await launch(admin, { rideId, request: row, pickup, dropoff, vehicleType: plan.vehicleType || "economy",
        favoriteDriverId: plan.favoriteOpen ? null : (await currentFavorites(admin, [{ row, plan }])).get(row.rider_id) === plan.favoriteDriverId ? plan.favoriteDriverId || null : null });
      if (!ride) continue;
      launched++;
      await notify(admin, row.rider_id, `Votre course de ${hour(row.scheduled_at)}`, "Nous cherchons votre chauffeur. Vous serez prévenu dès qu’il accepte.", "reservation_started", "/dashboard");
    } catch (error) {
      console.error("Réservation non lancée", row.id, error?.message || error);
      if (await once(admin, "failed", row.id).catch(() => false))
        await notify(admin, row.rider_id, `Votre course de ${hour(row.scheduled_at)} n’est pas lancée`, `${String(error?.message || "Un problème est survenu").slice(0, 120)}. Ouvrez l’application pour commander.`, "reservation_failed", "/dashboard");
    }
  }
  return { created, due: due.length, launched };
}

export const recurringText = (day, time) => `Tous les ${DAY_NAMES[day]}s à ${String(time).slice(0, 5)}`;

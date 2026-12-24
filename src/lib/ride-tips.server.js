import { chargeCompletedRide } from "./cancellation.server";
import { publishLive } from "./live-push.server";
import { pushTip, pushUsers } from "./vtc-push.server";
import { buildTipMessage } from "./vtc-push";
import { RATE_GRACE_MS, RATE_LIMIT_MS, cleanTip, shouldRemindRating, tipOf, tipOpen } from "./ride-tips";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const read = async (admin, id) => required(await admin.from("rides").select("*").eq("id", id).single());
const firstName = (name) => String(name || "").trim().split(/\s+/)[0];
const nameOf = async (admin, id) => firstName((await admin.from("profiles").select("name").eq("id", id).maybeSingle()).data?.name);
/** Un débit resté sans réponse est repris au bout de ce délai, avec les mêmes clés : jamais deux débits. */
const RETRY_MS = 3 * 60 * 1000;
/** L'empreinte bancaire vit 7 jours : au-delà, il n'y a plus rien à reprendre. */
const GIVE_UP_MS = 6.5 * 86400000;

/**
 * Débite la course et son pourboire en un seul paiement. Une course n'est prise en charge que par un seul appel à la fois ;
 * le montant choisi est inscrit avant de parler à la banque, pour qu'une reprise demande exactement la même chose.
 */
export async function chargeRide(admin, id, tip = 0, now = Date.now()) {
  let ride = await read(admin, id);
  const state = ride.payment?.charge;
  if (!["pending", "charging"].includes(state)) return { ride, refused: false };
  if (state === "pending") {
    const payment = { ...ride.payment, charge: "charging", charge_tip: tip, charge_at: new Date(now).toISOString() };
    const [claimed] = required(await admin.from("rides").update({ payment }).eq("id", id).eq("status", "completed").eq("payment->>charge", "pending").select("*"));
    if (!claimed) return { ride: await read(admin, id), refused: false };
    ride = claimed;
  } else {
    const since = Date.parse(ride.payment.charge_at || "") || 0;
    if (now - since < RETRY_MS) return { ride, refused: false };
    const payment = { ...ride.payment, charge_at: new Date(now).toISOString() };
    const [claimed] = required(await admin.from("rides").update({ payment }).eq("id", id).eq("payment->>charge", "charging").eq("payment->>charge_at", ride.payment.charge_at).select("*"));
    if (!claimed) return { ride: await read(admin, id), refused: false };
    ride = claimed;
  }
  const wanted = cleanTip(ride.payment.charge_tip);
  // Les clés de Stripe ne protègent d'un double débit que 24 h : au-delà, un pourboire resté en suspens se vérifie à la main.
  if (wanted > 0 && now - (Date.parse(ride.completed_at) || now) > 23 * 3600000) throw new Error("Débit avec pourboire à vérifier dans Stripe");
  const bank = await chargeCompletedRide(ride, wanted);
  // Le pourboire est inscrit au solde du chauffeur une seule fois, même si la suite est reprise.
  if (bank.tip > 0) required(await admin.rpc("wallet_entry", { _user: ride.driver_id, _amount: bank.tip, _type: "tip", _ride: id, _provider: `tip:${id}` }));
  const payment = { ...ride.payment, charge: "done", charged_at: new Date().toISOString(), tip: bank.tip, intent_id: bank.intentId, ...(bank.holdId ? { hold_intent_id: bank.holdId } : {}) };
  const [done] = required(await admin.from("rides").update({ payment }).eq("id", id).eq("payment->>charge", "charging").select("*"));
  if (!done) return { ride: await read(admin, id), refused: false };
  if (bank.tip > 0) await announceTip(admin, done, bank.tip).catch((error) => console.error("Pourboire, notification", error?.message || error));
  return { ride: done, refused: bank.refused === true };
}

async function announceTip(admin, ride, tip) {
  const rider = await nameOf(admin, ride.rider_id);
  await Promise.all([
    publishLive([ride.driver_id], "tip", { rideId: ride.id, tip }),
    pushTip(admin, ride.driver_id, buildTipMessage({ rideId: ride.id, tip, rider })),
  ]);
}

/** Le client quitte la page de note : note, puis débit. `closed` : il l'a refermée lui-même, on ne le relancera pas. */
export async function finishRide(admin, ride, body, now = Date.now()) {
  if (ride.status !== "completed") throw new Error("Cette course n’est pas terminée");
  if (body.touch === true) {
    // Il est en train de choisir : la page reste ouverte, dans la limite de 10 minutes.
    if (tipOpen(ride, now)) {
      const until = new Date((Date.parse(ride.completed_at) || now) + RATE_LIMIT_MS + RATE_GRACE_MS).toISOString();
      required(await admin.from("rides").update({ payment: { ...ride.payment, tip_until: until } }).eq("id", ride.id).eq("payment->>charge", "pending"));
    }
    return { ok: true };
  }
  const tip = cleanTip(body.tip);
  const rated = Number.isInteger(body.rating) && body.rating >= 1 && body.rating <= 5 && !ride.rating?.byRider;
  if (rated || body.closed === true) {
    const rating = { ...ride.rating, riderClosed: true };
    if (rated) Object.assign(rating, { byRider: body.rating, riderComment: String(body.comment || "").slice(0, 500), ...(body.outside === true && body.rating < 5 ? { riderOutside: true } : {}) });
    required(await admin.from("rides").update({ rating }).eq("id", ride.id));
  }
  if (!["pending", "charging"].includes(ride.payment?.charge)) return { tip: tipOf(ride), refused: false, late: tip > 0 && tipOf(ride) !== tip };
  const open = tipOpen(ride, now);
  const result = await chargeRide(admin, ride.id, open ? tip : 0, now);
  return { tip: tipOf(result.ride), refused: result.refused, late: tip > 0 && !open };
}

/** Pages oubliées, app fermée, débit interrompu : la course seule est débitée, sans attendre le client. */
let lastRun = 0;
export async function runPendingCharges(admin, now = Date.now()) {
  if (now - lastRun < 20000) return { skipped: true };
  lastRun = now;
  const since = new Date(now - GIVE_UP_MS).toISOString();
  const rows = required(await admin.from("rides").select("id,status,payment").eq("status", "completed").gte("completed_at", since)
    .in("payment->>charge", ["pending", "charging"]).order("completed_at", { ascending: true }).limit(20));
  let charged = 0;
  for (const row of rows) {
    if (row.payment.charge === "pending" && tipOpen(row, now)) continue;
    try { if ((await chargeRide(admin, row.id, 0, now)).ride.payment?.charge === "done") charged++; }
    catch (error) { console.error("Débit de fin de course à reprendre", row.id, error?.message || error); }
  }
  return { waiting: rows.length, charged };
}

/** « Remercier » : une seule fois par course ; le client est prévenu. */
export async function thankRider(admin, ride, uid) {
  if (ride.driver_id !== uid) throw new Error("Accès refusé");
  if (!tipOf(ride)) throw new Error("Pas de pourboire pour cette course");
  if (ride.payment.tip_thanked_at) return { ok: true };
  const payment = { ...ride.payment, tip_thanked_at: new Date().toISOString() };
  const done = required(await admin.from("rides").update({ payment }).eq("id", ride.id).is("payment->>tip_thanked_at", null).select("id"));
  if (!done.length) return { ok: true };
  await pushUsers(admin, [ride.rider_id], {
    notification: { title: `${(await nameOf(admin, uid)) || "Votre chauffeur"} vous remercie`, body: "Merci pour votre pourboire, à bientôt !" },
    data: { type: "tip_thanks", rideId: String(ride.id), path: "/rides" },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: `thanks_${ride.id}` } },
  }).catch((error) => console.error("Merci, notification", error?.message || error));
  return { ok: true };
}

/**
 * À l'ouverture de l'app : la page de fin encore ouverte (`page`), ou la course à noter (`remind`).
 * Le rappel est inscrit avant d'être montré : il ne revient jamais une deuxième fois.
 */
export async function rateReminder(admin, uid, now = Date.now()) {
  const [ride] = required(await admin.from("rides").select("*").eq("rider_id", uid).eq("is_test", false).eq("status", "completed").order("completed_at", { ascending: false }).limit(1));
  if (!ride || !shouldRemindRating(ride, now)) return {};
  if (tipOpen(ride, now)) return { page: ride };
  const claimed = required(await admin.from("rides").update({ rating: { ...ride.rating, riderReminded: new Date(now).toISOString() } })
    .eq("id", ride.id).is("rating->>riderReminded", null).is("rating->>byRider", null).select("id"));
  return claimed.length ? { remind: ride } : {};
}

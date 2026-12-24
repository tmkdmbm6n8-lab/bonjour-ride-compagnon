import { askedFor, shouldAsk, stopDue } from "./ride-stop-check";
import { notifyAdmins } from "./admin-notify.server";
import { publishLive } from "./live-push.server";
import { pushUsers } from "./vtc-push.server";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const load = async (admin, id) => required(await admin.from("rides").select("id,rider_id,driver_id,status,fare,pickup,dropoff,is_test").eq("id", id).maybeSingle());

/** Écrit seulement si la course n'a pas changé entre-temps : deux positions simultanées ne posent pas deux fois la question. */
async function saveCheck(admin, ride, stopCheck, more = {}) {
  return required(await admin.from("rides").update({ fare: { ...ride.fare, ...more, stopCheck } })
    .eq("id", ride.id).eq("status", "in_progress").eq("fare", JSON.stringify(ride.fare)).select("id")).length > 0;
}

/** Prévient le client et le chauffeur. Renvoie true quand la question a été posée. */
export async function askAboutStop(admin, rideId, still) {
  const ride = await load(admin, rideId);
  if (ride?.status === "in_progress" && askedFor(ride.fare?.stopCheck, still)) return true; // la vérification de chaque minute l'a déjà posée
  if (!shouldAsk(ride, still)) return false;
  const check = { id: crypto.randomUUID(), at: new Date().toISOString(), since: new Date(still.since).toISOString(), lat: still.lat, lng: still.lng };
  // Heure de chaque question, gardée avec la course (jamais envoyée aux téléphones).
  const stopChecks = [...(ride.fare.stopChecks || []), { at: check.at, since: check.since }].slice(-20);
  if (!(await saveCheck(admin, ride, check, { stopChecks }))) return false;
  const message = (path) => ({
    notification: { title: "Tout va bien ?", body: "La voiture est arrêtée depuis quelques minutes. Touchez ici si vous avez besoin d’aide." },
    data: { type: "ride_stop_check", rideId: String(ride.id), path },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: `ride_stop_check_${ride.id}` } },
  });
  await Promise.all([
    pushUsers(admin, [ride.rider_id], message("/dashboard")).catch((error) => console.error("Arrêt prolongé, client", error?.message || error)),
    pushUsers(admin, [ride.driver_id], message("/driver/dashboard")).catch((error) => console.error("Arrêt prolongé, chauffeur", error?.message || error)),
    publishLive([ride.rider_id, ride.driver_id], "ride", { rideId: ride.id, status: ride.status }),
  ]);
  return true;
}

/**
 * Chaque minute : les courses en cours, même si le téléphone du chauffeur à l'arrêt n'envoie plus sa position.
 * Deux lectures pour toutes les courses, une écriture seulement quand une question part.
 */
export async function checkStops(admin, now = Date.now()) {
  const rides = required(await admin.from("rides").select("id,driver_id,stopCheck:fare->stopCheck")
    .eq("status", "in_progress").eq("is_test", false).not("driver_id", "is", null).order("accepted_at").limit(200));
  if (!rides.length) return 0;
  const drivers = required(await admin.from("drivers").select("user_id,still:location->still").in("user_id", [...new Set(rides.map((r) => r.driver_id))]));
  const stillOf = new Map(drivers.map((d) => [d.user_id, d.still]));
  const due = rides.map((ride) => ({ ride, still: stillOf.get(ride.driver_id) }))
    .filter(({ ride, still }) => still?.ride === ride.id && stopDue(still, now) && !askedFor(ride.stopCheck, still))
    .sort((a, b) => a.still.since - b.still.since).slice(0, 20);
  let asked = 0;
  for (const { ride, still } of due)
    if (await askAboutStop(admin, ride.id, still).catch((error) => console.error("Arrêt prolongé", error?.message || error))) asked++;
  return asked;
}

/** La voiture est repartie : la question disparaît des écrans. */
export async function endStop(admin, rideId) {
  const ride = await load(admin, rideId);
  if (!ride?.fare?.stopCheck || ride.fare.stopCheck.ended) return;
  if (await saveCheck(admin, ride, { ...ride.fare.stopCheck, ended: true }))
    await publishLive([ride.rider_id, ride.driver_id], "ride", { rideId: ride.id, status: ride.status });
}

/** « Tout va bien » ou demande d'aide. L'autre personne n'est jamais prévenue de la réponse. */
export async function answerStop(admin, { rideId, uid, name, body }) {
  if (!["ok", "help"].includes(body?.answer)) throw new Error("Réponse invalide");
  for (let attempt = 0; attempt < 4; attempt++) {
    const ride = await load(admin, rideId);
    const role = uid === ride?.rider_id ? "rider" : uid === ride?.driver_id ? "driver" : null;
    if (!role) throw new Error("Course inaccessible");
    const check = ride.fare?.stopCheck;
    if (!check || check.id !== body.id || ride.status !== "in_progress") return { ok: true };
    if (check[role] === "help" || check[role] === body.answer) return { ok: true };
    if (!(await saveCheck(admin, ride, { ...check, [role]: body.answer }))) continue;
    if (body.answer === "help") {
      const who = role === "rider" ? "Le client" : "Le chauffeur";
      await notifyAdmins(admin, {
        type: "ride_stop_help", path: "/admin/rides", title: "Demande d’aide pendant une course",
        body: `${who}${name ? ` (${name})` : ""} signale un problème : voiture arrêtée.`,
        text: [`${who}${name ? ` (${name})` : ""} signale un problème alors que la voiture est arrêtée.`, `Course : ${ride.id}`,
          `Départ : ${ride.pickup?.address || "Non renseigné"}`, `Arrivée prévue : ${ride.dropoff?.address || "Non renseignée"}`,
          `Position : https://www.google.com/maps?q=${check.lat},${check.lng}`, `À l’arrêt depuis : ${new Date(check.since).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}`].join("\n"),
        view: {
          title: "Demande d’aide", intro: `${who}${name ? ` (${name})` : ""} signale un problème pendant une course. La voiture est arrêtée.`,
          rows: [["Départ", ride.pickup?.address], ["Arrivée prévue", ride.dropoff?.address], ["À l’arrêt depuis", new Date(check.since).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })],
            ["Position", "Voir sur la carte", `https://www.google.com/maps?q=${check.lat},${check.lng}`], ["Course", String(ride.id).slice(0, 8).toUpperCase()]],
          button: { label: "Ouvrir la course", url: "/admin/rides" },
        },
        key: `stop-help-${check.id}-${role}`,
      }).catch((error) => console.error("Demande d’aide, administration", error?.message || error));
    }
    return { ok: true };
  }
  throw new Error("Réponse non enregistrée. Réessayez.");
}

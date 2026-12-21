import { assertVtcVehicle } from "./vtc-vehicle-rules";
import { pushUsers } from "./vtc-push.server";
import { sendMail } from "./mail.server";
import { lookupPlate } from "./plate-lookup.server";
import { notifyAdmins } from "./admin-notify.server";

const FLEET = ["view", "owner", "accept", "decline", "invite", "remind", "vehicle", "vehicle_update", "vehicle_delete", "plate", "remove", "claim", "release"];
const DESK = ["view", "report", "cash", "read", "download", "upload"];
const FLEET_PAGE = "/contact?topic=fleet";
export const fleetUrl = () => `https://strasdrive.fr${FLEET_PAGE}`;

async function rpc(context, name, args) {
  const { data, error } = await context.supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

/** Notification et e-mail partent ensemble ; un échec n’annule jamais l’action déjà enregistrée. */
export async function tell(admin, userId, { title, body, subject, text, key, type }) {
  const push = pushUsers(admin, [userId], {
    notification: { title, body },
    data: { type, path: FLEET_PAGE },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: key } },
  }).catch((e) => { console.error("Flotte, notification :", e?.message || e); return false; });
  const mail = (async () => {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data.user?.email) return false;
    return sendMail({ to: [data.user.email], subject, text, key });
  })().catch((e) => { console.error("Flotte, e-mail :", e?.message || e); return false; });
  const [pushed, emailed] = await Promise.all([push, mail]);
  return { push: Boolean(pushed), email: Boolean(emailed) };
}

const invitation = (admin, fleet, driverId) => tell(admin, driverId, {
  type: "fleet_invitation",
  title: "Invitation à rejoindre une flotte",
  body: `${fleet.name} vous invite à rejoindre sa flotte.`,
  subject: `StrasDrive — ${fleet.name} vous invite dans sa flotte`,
  text: `Bonjour,\n\n${fleet.name} vous invite à rejoindre sa flotte sur StrasDrive.\n\nPour accepter ou refuser, ouvrez l’application StrasDrive, puis Menu > Ma flotte et mon véhicule, ou suivez ce lien :\n${fleetUrl()}\n\nSi vous ne connaissez pas cette société, refusez l’invitation.\n\nStrasDrive`,
  // Même clé pendant la journée : un gérant ne peut pas envoyer le même e-mail en boucle.
  key: `fleet-invite-${fleet.id}-${driverId}-${new Date().toISOString().slice(0, 10)}`,
});

function noticeText(sent) {
  if (sent.push && sent.email) return "Invitation envoyée : notification et e-mail.";
  if (sent.push) return "Invitation envoyée par notification. L’e-mail n’a pas pu partir.";
  if (sent.email) return "Invitation envoyée par e-mail. Ce chauffeur n’a pas activé les notifications.";
  return "Invitation enregistrée, mais ni la notification ni l’e-mail n’ont pu partir. Prévenez le chauffeur directement.";
}

const plateOf = (value) => String(value || "").toUpperCase().replace(/[ -]/g, "");

function vehicleIdentity(payload) {
  const model = String(payload.model || "").trim(), plate = plateOf(payload.plate);
  if (!model || model.length > 100 || !/^[A-Z0-9]{2,15}$/.test(plate)) throw new Error("Véhicule ou plaque invalide");
  return { model, plate };
}

/** Un véhicule ajouté ou modifié repasse « en vérification » (déclencheur SQL) : les administrateurs sont prévenus. */
async function submitted(admin, fleet, result, plate, verb) {
  const vehicle = result.vehicles.find((v) => v.plate === plate);
  if (vehicle?.status !== "pending") return { ...result, notice: `Véhicule ${verb}.` };
  await notifyAdmins(admin, {
    type: "vehicle_review", path: "/admin/vehicles", title: "Véhicule à valider",
    body: `${fleet.name} : ${vehicle.model} (${plate})`,
    text: `${fleet.name} a ${verb} un véhicule : ${vehicle.model} (${plate}).\n\nVérifiez la fiche, ajoutez les photos, puis validez ou refusez.`,
    key: `vehicle-review-${vehicle.id}-${Date.now()}`,
  }).catch((e) => console.error("Véhicule à valider :", e?.message || e));
  return { ...result, notice: `Véhicule ${verb} et envoyé en vérification. Vous serez prévenu dès qu’il est validé.` };
}

/** Espace flotte du site et des applications. Les droits restent vérifiés par les fonctions SQL ou par le propriétaire de la flotte. */
export async function fleetRequest(context, body = {}) {
  const desk = body.desk === true;
  const action = typeof body.action === "string" ? body.action : "view";
  const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload) ? body.payload : {};
  if (!(desk ? DESK : FLEET).includes(action)) throw new Error("Action non disponible");
  if (desk) return rpc(context, "sd_fleet_desk", { action, p: payload });
  const view = () => rpc(context, "sd_fleet", { action: "view", payload: {} });
  if (["view", "owner", "remove", "claim", "release"].includes(action)) return rpc(context, "sd_fleet", { action, payload });

  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  if (action === "accept" || action === "decline") {
    const { data: member } = await admin.from("sd_fleet_drivers").select("fleet_id,accepted").eq("driver_id", context.userId).maybeSingle();
    const result = await rpc(context, "sd_fleet", { action, payload });
    if (member && !member.accepted) {
      const [{ data: fleet }, { data: person }] = await Promise.all([
        admin.from("sd_fleets").select("owner_id").eq("id", member.fleet_id).maybeSingle(),
        admin.from("profiles").select("name").eq("id", context.userId).maybeSingle(),
      ]);
      const sentence = `${person?.name || "Un chauffeur"} a ${action === "accept" ? "accepté" : "refusé"} votre invitation.`;
      if (fleet?.owner_id) await tell(admin, fleet.owner_id, {
        type: "fleet_answer", title: action === "accept" ? "Invitation acceptée" : "Invitation refusée", body: sentence,
        subject: `StrasDrive — ${sentence}`, text: `Bonjour,\n\n${sentence}\n\nVotre espace flotte : ${fleetUrl()}\n\nStrasDrive`,
        key: `fleet-answer-${member.fleet_id}-${context.userId}-${action}-${new Date().toISOString().slice(0, 10)}`,
      });
    }
    return result;
  }

  const { data: fleet, error } = await admin.from("sd_fleets").select("id,name").eq("owner_id", context.userId).maybeSingle();
  if (error) throw new Error("Flotte indisponible, réessayez");
  if (!fleet) throw new Error("Accès gérant requis");

  // Chaque recherche est facturée : réservée à un gérant, sur une plaque française complète.
  if (action === "plate") {
    const plate = plateOf(payload.plate);
    if (!/^[A-Z]{2}\d{3}[A-Z]{2}$/.test(plate)) throw new Error("Plaque incomplète");
    return lookupPlate(plate);
  }
  if (action === "invite") {
    const known = new Set((await view()).drivers.map((d) => d.id));
    const result = await rpc(context, "sd_fleet", { action, payload });
    const added = result.drivers.find((d) => !known.has(d.id));
    return { ...result, notice: added ? noticeText(await invitation(admin, fleet, added.id)) : "" };
  }
  if (action === "remind") {
    const current = await view();
    const target = current.drivers.find((d) => d.id === payload.driver && !d.accepted);
    if (!target) throw new Error("Cette invitation n’est plus en attente");
    return { ...current, notice: noticeText(await invitation(admin, fleet, target.id)) };
  }
  if (action === "vehicle") {
    const identity = vehicleIdentity(payload), specs = assertVtcVehicle(payload);
    await rpc(context, "sd_fleet", { action, payload: identity });
    const { error: failure } = await admin.from("sd_fleet_vehicles").update({ specs }).eq("fleet_id", fleet.id).eq("plate", identity.plate);
    if (failure) {
      console.error("Caractéristiques du véhicule non enregistrées :", failure.message);
      throw new Error("Véhicule ajouté, mais sa fiche est incomplète : ouvrez « Modifier » pour la terminer.");
    }
    return submitted(admin, fleet, await view(), identity.plate, "ajouté");
  }
  const id = String(payload.id || "");
  if (action === "vehicle_update") {
    const identity = vehicleIdentity(payload), specs = assertVtcVehicle(payload);
    const { data, error: failure } = await admin.from("sd_fleet_vehicles").update({ ...identity, specs }).eq("id", id).eq("fleet_id", fleet.id).is("driver_id", null).select("id");
    if (failure) throw new Error(failure.code === "23505" ? "Cette immatriculation est déjà enregistrée." : "Modification impossible, réessayez");
    if (!data.length) throw new Error("Libérez d’abord ce véhicule : un chauffeur l’utilise.");
    return submitted(admin, fleet, await view(), identity.plate, "modifié");
  }
  // vehicle_delete : un véhicule en service doit d’abord être libéré. Les relevés passés gardent son nom.
  const { data, error: failure } = await admin.from("sd_fleet_vehicles").delete().eq("id", id).eq("fleet_id", fleet.id).is("driver_id", null).select("id");
  if (failure) throw new Error("Suppression impossible, réessayez");
  if (!data.length) throw new Error("Libérez d’abord ce véhicule : un chauffeur l’utilise.");
  const { clearVehiclePhotos } = await import("./vehicle-review.server");
  await clearVehiclePhotos(admin, id).catch((e) => console.error("Photos du véhicule :", e?.message || e));
  return { ...await view(), notice: "Véhicule supprimé." };
}

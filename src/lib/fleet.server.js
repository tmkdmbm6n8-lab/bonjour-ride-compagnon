import { pushUsers } from "./vtc-push.server";
import { sendMail } from "./mail.server";
import { plateOf } from "./vehicle-review";
import { notifyAdmins } from "./admin-notify.server";

const FLEET = ["view", "owner", "accept", "decline", "invite", "remind", "vehicle", "vehicle_update", "vehicle_delete", "remove", "claim", "release", "switch", "leave", "member", "doc_send", "docs", "doc_review"];
const DESK = ["view", "report", "cash", "read", "download", "upload"];
const FLEET_PAGE = "/contact?topic=fleet";
export const fleetUrl = () => `https://strasdrive.fr${FLEET_PAGE}`;

async function rpc(context, name, args) {
  const { data, error } = await context.supabase.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

/** Notification et e-mail partent ensemble ; un échec n’annule jamais l’action déjà enregistrée. */
export async function tell(admin, userId, { title, body, subject, text, key, type, view, path = FLEET_PAGE }) {
  const push = pushUsers(admin, [userId], {
    notification: { title, body },
    data: { type, path },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: key } },
  }).catch((e) => { console.error("Flotte, notification :", e?.message || e); return false; });
  const mail = (async () => {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data.user?.email) return false;
    return sendMail({ to: [data.user.email], subject, text, key, view: { title, intro: body, button: { label: "Ouvrir StrasDrive", url: path }, ...view } });
  })().catch((e) => { console.error("Flotte, e-mail :", e?.message || e); return false; });
  const [pushed, emailed] = await Promise.all([push, mail]);
  return { push: Boolean(pushed), email: Boolean(emailed) };
}

const invitation = (admin, fleet, driverId) => tell(admin, driverId, {
  type: "fleet_invitation",
  title: "Invitation à rejoindre une flotte",
  body: `${fleet.name} vous invite à rejoindre sa flotte.`,
  subject: `StrasDrive — ${fleet.name} vous invite dans sa flotte`,
  text: `Bonjour,\n\n${fleet.name} vous invite à rejoindre sa flotte sur StrasDrive.\n\nPour accepter ou refuser, ouvrez l’application StrasDrive, puis Menu > Vous avez reçu une invitation de flotte, ou suivez ce lien :\n${fleetUrl()}\n\nSi vous ne connaissez pas cette société, refusez l’invitation.\n\nStrasDrive`,
  view: { title: `Rejoignez ${fleet.name}`, intro: `${fleet.name} vous invite dans sa flotte de chauffeurs.`, button: { label: "Voir l’invitation", url: FLEET_PAGE }, note: "Vous ne connaissez pas cette société ? Refusez l’invitation." },
  // Même clé pendant la journée : un gérant ne peut pas envoyer le même e-mail en boucle.
  key: `fleet-invite-${fleet.id}-${driverId}-${new Date().toISOString().slice(0, 10)}`,
});

function noticeText(sent) {
  if (sent.push && sent.email) return "Invitation envoyée : notification et e-mail.";
  if (sent.push) return "Invitation envoyée par notification. L’e-mail n’a pas pu partir.";
  if (sent.email) return "Invitation envoyée par e-mail. Ce chauffeur n’a pas activé les notifications.";
  return "Invitation enregistrée, mais ni la notification ni l’e-mail n’ont pu partir. Prévenez le chauffeur directement.";
}


/** Le gérant ne donne que la plaque : la fiche et les photos sont remplies par l’administrateur (vehicle-review.server.js). */
function plateFrom(payload) {
  const plate = plateOf(payload.plate);
  if (!/^[A-Z0-9]{2,15}$/.test(plate)) throw new Error("Vérifiez la plaque (exemple : AB-123-CD).");
  return plate;
}

const plateError = (error) => new Error(error.code === "23505" ? "Cette immatriculation est déjà enregistrée." : "Enregistrement impossible, réessayez");

async function submitted(admin, fleet, vehicle) {
  await notifyAdmins(admin, {
    type: "vehicle_review", path: "/admin/vehicles", title: "Véhicule à valider",
    body: `${fleet.name} : ${vehicle.plate}`,
    text: `${fleet.name} a envoyé la plaque ${vehicle.plate}.\n\nRemplissez la fiche, ajoutez les photos, puis validez ou refusez.`,
    view: { intro: `${fleet.name} a envoyé une plaque.`, rows: [["Flotte", fleet.name], ["Plaque", vehicle.plate]], button: { label: "Vérifier le véhicule", url: "/admin/vehicles" }, note: "Remplissez la fiche, ajoutez les photos, puis validez ou refusez." },
    key: `vehicle-review-${vehicle.id}-${Date.now()}`,
  }).catch((e) => console.error("Véhicule à valider :", e?.message || e));
}
const SENT = "Plaque envoyée en vérification. Vous serez prévenu dès que le véhicule est validé.";

/** Côté chauffeur rattaché : ses documents, le changement de véhicule, le départ. */
async function memberRequest(context, admin, action, payload, view) {
  const me = context.userId;
  const { data: member, error } = await admin.from("sd_fleet_drivers").select("fleet_id,accepted").eq("driver_id", me).maybeSingle();
  if (error) throw new Error("Flotte indisponible, réessayez");
  if (!member?.accepted) throw new Error("Vous ne faites partie d’aucune flotte.");
  const docs = await import("./fleet-documents.server");
  const { data: fleet } = await admin.from("sd_fleets").select("id,name,owner_id").eq("id", member.fleet_id).single();
  const details = async () => {
    const [{ data: owner }, account, documents] = await Promise.all([
      admin.from("profiles").select("name,phone").eq("id", fleet.owner_id).maybeSingle(),
      admin.auth.admin.getUserById(fleet.owner_id),
      docs.fleetDocuments(admin, fleet.id, me),
    ]);
    return { documents, manager: { name: owner?.name || "Le gérant", phone: owner?.phone || "", email: account.data?.user?.email || "" } };
  };
  const person = async () => (await admin.from("profiles").select("name").eq("id", me).maybeSingle()).data?.name || "Un chauffeur";
  if (action === "member") return details();
  if (action === "doc_send") {
    const label = await docs.sendFleetDocument(admin, fleet.id, me, payload);
    const sentence = `${await person()} vous a envoyé un document : ${label}.`;
    await tell(admin, fleet.owner_id, {
      type: "fleet_document", title: "Document reçu", body: sentence, subject: `StrasDrive — ${sentence}`,
      text: `Bonjour,\n\n${sentence}\n\nOuvrez votre espace flotte, onglet Chauffeurs, pour le valider ou le refuser :\n${fleetUrl()}\n\nStrasDrive`,
      view: { button: { label: "Voir le document", url: FLEET_PAGE }, note: "Dans votre espace flotte, onglet Chauffeurs, validez-le ou refusez-le." },
      key: `fleet-document-${fleet.id}-${me}-${payload.type}-${Date.now()}`,
    });
    return details();
  }
  const { data: riding } = await admin.from("rides").select("id").eq("driver_id", me).in("status", ["accepted", "arrived", "in_progress"]).limit(1);
  if (riding?.length) throw new Error("Terminez votre course avant ce changement.");
  if (action === "switch") {
    const current = (await view()).vehicles.find((v) => v.driver === me);
    if (current) await rpc(context, "sd_fleet", { action: "release", payload: { id: current.id, driver: me } });
    try {
      return await rpc(context, "sd_fleet", { action: "claim", payload: { id: payload.id } });
    } catch (failure) {
      // Le nouveau véhicule vient d'être pris : le chauffeur garde le sien.
      if (current) await rpc(context, "sd_fleet", { action: "claim", payload: { id: current.id } }).catch(() => {});
      throw failure;
    }
  }
  // leave
  const freed = await admin.from("sd_fleet_vehicles").update({ driver_id: null }).eq("fleet_id", fleet.id).eq("driver_id", me);
  const left = freed.error ? freed : await admin.from("sd_fleet_drivers").delete().eq("fleet_id", fleet.id).eq("driver_id", me);
  if (left.error) throw new Error("Départ impossible, réessayez");
  await docs.clearFleetDocuments(admin, fleet.id, me).catch((e) => console.error("Documents flotte :", e?.message || e));
  const sentence = `${await person()} a quitté votre flotte.`;
  await tell(admin, fleet.owner_id, {
    type: "fleet_answer", title: "Départ d’un chauffeur", body: sentence, subject: `StrasDrive — ${sentence}`,
    text: `Bonjour,\n\n${sentence}\n\nVotre espace flotte : ${fleetUrl()}\n\nStrasDrive`, view: { button: { label: "Ouvrir mon espace flotte", url: FLEET_PAGE } }, key: `fleet-leave-${fleet.id}-${me}-${Date.now()}`,
  });
  return view();
}

/** Espace flotte du site et des applications. Les droits restent vérifiés par les fonctions SQL ou par le propriétaire de la flotte. */
export async function fleetRequest(context, body = {}) {
  const desk = body.desk === true;
  const action = typeof body.action === "string" ? body.action : "view";
  const payload = body.payload && typeof body.payload === "object" && !Array.isArray(body.payload) ? body.payload : {};
  if (!(desk ? DESK : FLEET).includes(action)) throw new Error("Action non disponible");
  if (desk) return rpc(context, "sd_fleet_desk", { action, p: payload });
  const view = () => rpc(context, "sd_fleet", { action: "view", payload: {} });
  if (["view", "owner", "claim", "release"].includes(action)) return rpc(context, "sd_fleet", { action, payload });

  const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
  if (["switch", "leave", "member", "doc_send"].includes(action)) return memberRequest(context, admin, action, payload, view);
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
        view: { button: { label: "Ouvrir mon espace flotte", url: FLEET_PAGE } },
        key: `fleet-answer-${member.fleet_id}-${context.userId}-${action}-${new Date().toISOString().slice(0, 10)}`,
      });
    }
    return result;
  }

  const { data: fleet, error } = await admin.from("sd_fleets").select("id,name").eq("owner_id", context.userId).maybeSingle();
  if (error) throw new Error("Flotte indisponible, réessayez");
  if (!fleet) throw new Error("Accès gérant requis");

  if (["docs", "doc_review", "remove"].includes(action)) {
    const driver = String(payload.driver || "");
    const { data: member } = await admin.from("sd_fleet_drivers").select("accepted").eq("fleet_id", fleet.id).eq("driver_id", driver).maybeSingle();
    if (!member) throw new Error("Ce chauffeur ne fait pas partie de votre flotte.");
    const docs = await import("./fleet-documents.server");
    if (action === "remove") {
      const result = await rpc(context, "sd_fleet", { action, payload });
      await docs.clearFleetDocuments(admin, fleet.id, driver).catch((e) => console.error("Documents flotte :", e?.message || e));
      return result;
    }
    if (!member.accepted) throw new Error("Ce chauffeur n’a pas encore accepté l’invitation.");
    if (action === "doc_review") {
      const label = await docs.reviewFleetDocument(admin, fleet.id, driver, payload);
      const verdict = payload.approve === true ? `${label} : document validé par ${fleet.name}.` : `${label} : refusé par ${fleet.name}. ${String(payload.reason || "").trim().slice(0, 150)}`;
      await tell(admin, driver, {
        type: "fleet_document", title: payload.approve === true ? "Document validé" : "Document refusé", body: verdict, subject: `StrasDrive — ${label}`,
        text: `Bonjour,\n\n${verdict}\n\nOuvrez l’application StrasDrive, puis Menu > Flotte.\n\nStrasDrive`,
        view: payload.approve === true
          ? { intro: `${label} : ${fleet.name} a validé votre document.`, button: { label: "Voir mes documents", url: FLEET_PAGE } }
          : { title: "Document à renvoyer", intro: `${label} : ${fleet.name} a refusé votre document.`, blocks: [{ label: "Raison", text: String(payload.reason || "").trim().slice(0, 150) }], button: { label: "Renvoyer le document", url: FLEET_PAGE }, note: "Envoyez une photo nette, prise bien à plat." },
        key: `fleet-review-${fleet.id}-${driver}-${payload.type}-${Date.now()}`,
      });
    }
    return { documents: await docs.fleetDocuments(admin, fleet.id, driver) };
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
    const { data, error: failure } = await admin.from("sd_fleet_vehicles").insert({ fleet_id: fleet.id, model: "", plate: plateFrom(payload) }).select("id,plate").single();
    if (failure) throw plateError(failure);
    await submitted(admin, fleet, data);
    return { ...await view(), notice: SENT };
  }
  const id = String(payload.id || "");
  if (action === "vehicle_update") {
    const { data, error: failure } = await admin.from("sd_fleet_vehicles").update({ plate: plateFrom(payload) }).eq("id", id).eq("fleet_id", fleet.id).is("driver_id", null).select("id,plate");
    if (failure) throw plateError(failure);
    if (!data.length) throw new Error("Libérez d’abord ce véhicule : un chauffeur l’utilise.");
    await submitted(admin, fleet, data[0]);
    return { ...await view(), notice: SENT };
  }
  // vehicle_delete : un véhicule en service doit d’abord être libéré. Les relevés passés gardent son nom.
  const { data, error: failure } = await admin.from("sd_fleet_vehicles").delete().eq("id", id).eq("fleet_id", fleet.id).is("driver_id", null).select("id");
  if (failure) throw new Error("Suppression impossible, réessayez");
  if (!data.length) throw new Error("Libérez d’abord ce véhicule : un chauffeur l’utilise.");
  const { clearVehiclePhotos } = await import("./vehicle-review.server");
  await clearVehiclePhotos(admin, id).catch((e) => console.error("Photos du véhicule :", e?.message || e));
  return { ...await view(), notice: "Véhicule supprimé." };
}

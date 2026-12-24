import { randomUUID } from "node:crypto";
import { assertVtcVehicle } from "./vtc-vehicle-rules";
import { MAX_VEHICLE_PHOTOS, VEHICLE_PHOTOS_BUCKET as BUCKET } from "./vehicle-review";

const COLUMNS = "id,model,plate,specs,status,reason,photos,submitted_at,reviewed_at,driver_id,sd_fleets(name,owner_id)";
const fileOf = (url) => String(url).split("?")[0].split("/").pop();
// Espace privé : chaque photo a son lien signé, stable (les écrans se rafraîchissent souvent) et annulé si la photo est supprimée.
const LINK_SECONDS = 5 * 365 * 24 * 3600;

const REQUESTS = "driver_vehicle_requests";
const REQUEST_COLUMNS = "user_id,model,plate,specs,status,reason,photos,submitted_at,reviewed_at";

/** Véhicules des flottes et des chauffeurs, les plus anciens dossiers d’abord. */
export async function listVehicleReviews(admin) {
  const [fleet, solo] = await Promise.all([
    admin.from("sd_fleet_vehicles").select(COLUMNS).order("submitted_at", { ascending: true }).limit(1000),
    admin.from(REQUESTS).select(REQUEST_COLUMNS).order("submitted_at", { ascending: true }).limit(1000),
  ]);
  const error = fleet.error || solo.error;
  if (error) { console.error("Véhicules à valider :", error.message); return { ready: false, vehicles: [] }; }
  const ids = solo.data.map((v) => v.user_id), names = new Map();
  for (let i = 0; i < ids.length; i += 100) {
    const { data } = await admin.from("profiles").select("id,name").in("id", ids.slice(i, i + 100));
    for (const p of data || []) names.set(p.id, p.name);
  }
  const vehicles = [
    ...fleet.data.map(({ sd_fleets: f, driver_id, ...v }) => ({ ...v, kind: "fleet", photos: v.photos || [], owner: `Flotte ${f?.name || ""}`, inUse: Boolean(driver_id) })),
    ...solo.data.map(({ user_id, ...v }) => ({ ...v, id: user_id, kind: "driver", photos: v.photos || [], owner: `Chauffeur ${names.get(user_id) || ""}`, inUse: false })),
  ].sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  // Photos et papiers joints par le chauffeur, pour les demandes en attente.
  const { plateFiles } = await import("./driver-vehicle.server");
  await Promise.all(vehicles.filter((v) => v.kind === "driver" && v.status === "pending").slice(0, 30).map(async (v) => { v.files = await plateFiles(admin, v.id, v.plate).catch(() => []); }));
  return { ready: true, vehicles };
}

async function findVehicle(admin, kind, id) {
  const solo = kind === "driver";
  const { data, error } = await admin.from(solo ? REQUESTS : "sd_fleet_vehicles").select(solo ? REQUEST_COLUMNS : COLUMNS).eq(solo ? "user_id" : "id", String(id || "")).maybeSingle();
  if (error || !data) throw new Error("Véhicule introuvable");
  return solo ? { ...data, id: data.user_id, owner: data.user_id } : { ...data, owner: data.sd_fleets?.owner_id };
}

/** Efface les photos qui ne sont plus affichées (un échec ne bloque rien). */
export async function clearVehiclePhotos(admin, id, keep = []) {
  const { data } = await admin.storage.from(BUCKET).list(id, { limit: 100 });
  const old = (data || []).filter((f) => !keep.includes(f.name)).map((f) => `${id}/${f.name}`);
  if (old.length) await admin.storage.from(BUCKET).remove(old);
}

export async function reviewVehicle(admin, body) {
  const solo = body.kind === "driver";
  const vehicle = await findVehicle(admin, body.kind, body.id);
  const store = admin.storage.from(BUCKET);
  if (body.action === "upload") {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_VEHICLE_PHOTOS) throw new Error(`${MAX_VEHICLE_PHOTOS} photos au maximum`);
    const uploads = await Promise.all(Array.from({ length: count }, () => store.createSignedUploadUrl(`${vehicle.id}/${randomUUID()}.jpg`)));
    if (uploads.some((u) => u.error)) throw new Error("Stockage des photos indisponible");
    return { uploads: uploads.map((u) => ({ path: u.data.path, token: u.data.token })) };
  }

  // La décision porte sur la fiche affichée : si la plaque a changé la plaque entre-temps, il faut la relire.
  if (body.submittedAt !== vehicle.submitted_at) throw new Error("La fiche vient d’être modifiée : rechargez la page.");
  let change;
  if (body.action === "approve") {
    if (!["pending", "approved"].includes(vehicle.status)) throw new Error("Ce véhicule a été refusé : la plaque doit d’abord être renvoyée.");
    const model = String(body.vehicle?.model || "").trim();
    if (!model || model.length > 100) throw new Error("Indiquez la marque et le modèle");
    const specs = assertVtcVehicle(body.vehicle);
    const names = [...new Set((Array.isArray(body.photos) ? body.photos : []).map(fileOf))];
    if (!names.length) throw new Error("Ajoutez au moins une photo");
    if (names.length > MAX_VEHICLE_PHOTOS) throw new Error(`${MAX_VEHICLE_PHOTOS} photos au maximum`);
    const { data: files, error } = await store.list(vehicle.id, { limit: 100 });
    if (error || names.some((n) => !files.some((f) => f.name === n))) throw new Error("Photo introuvable, renvoyez-la");
    const links = await store.createSignedUrls(names.map((n) => `${vehicle.id}/${n}`), LINK_SECONDS);
    if (links.error || links.data.some((l) => l.error || !l.signedUrl)) throw new Error("Photos indisponibles, réessayez");
    change = { status: "approved", reason: "", model, specs, photos: links.data.map((l) => l.signedUrl) };
  } else if (body.action === "refuse") {
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (vehicle.status !== "pending") throw new Error("Ce véhicule n’est plus en attente");
    if (reason.length < 3) throw new Error("Indiquez le motif du refus");
    change = { status: "refused", reason };
  } else throw new Error("Action inconnue");

  const { data, error } = await admin.from(solo ? REQUESTS : "sd_fleet_vehicles").update({ ...change, reviewed_at: new Date().toISOString() })
    .eq(solo ? "user_id" : "id", vehicle.id).eq("submitted_at", vehicle.submitted_at).eq("status", vehicle.status).select("status");
  if (error) throw new Error("Enregistrement impossible, réessayez");
  if (!data.length) throw new Error("La fiche vient d’être modifiée : rechargez la page.");
  if (solo && change.status === "approved") {
    const { applyDriverVehicle } = await import("./driver-vehicle.server");
    try { await applyDriverVehicle(admin, vehicle.id, { ...change, plate: vehicle.plate }); }
    catch (e) {
      // Fiche validée mais véhicule non mis en service : le dossier revient à son état d’avant.
      await admin.from(REQUESTS).update({ status: vehicle.status }).eq("user_id", vehicle.id).eq("submitted_at", vehicle.submitted_at);
      throw e;
    }
  }
  const kept = solo && change.photos ? await (await import("./driver-vehicle.server")).keptPhotos(admin, vehicle.id).catch(() => null) : [];
  if (change.photos && kept) await clearVehiclePhotos(admin, vehicle.id, [...kept, ...change.photos.map(fileOf)]).catch((e) => console.error("Anciennes photos :", e?.message || e));

  // Véhicule déjà en service : le modèle vu par les clients suit la fiche.
  if (change.model && vehicle.driver_id && change.model !== vehicle.model) {
    const { data: driver } = await admin.from("drivers").select("vehicle").eq("user_id", vehicle.driver_id).maybeSingle();
    if (driver) await admin.from("drivers").update({ vehicle: { ...(driver.vehicle || {}), model: change.model } }).eq("user_id", vehicle.driver_id);
  }

  // Corriger la fiche ou les photos d’un véhicule déjà validé ne dérange pas le gérant.
  if (change.status !== vehicle.status && vehicle.owner) {
    const { tell, fleetUrl } = await import("./fleet.server");
    const ok = change.status === "approved", name = ok ? `${change.model} (${vehicle.plate})` : `Le véhicule ${vehicle.plate}`;
    const sentence = ok ? `${name} est validé. ${solo ? "Il est dans votre liste de véhicules." : "Vos chauffeurs peuvent le choisir."}` : `${name} est refusé : ${change.reason}`;
    await tell(admin, vehicle.owner, {
      type: "fleet_vehicle", path: solo ? "/driver/vehicles" : undefined, title: ok ? "Véhicule validé" : "Véhicule refusé", body: sentence.slice(0, 180),
      subject: `StrasDrive — véhicule ${ok ? "validé" : "refusé"} : ${vehicle.plate}`,
      text: `Bonjour,\n\n${sentence}${ok ? "" : "\n\nCorrigez la plaque ou envoyez un autre véhicule."}\n\n${solo ? "Votre véhicule : https://strasdrive.fr/driver/vehicles" : `Votre espace flotte : ${fleetUrl()}`}\n\nStrasDrive`,
      view: {
        intro: ok ? (solo ? "Votre véhicule est prêt. Il est dans votre liste de véhicules." : "Le véhicule est prêt. Vos chauffeurs peuvent le choisir.") : "Votre véhicule n’a pas été accepté.",
        rows: [["Modèle", ok && change.model], ["Plaque", vehicle.plate]], blocks: ok ? [] : [{ label: "Raison", text: change.reason }],
        button: solo ? { label: ok ? "Voir mon véhicule" : "Corriger mon véhicule", url: "/driver/vehicles" } : { label: "Ouvrir mon espace flotte", url: fleetUrl() },
        note: ok ? "Une erreur sur la fiche ? Écrivez à l’assistance." : "Corrigez la plaque ou envoyez un autre véhicule.",
      },
      key: `fleet-vehicle-${vehicle.id}-${change.status}-${Date.parse(vehicle.submitted_at)}`,
    });
  }
  return listVehicleReviews(admin);
}

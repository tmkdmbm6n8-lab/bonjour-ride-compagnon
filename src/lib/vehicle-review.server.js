import { randomUUID } from "node:crypto";
import { assertVtcVehicle } from "./vtc-vehicle-rules";
import { MAX_VEHICLE_PHOTOS, VEHICLE_PHOTOS_BUCKET as BUCKET } from "./vehicle-review";

const COLUMNS = "id,model,plate,specs,status,reason,photos,submitted_at,reviewed_at,driver_id,sd_fleets(name,owner_id)";
const fileOf = (url) => String(url).split("/").pop();

/** Véhicules de toutes les flottes, les plus anciens dossiers en attente d’abord. */
export async function listVehicleReviews(admin) {
  const { data, error } = await admin.from("sd_fleet_vehicles").select(COLUMNS).order("submitted_at", { ascending: true }).limit(1000);
  if (error) { console.error("Véhicules à valider :", error.message); return { ready: false, vehicles: [] }; }
  return { ready: true, vehicles: data.map(({ sd_fleets: fleet, driver_id, ...v }) => ({ ...v, photos: v.photos || [], fleet: fleet?.name || "", inUse: Boolean(driver_id) })) };
}

async function findVehicle(admin, id) {
  const { data, error } = await admin.from("sd_fleet_vehicles").select(COLUMNS).eq("id", String(id || "")).maybeSingle();
  if (error || !data) throw new Error("Véhicule introuvable");
  return data;
}

/** Efface les photos qui ne sont plus affichées (un échec ne bloque rien). */
export async function clearVehiclePhotos(admin, id, keep = []) {
  const { data } = await admin.storage.from(BUCKET).list(id, { limit: 100 });
  const old = (data || []).filter((f) => !keep.includes(f.name)).map((f) => `${id}/${f.name}`);
  if (old.length) await admin.storage.from(BUCKET).remove(old);
}

export async function reviewVehicle(admin, body) {
  const vehicle = await findVehicle(admin, body.id);
  const store = admin.storage.from(BUCKET);
  if (body.action === "upload") {
    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > MAX_VEHICLE_PHOTOS) throw new Error(`${MAX_VEHICLE_PHOTOS} photos au maximum`);
    const uploads = await Promise.all(Array.from({ length: count }, () => store.createSignedUploadUrl(`${vehicle.id}/${randomUUID()}.jpg`)));
    if (uploads.some((u) => u.error)) throw new Error("Stockage des photos indisponible");
    return { uploads: uploads.map((u) => ({ path: u.data.path, token: u.data.token })) };
  }

  // La décision porte sur la fiche affichée : si le gérant a changé la plaque entre-temps, il faut la relire.
  if (body.submittedAt !== vehicle.submitted_at) throw new Error("La fiche vient d’être modifiée : rechargez la page.");
  let change;
  if (body.action === "approve") {
    if (!["pending", "approved"].includes(vehicle.status)) throw new Error("Ce véhicule a été refusé : le gérant doit d’abord renvoyer la plaque.");
    const model = String(body.vehicle?.model || "").trim();
    if (!model || model.length > 100) throw new Error("Indiquez la marque et le modèle");
    const specs = assertVtcVehicle(body.vehicle);
    const names = [...new Set((Array.isArray(body.photos) ? body.photos : []).map(fileOf))];
    if (!names.length) throw new Error("Ajoutez au moins une photo");
    if (names.length > MAX_VEHICLE_PHOTOS) throw new Error(`${MAX_VEHICLE_PHOTOS} photos au maximum`);
    const { data: files, error } = await store.list(vehicle.id, { limit: 100 });
    if (error || names.some((n) => !files.some((f) => f.name === n))) throw new Error("Photo introuvable, renvoyez-la");
    change = { status: "approved", reason: "", model, specs, photos: names.map((n) => store.getPublicUrl(`${vehicle.id}/${n}`).data.publicUrl) };
  } else if (body.action === "refuse") {
    const reason = String(body.reason || "").trim().slice(0, 500);
    if (vehicle.status !== "pending") throw new Error("Ce véhicule n’est plus en attente");
    if (reason.length < 3) throw new Error("Indiquez le motif du refus");
    change = { status: "refused", reason };
  } else throw new Error("Action inconnue");

  const { data, error } = await admin.from("sd_fleet_vehicles").update({ ...change, reviewed_at: new Date().toISOString() })
    .eq("id", vehicle.id).eq("submitted_at", vehicle.submitted_at).eq("status", vehicle.status).select("id");
  if (error) throw new Error("Enregistrement impossible, réessayez");
  if (!data.length) throw new Error("La fiche vient d’être modifiée : rechargez la page.");
  if (change.photos) await clearVehiclePhotos(admin, vehicle.id, change.photos.map(fileOf)).catch((e) => console.error("Anciennes photos :", e?.message || e));

  // Véhicule déjà en service : le modèle vu par les clients suit la fiche.
  if (change.model && vehicle.driver_id && change.model !== vehicle.model) {
    const { data: driver } = await admin.from("drivers").select("vehicle").eq("user_id", vehicle.driver_id).maybeSingle();
    if (driver) await admin.from("drivers").update({ vehicle: { ...(driver.vehicle || {}), model: change.model } }).eq("user_id", vehicle.driver_id);
  }

  // Corriger la fiche ou les photos d’un véhicule déjà validé ne dérange pas le gérant.
  if (change.status !== vehicle.status && vehicle.sd_fleets?.owner_id) {
    const { tell, fleetUrl } = await import("./fleet.server");
    const ok = change.status === "approved", name = ok ? `${change.model} (${vehicle.plate})` : `Le véhicule ${vehicle.plate}`;
    const sentence = ok ? `${name} est validé. Vos chauffeurs peuvent le choisir.` : `${name} est refusé : ${change.reason}`;
    await tell(admin, vehicle.sd_fleets.owner_id, {
      type: "fleet_vehicle", title: ok ? "Véhicule validé" : "Véhicule refusé", body: sentence.slice(0, 180),
      subject: `StrasDrive — véhicule ${ok ? "validé" : "refusé"} : ${vehicle.plate}`,
      text: `Bonjour,\n\n${sentence}${ok ? "" : "\n\nCorrigez la plaque ou envoyez un autre véhicule depuis votre espace flotte."}\n\nVotre espace flotte : ${fleetUrl()}\n\nStrasDrive`,
      key: `fleet-vehicle-${vehicle.id}-${change.status}-${Date.parse(vehicle.submitted_at)}`,
    });
  }
  return listVehicleReviews(admin);
}

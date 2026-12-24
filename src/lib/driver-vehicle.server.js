import { notifyAdmins } from "./admin-notify.server";
import { DOCUMENTS_BUCKET } from "./vtc-documents";
import { plateOf, VEHICLE_PHOTOS_BUCKET } from "./vehicle-review";

const TABLE = "driver_vehicle_requests";
const MAX_VEHICLES = 5;
const ACTIVE = ["accepted", "arrived", "in_progress", "queued"];
const carOf = ({ make = "", model = "", color = "", plate = "", year = null } = {}) => ({ make, model, color, plate, year });
const photoFile = (url) => String(url || "").split("?")[0].split("/").pop();

/** Véhicules déjà validés que le chauffeur garde en plus de celui qu’il conduit. */
const garageOf = (driver) => (Array.isArray(driver?.trip_prefs?.garage) ? driver.trip_prefs.garage : []);
async function readDriver(admin, uid) {
  const { data, error } = await admin.from("drivers").select("vehicle,trip_prefs").eq("user_id", uid).single();
  if (error) throw new Error("Véhicule indisponible, réessayez");
  return data;
}

/** Véhicule du chauffeur : celui en service, et la dernière plaque envoyée en vérification. */
export async function driverVehicle(admin, uid) {
  const [{ data: driver, error }, request] = await Promise.all([
    admin.from("drivers").select("vehicle,trip_prefs").eq("user_id", uid).single(),
    admin.from(TABLE).select("plate,status,reason,model,specs,photos,submitted_at").eq("user_id", uid).maybeSingle(),
  ]);
  if (error) throw new Error("Véhicule indisponible, réessayez");
  const { make = "", model = "", color = "", plate = "", year = null } = driver.vehicle || {};
  const garage = garageOf(driver), sheet = request.data?.status === "approved" ? request.data : null;
  const photo = sheet && plateOf(sheet.plate) === plateOf(plate) ? sheet.photos?.[0] : driver.vehicle?.photo;
  const { data: documents } = await admin.from("driver_documents").select("doc_type,status,valid_until").eq("user_id", uid).in("doc_type", ["technical_inspection", "vehicle_insurance"]);
  const until = (type) => (documents || []).find((d) => d.doc_type === type) || null;
  return {
    ready: !request.error,
    current: plate ? { make, model, color, plate, year, photo: photo || null } : null,
    others: garage.map((car) => ({ ...carOf(car), photo: car.photo || null })),
    dates: { inspection: until("technical_inspection")?.valid_until || null, insurance: until("vehicle_insurance")?.valid_until || null },
    request: request.data || null,
  };
}

/** Le chauffeur ne donne que sa plaque. L’ancien véhicule validé reste en service pendant la vérification du nouveau. */
export async function submitDriverPlate(admin, uid, input, files = []) {
  const plate = plateOf(input);
  if (!/^[A-Z0-9]{2,15}$/.test(plate)) throw new Error("Vérifiez la plaque (exemple : AB-123-CD).");
  const state = await driverVehicle(admin, uid);
  if (!state.ready) throw new Error("La vérification des véhicules n’est pas encore activée.");
  if (state.current && plateOf(state.current.plate) === plate) throw new Error("Ce véhicule est déjà validé.");
  if (state.others.some((car) => plateOf(car.plate) === plate)) throw new Error("Ce véhicule est déjà dans votre liste.");
  if (state.others.length + 1 >= MAX_VEHICLES) throw new Error(`${MAX_VEHICLES} véhicules au maximum. Supprimez-en un avant.`);
  if (state.request?.status === "pending" && state.request.plate === plate && !files?.length) return state;
  // La fiche en service est réutilisée pour la demande : sa photo est gardée avec le véhicule.
  if (state.current?.photo) {
    const driver = await readDriver(admin, uid);
    await admin.from("drivers").update({ vehicle: { ...driver.vehicle, photo: state.current.photo } }).eq("user_id", uid);
  }
  const row = { user_id: uid, plate, status: "pending", reason: "", model: "", specs: null, photos: [], submitted_at: new Date().toISOString(), reviewed_at: null };
  const { error } = await admin.from(TABLE).upsert(row, { onConflict: "user_id" });
  if (error) throw new Error("Envoi impossible, réessayez");
  const { data: person } = await admin.from("profiles").select("name").eq("id", uid).maybeSingle();
  const name = person?.name || "Un chauffeur";
  const joined = (await plateFiles(admin, uid, plate).catch(() => [])).length;
  await notifyAdmins(admin, {
    type: "vehicle_review", path: "/admin/vehicles", title: "Véhicule à valider", body: `${name} : ${plate}`,
    text: `${name} a envoyé la plaque ${plate}${joined ? `, avec ${joined} fichier${joined > 1 ? "s" : ""}` : ""}.\n\nRemplissez la fiche, ajoutez les photos, puis validez ou refusez.`,
    view: { intro: `${name} a envoyé une plaque.`, rows: [["Chauffeur", name], ["Plaque", plate], ["Fichiers joints", joined && String(joined)]], button: { label: "Vérifier le véhicule", url: "/admin/vehicles" }, note: "Remplissez la fiche, ajoutez les photos, puis validez ou refusez." },
    key: `driver-vehicle-${uid}-${Date.now()}`,
  }).catch((e) => console.error("Véhicule à valider :", e?.message || e));
  return driverVehicle(admin, uid);
}

/** Photos, carte grise et assurance jointes à une plaque : fichiers privés du chauffeur, lus seulement par l’admin. */
export async function plateFiles(admin, uid, plate) {
  const store = admin.storage.from(DOCUMENTS_BUCKET);
  const { data } = await store.list(uid, { limit: 60, search: `vehicule-${plateOf(plate)}-` });
  if (!data?.length) return [];
  const { data: links } = await store.createSignedUrls(data.map((f) => `${uid}/${f.name}`), 3600);
  const names = { photo: "Photo", cartegrise: "Carte grise", assurance: "Assurance" };
  return (links || []).filter((l) => l.signedUrl).map((l) => ({ label: names[photoFile(l.path).split("-")[2]] || "Fichier", url: l.signedUrl }));
}

async function assertFree(admin, uid) {
  const { data: riding } = await admin.from("rides").select("id").eq("driver_id", uid).in("status", ACTIVE).limit(1);
  if (riding?.length) throw new Error("Terminez votre course avant de changer de véhicule.");
  const { data: fleetCar } = await admin.from("sd_fleet_vehicles").select("id").eq("driver_id", uid).maybeSingle();
  if (fleetCar) throw new Error("Vous roulez avec un véhicule de flotte. Libérez-le d’abord.");
}

/** « Choisir » : le véhicule en service et celui de la liste échangent leur place. */
export async function chooseDriverVehicle(admin, uid, input) {
  await assertFree(admin, uid);
  const driver = await readDriver(admin, uid), garage = garageOf(driver), plate = plateOf(input);
  const next = garage.find((car) => plateOf(car.plate) === plate);
  if (!next) throw new Error("Véhicule introuvable");
  const state = await driverVehicle(admin, uid);
  const rest = garage.filter((car) => car !== next);
  if (state.current) rest.unshift({ ...carOf(state.current), photo: state.current.photo || null });
  const { error } = await admin.from("drivers").update({
    vehicle: { ...(driver.vehicle || {}), ...carOf(next), photo: next.photo || null },
    trip_prefs: { ...(driver.trip_prefs || {}), garage: rest },
  }).eq("user_id", uid);
  if (error) throw new Error("Changement impossible, réessayez");
  return driverVehicle(admin, uid);
}

export async function removeDriverVehicle(admin, uid, input) {
  const driver = await readDriver(admin, uid), garage = garageOf(driver), plate = plateOf(input);
  const rest = garage.filter((car) => plateOf(car.plate) !== plate);
  if (rest.length === garage.length) throw new Error("Choisissez d’abord un autre véhicule avant de supprimer celui-ci.");
  const { error } = await admin.from("drivers").update({ trip_prefs: { ...(driver.trip_prefs || {}), garage: rest } }).eq("user_id", uid);
  if (error) throw new Error("Suppression impossible, réessayez");
  return driverVehicle(admin, uid);
}

/** Demande retirée : elle n’est supprimée que si elle attend encore, ou si elle est refusée. */
export async function cancelDriverPlate(admin, uid) {
  const { data } = await admin.from(TABLE).delete().eq("user_id", uid).in("status", ["pending", "refused"]).select("plate");
  const store = admin.storage.from(DOCUMENTS_BUCKET);
  for (const row of data || []) {
    const { data: files } = await store.list(uid, { limit: 60, search: `vehicule-${row.plate}-` });
    if (files?.length) await store.remove(files.map((f) => `${uid}/${f.name}`));
  }
  return driverVehicle(admin, uid);
}

/** Photos encore affichées pour les véhicules gardés : le ménage des anciennes photos ne les touche pas. */
export async function keptPhotos(admin, uid) {
  const driver = await readDriver(admin, uid);
  return [driver.vehicle?.photo, ...garageOf(driver).map((car) => car.photo)].filter((url) => String(url || "").includes(VEHICLE_PHOTOS_BUCKET)).map(photoFile);
}

/** Met le véhicule validé en service. Si le chauffeur roule avec un véhicule de flotte, le sien l’attend au retour. */
export async function applyDriverVehicle(admin, uid, { model, specs, plate, photos }) {
  const [make, ...rest] = model.split(/\s+/);
  const car = { make, model: rest.join(" "), color: specs.color, plate };
  const extra = { year: Number(specs.firstRegistration.slice(0, 4)), photo: photos?.[0] || null };
  const { data: fleetCar, error: failure } = await admin.from("sd_fleet_vehicles").select("id").eq("driver_id", uid).maybeSingle();
  if (failure) throw new Error("Enregistrement impossible, réessayez");
  let result;
  if (fleetCar) result = await admin.from("sd_fleet_drivers").update({ previous_vehicle: car }).eq("driver_id", uid);
  else {
    const data = await readDriver(admin, uid);
    const before = data.vehicle || {}, garage = garageOf(data).filter((c) => plateOf(c.plate) !== plateOf(plate));
    const same = plateOf(before.plate) === plateOf(plate);
    if (!before.plate || same) result = await admin.from("drivers").update({ vehicle: { ...before, ...car, ...extra } }).eq("user_id", uid);
    // Le chauffeur roule déjà : le nouveau véhicule rejoint sa liste, il le choisit quand il veut.
    else result = await admin.from("drivers").update({ trip_prefs: { ...(data.trip_prefs || {}), garage: [...garage, { ...car, ...extra }] } }).eq("user_id", uid);
  }
  if (result.error) throw new Error("Enregistrement impossible, réessayez");
}

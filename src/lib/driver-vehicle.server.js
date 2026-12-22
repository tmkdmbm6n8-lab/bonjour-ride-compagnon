import { notifyAdmins } from "./admin-notify.server";
import { plateOf } from "./vehicle-review";

const TABLE = "driver_vehicle_requests";

/** Véhicule du chauffeur : celui en service, et la dernière plaque envoyée en vérification. */
export async function driverVehicle(admin, uid) {
  const [{ data: driver, error }, request] = await Promise.all([
    admin.from("drivers").select("vehicle").eq("user_id", uid).single(),
    admin.from(TABLE).select("plate,status,reason,model,specs,photos,submitted_at").eq("user_id", uid).maybeSingle(),
  ]);
  if (error) throw new Error("Véhicule indisponible, réessayez");
  const { make = "", model = "", color = "", plate = "", year = null } = driver.vehicle || {};
  return { ready: !request.error, current: plate ? { make, model, color, plate, year } : null, request: request.data || null };
}

/** Le chauffeur ne donne que sa plaque. L’ancien véhicule validé reste en service pendant la vérification du nouveau. */
export async function submitDriverPlate(admin, uid, input) {
  const plate = plateOf(input);
  if (!/^[A-Z0-9]{2,15}$/.test(plate)) throw new Error("Vérifiez la plaque (exemple : AB-123-CD).");
  const state = await driverVehicle(admin, uid);
  if (!state.ready) throw new Error("La vérification des véhicules n’est pas encore activée.");
  if (state.current && plateOf(state.current.plate) === plate) throw new Error("Ce véhicule est déjà validé.");
  if (state.request?.status === "pending" && state.request.plate === plate) return state;
  const row = { user_id: uid, plate, status: "pending", reason: "", model: "", specs: null, photos: [], submitted_at: new Date().toISOString(), reviewed_at: null };
  const { error } = await admin.from(TABLE).upsert(row, { onConflict: "user_id" });
  if (error) throw new Error("Envoi impossible, réessayez");
  const { data: person } = await admin.from("profiles").select("name").eq("id", uid).maybeSingle();
  const name = person?.name || "Un chauffeur";
  await notifyAdmins(admin, {
    type: "vehicle_review", path: "/admin/vehicles", title: "Véhicule à valider", body: `${name} : ${plate}`,
    text: `${name} a envoyé la plaque ${plate}.\n\nRemplissez la fiche, ajoutez les photos, puis validez ou refusez.`,
    key: `driver-vehicle-${uid}-${Date.now()}`,
  }).catch((e) => console.error("Véhicule à valider :", e?.message || e));
  return driverVehicle(admin, uid);
}

/** Met le véhicule validé en service. Si le chauffeur roule avec un véhicule de flotte, le sien l’attend au retour. */
export async function applyDriverVehicle(admin, uid, { model, specs, plate }) {
  const [make, ...rest] = model.split(/\s+/);
  const car = { make, model: rest.join(" "), color: specs.color, plate };
  const { data: fleetCar, error: failure } = await admin.from("sd_fleet_vehicles").select("id").eq("driver_id", uid).maybeSingle();
  if (failure) throw new Error("Enregistrement impossible, réessayez");
  let result;
  if (fleetCar) result = await admin.from("sd_fleet_drivers").update({ previous_vehicle: car }).eq("driver_id", uid);
  else {
    const { data, error } = await admin.from("drivers").select("vehicle").eq("user_id", uid).single();
    if (error) throw new Error("Chauffeur introuvable");
    result = await admin.from("drivers").update({ vehicle: { ...(data.vehicle || {}), ...car, year: Number(specs.firstRegistration.slice(0, 4)) } }).eq("user_id", uid);
  }
  if (result.error) throw new Error("Enregistrement impossible, réessayez");
}

import { RIDER_ISLAND_STATUSES, etaSeconds, riderIslandValues } from "./rider-island";
import { endRideOfferLiveActivities, pushRiderIsland } from "./vtc-push.server";

/** Une mise à jour silencieuse au plus toutes les 20 s, et seulement si le texte change. */
const QUIET_MS = 20000;

async function driverOf(admin, userId) {
  const [profile, driver] = await Promise.all([
    admin.from("profiles").select("name").eq("id", userId).maybeSingle(),
    admin.from("drivers").select("vehicle,location").eq("user_id", userId).maybeSingle(),
  ]);
  return { name: profile.data?.name, vehicle: driver.data?.vehicle, location: driver.data?.location };
}

/** Étape franchie (accepté, arrivé, parti, arrêt, fini) : l'île du client suit. Ne bloque jamais la course. */
export async function syncRiderIsland(admin, rideId, action) {
  try {
    const { data: ride } = await admin.from("rides").select("id,rider_id,driver_id,status,pin,pickup,dropoff,route,fare,arrived_at,live_route,is_test").eq("id", rideId).maybeSingle();
    if (!ride || ride.is_test) return;
    if (!ride.driver_id || !RIDER_ISLAND_STATUSES.includes(ride.status)) {
      if (ride.status !== "queued") await endRideOfferLiveActivities(admin, ride.id, ride.rider_id);
      return;
    }
    const driver = await driverOf(admin, ride.driver_id);
    const values = riderIslandValues(ride, driver, etaSeconds(ride, driver.location));
    const news = ["accept", "arrive"].includes(action);
    const alert = news ? { title: values.title, body: [values.sub, values.plate].filter(Boolean).join(" · "), sound: "default" } : null;
    await pushRiderIsland(admin, ride, values, { open: news, alert });
  } catch (error) {
    console.error("Île du client", error?.message || error);
  }
}

/** Position du chauffeur : rend la mémoire à garder avec elle, et met l'île à jour quand la minute change. */
export async function followRiderIsland(admin, rideId, driverId, location, told, before, now = Date.now()) {
  const memory = before?.ride === rideId ? before : { ride: rideId, text: "", at: 0 };
  if (now - memory.at < QUIET_MS) return memory;
  try {
    const { data: ride } = await admin.from("rides").select("id,rider_id,status,pin,dropoff,pickup,route,fare,arrived_at,live_route,is_test").eq("id", rideId).maybeSingle();
    if (!ride || ride.is_test || ride.status === "arrived") return { ...memory, at: now };
    const eta = etaSeconds(ride, location, told, now);
    const text = `${ride.status}${riderIslandValues(ride, {}, eta, now)?.short || ""}`;
    if (text === memory.text) return { ...memory, at: now };
    await pushRiderIsland(admin, ride, riderIslandValues(ride, await driverOf(admin, driverId), eta, now));
    return { ride: rideId, text, at: now };
  } catch (error) {
    console.error("Île du client, temps restant", error?.message || error);
    return { ...memory, at: now };
  }
}

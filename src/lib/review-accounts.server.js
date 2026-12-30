import { REVIEW_DRIVER, REVIEW_ORDER, REVIEW_RIDER, reviewStep } from "./review-accounts";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const RUNNING = ["accepted", "arrived", "in_progress"];

/** Course du client de démonstration : elle avance toute seule, comme avec un vrai chauffeur. */
export async function advanceReviewRide(admin, ride, now = Date.now()) {
  if (!ride?.is_test || ride.rider_id !== REVIEW_RIDER || !ride.route?.review) return ride;
  let current = ride;
  const wanted = REVIEW_ORDER.indexOf(reviewStep(ride.created_at, now));
  for (let i = REVIEW_ORDER.indexOf(ride.status) + 1; i > 0 && i <= wanted; i++) {
    const status = REVIEW_ORDER[i], at = new Date(now).toISOString();
    const rows = required(await admin.from("rides").update({
      status, ...(status === "accepted" ? { driver_id: REVIEW_DRIVER, accepted_at: at } : status === "arrived" ? { arrived_at: at } : status === "completed" ? { completed_at: at } : {}),
    }).eq("id", ride.id).eq("status", current.status).select("*"));
    if (!rows.length) return required(await admin.from("rides").select("*").eq("id", ride.id).single());
    current = rows[0];
  }
  return current;
}

/** Commande du client de démonstration : jamais proposée à un vrai chauffeur, jamais encaissée. */
export async function createReviewRide(admin, { vehicleType, pickup, dropoff, route, fare }) {
  required(await admin.from("rides").update({ status: "cancelled" }).eq("rider_id", REVIEW_RIDER).eq("is_test", true).in("status", ["searching", ...RUNNING]));
  return required(await admin.from("rides").insert({
    rider_id: REVIEW_RIDER, vehicle_type: vehicleType, pickup, dropoff, route: { ...route, review: true }, fare: { ...fare, pickupWaitingEnabled: false },
    pin: "0000", payment: { method: "cash" }, is_test: true,
  }).select("*").single());
}

/** Chauffeur de démonstration en ligne : une course fictive lui est proposée là où il se trouve, une minute après la précédente. */
export async function offerReviewRide(admin, { estimates, offerSeconds }, now = Date.now()) {
  const driver = required(await admin.from("drivers").select("is_online,location").eq("user_id", REVIEW_DRIVER).single());
  if (!driver.is_online || !Number.isFinite(driver.location?.lat) || !Number.isFinite(driver.location?.lng)) return;
  const last = required(await admin.from("rides").select("id,status,created_at,completed_at").eq("is_test", true)
    .or(`driver_id.eq.${REVIEW_DRIVER},offer_driver_id.eq.${REVIEW_DRIVER}`).order("created_at", { ascending: false }).limit(1))[0];
  if (last && (RUNNING.includes(last.status) || now - Date.parse(last.completed_at || last.created_at) < 60000)) return;
  const { lat, lng } = driver.location;
  // Le départ est juste à côté : le testeur peut toucher « Je suis arrivé » sans se déplacer.
  const pickup = { lat: lat + 0.0002, lng, address: "Départ de démonstration" }, dropoff = { lat: lat + 0.012, lng: lng + 0.016, address: "Arrivée de démonstration" };
  const quote = await estimates(admin, pickup, dropoff);
  required(await admin.from("rides").insert({
    rider_id: REVIEW_RIDER, vehicle_type: "economy", pickup, dropoff, route: quote.route, fare: quote.estimates.economy, pin: "0000", payment: { method: "cash" }, is_test: true,
    dispatch_phase: "nearest", offer_driver_id: REVIEW_DRIVER, offer_expires_at: new Date(now + offerSeconds * 1000).toISOString(),
  }));
}

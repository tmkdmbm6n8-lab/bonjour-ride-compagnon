import { hasPaidDriverGold, loadDriverGold } from "./driver-gold.server";
import { waiveGoldCommission } from "./driver-gold-fare";
import { favoriteDriverId } from "./private-clients.server";

/** Share the commission decision between the offer and the accepted fare. */
export async function fareForDriver(db, ride, driverId) {
  if (ride.is_test) return ride.fare;

  // Drivers picked by the admin pay no commission on any ride. Never shown in the apps.
  if ((await loadDriverGold(db, driverId)).included) return waiveGoldCommission(ride.fare, true);

  const ownPrivateClient = (await favoriteDriverId(db, ride.rider_id)) === driverId;

  if (await hasPaidDriverGold(db, driverId)) {
    return waiveGoldCommission(ride.fare, ownPrivateClient);
  }
  return ride.fare;
}

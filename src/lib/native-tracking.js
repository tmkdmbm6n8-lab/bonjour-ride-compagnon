// Position GPS native du chauffeur (iOS) : continue d'envoyer sa position quand l'app est en arrière-plan.
import { Capacitor, registerPlugin } from "@capacitor/core";

const Tracking = registerPlugin("StrasDriveTracking");

export function nativeTrackingAvailable() {
  try {
    return Boolean(Capacitor.isNativePlatform?.() && Capacitor.isPluginAvailable?.("StrasDriveTracking"));
  } catch {
    return false;
  }
}

/**
 * Démarre le suivi natif. Chaque position est transmise à `onFix` au même format que navigator.geolocation.
 * Renvoie une fonction d'arrêt.
 */
export async function watchNativeLocation(onFix) {
  const handle = await Tracking.addListener("location", (fix) => {
    onFix({
      coords: {
        latitude: fix.lat,
        longitude: fix.lng,
        heading: fix.heading ?? null,
        speed: fix.speed ?? null,
        accuracy: fix.accuracy ?? null,
      },
      timestamp: fix.timestamp || Date.now(),
    });
  });
  try {
    await Tracking.start();
  } catch (error) {
    await handle.remove().catch(() => {});
    throw error;
  }
  return async () => {
    await handle.remove().catch(() => {});
    await Tracking.stop().catch(() => {});
  };
}

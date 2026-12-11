import { Capacitor } from "@capacitor/core";
import type { PositionOptions } from "@capacitor/geolocation";

const options: PositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 0,
  timeout: 10000,
};

/** The explicit pickup button uses the OS location service in a compatible mobile shell. */
export async function locatePickup(): Promise<{ lat: number; lng: number }> {
  let coordinates: { latitude: number; longitude: number } | undefined;
  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Geolocation")) {
    const { Geolocation } = await import("@capacitor/geolocation");
    try {
      coordinates = (await Geolocation.getCurrentPosition(options)).coords;
    } catch (error) {
      // The unresolvable Play Services failure can happen on Android without GMS.
      // Permission refusals and timeouts must never start another acquisition.
      if ((error as { code?: string } | null)?.code !== "OS-PLUG-GLOC-0015") throw error;
    }
  }
  if (!coordinates) {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      throw new Error("La localisation n’est pas disponible sur cet appareil");
    }
    const position = await new Promise<GeolocationPosition>((resolve, reject) =>
      navigator.geolocation.getCurrentPosition(resolve, reject, options),
    );
    coordinates = position.coords;
  }
  const { latitude: lat, longitude: lng } = coordinates;
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lng) || Math.abs(lng) > 180) {
    throw new Error("Position GPS invalide");
  }
  return { lat, lng };
}

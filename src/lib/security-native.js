import { Capacitor, registerPlugin } from "@capacitor/core";

export async function nativeSecuritySignals() {
  if (!Capacitor.isPluginAvailable("StrasDriveSecurity")) return null;
  try {
    return await registerPlugin("StrasDriveSecurity").checkDeviceIntegrity();
  } catch {
    return null;
  }
}

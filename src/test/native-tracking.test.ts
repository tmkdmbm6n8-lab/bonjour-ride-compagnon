import { beforeEach, describe, expect, it, vi } from "vitest";
import { nativeTrackingAvailable, watchNativeLocation } from "@/lib/native-tracking";

const mocks = vi.hoisted(() => ({
  native: vi.fn(), available: vi.fn(), register: vi.fn(),
  listen: vi.fn(), start: vi.fn(), stop: vi.fn(), remove: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: mocks.native, isPluginAvailable: mocks.available },
  registerPlugin: mocks.register,
}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.native.mockReturnValue(true);
  mocks.available.mockReturnValue(true);
  mocks.register.mockReturnValue({ addListener: mocks.listen, start: mocks.start, stop: mocks.stop });
  mocks.listen.mockResolvedValue({ remove: mocks.remove });
});
describe("adaptateur GPS natif", () => {
  it("laisse le navigateur prendre le relais sans plugin", async () => {
    mocks.available.mockReturnValue(false);
    expect(nativeTrackingAvailable()).toBe(false);
    await expect(watchNativeLocation(vi.fn())).rejects.toThrow("Suivi natif indisponible");
    expect(mocks.register).not.toHaveBeenCalled();
  });
  it("convertit les coordonnées et arrête les événements après fermeture", async () => {
    const receive = vi.fn();
    const stop = await watchNativeLocation(receive);
    const event = mocks.listen.mock.calls[0]![1];
    event({ lat: 48.58, lng: 7.75, heading: 90, speed: 5, accuracy: 10, timestamp: 1234 });
    expect(receive).toHaveBeenCalledWith({ coords: { latitude: 48.58, longitude: 7.75, heading: 90, speed: 5, accuracy: 10 }, timestamp: 1234 });
    await stop();
    event({ lat: 48.59, lng: 7.76 });
    expect(receive).toHaveBeenCalledTimes(1);
    expect(mocks.remove).toHaveBeenCalledTimes(1);
    expect(mocks.stop).toHaveBeenCalledTimes(1);
  });
  it("retire l'écouteur si le démarrage natif échoue", async () => {
    mocks.start.mockRejectedValue(new Error("permission"));
    await expect(watchNativeLocation(vi.fn())).rejects.toThrow("permission");
    expect(mocks.remove).toHaveBeenCalledTimes(1);
  });
});
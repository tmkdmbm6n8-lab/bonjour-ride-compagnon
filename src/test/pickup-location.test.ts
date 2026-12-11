import { afterEach, expect, it, vi } from "vitest";
import { locatePickup } from "@/lib/pickup-location";

const state = vi.hoisted(() => ({
  native: false,
  available: false,
  getCurrentPosition: vi.fn(),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => state.native, isPluginAvailable: () => state.available },
}));
vi.mock("@capacitor/geolocation", () => ({ Geolocation: { getCurrentPosition: state.getCurrentPosition } }));

const coordinates = { latitude: 48.58, longitude: 7.74 };
afterEach(() => {
  vi.unstubAllGlobals();
  state.native = false;
  state.available = false;
  state.getCurrentPosition.mockReset();
});

it("uses the native plugin with the original options and without asking the WebView", async () => {
  state.native = true;
  state.available = true;
  state.getCurrentPosition.mockResolvedValue({ coords: coordinates });
  const browser = vi.fn();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: browser } });

  await expect(locatePickup()).resolves.toEqual({ lat: 48.58, lng: 7.74 });
  expect(state.getCurrentPosition).toHaveBeenCalledWith({ enableHighAccuracy: true, maximumAge: 0, timeout: 10000 });
  expect(browser).not.toHaveBeenCalled();
});

it.each([false, true])("uses browser geolocation when the plugin is absent (native=%s)", async (native) => {
  state.native = native;
  const browser = vi.fn((resolve) => resolve({ coords: coordinates }));
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: browser } });

  await expect(locatePickup()).resolves.toEqual({ lat: 48.58, lng: 7.74 });
  expect(browser).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), {
    enableHighAccuracy: true, maximumAge: 0, timeout: 10000,
  });
  expect(state.getCurrentPosition).not.toHaveBeenCalled();
});

it("does not bypass native permission denial", async () => {
  state.native = true;
  state.available = true;
  const denied = new Error("Permission denied");
  state.getCurrentPosition.mockRejectedValue(denied);
  const browser = vi.fn();
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: browser } });

  await expect(locatePickup()).rejects.toBe(denied);
  expect(browser).not.toHaveBeenCalled();
});

it("retains the WebView acquisition when Google Play Services cannot be used", async () => {
  state.native = true;
  state.available = true;
  state.getCurrentPosition.mockRejectedValue({ code: "OS-PLUG-GLOC-0015" });
  const browser = vi.fn((resolve) => resolve({ coords: coordinates }));
  vi.stubGlobal("navigator", { geolocation: { getCurrentPosition: browser } });

  await expect(locatePickup()).resolves.toEqual({ lat: 48.58, lng: 7.74 });
  expect(browser).toHaveBeenCalledTimes(1);
});

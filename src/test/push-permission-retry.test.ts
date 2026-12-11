import { afterEach, expect, it, vi } from "vitest";

const mocked = vi.hoisted(() => ({
  createChannel: vi.fn().mockResolvedValue(undefined),
  checkPermissions: vi.fn(),
  addListener: vi.fn(),
  register: vi.fn(),
  apiFetch: vi.fn(),
}));
vi.mock("@capacitor/push-notifications", () => ({ PushNotifications: mocked }));
vi.mock("@/lib/archive-fetch", () => ({ apiFetch: mocked.apiFetch }));
vi.mock("@/lib/live-refresh", () => ({ publishRefresh: vi.fn() }));
vi.mock("@/lib/live-activity-native", () => ({
  clearNativeOfferTokens: vi.fn(),
  configureNativeOfferTokens: vi.fn(),
  stopLiveActivity: vi.fn(),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  vi.resetModules();
  localStorage.clear();
});
const useAndroidShell = () =>
  vi.stubGlobal("Capacitor", { isNativePlatform: () => true, getPlatform: () => "android" });

it("registers exactly one set of listeners across denial, retry and repeated calls", async () => {
  useAndroidShell();
  mocked.checkPermissions.mockResolvedValueOnce({ receive: "denied" }).mockResolvedValue({ receive: "granted" });
  const remove = vi.fn().mockResolvedValue(undefined);
  mocked.addListener.mockResolvedValue({ remove });
  const push = await import("@/lib/native-push");
  await push.registerDriverPush();
  expect(mocked.addListener).not.toHaveBeenCalled();
  await Promise.all([push.registerDriverPush(), push.registerDriverPush()]);
  expect(mocked.addListener).toHaveBeenCalledTimes(4);
  expect(mocked.register).toHaveBeenCalledTimes(1);
  const callback = mocked.addListener.mock.calls.find(([event]) => event === "registration")?.[1];

  await push.unregisterDriverPush();
  await callback({ value: "obsolete-mocked-device-token" });
  expect(remove).toHaveBeenCalledTimes(4);
  expect(mocked.apiFetch).not.toHaveBeenCalled();
});

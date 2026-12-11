import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useGeolocation } from "@/hooks/useGeolocation";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("starts no acquisition when the native dashboard uses the controller's position", () => {
  const watchPosition = vi.fn().mockReturnValue(7);
  const geolocation = { watchPosition, getCurrentPosition: vi.fn(), clearWatch: vi.fn() };
  vi.stubGlobal("navigator", { geolocation });

  const hook = renderHook(({ enabled }) => useGeolocation({ enabled, watch: true }), { initialProps: { enabled: false } });
  expect(watchPosition).not.toHaveBeenCalled();
  expect(geolocation.getCurrentPosition).not.toHaveBeenCalled();

  hook.rerender({ enabled: true });
  expect(watchPosition).toHaveBeenCalledTimes(1);

  hook.rerender({ enabled: false });
  expect(geolocation.clearWatch).toHaveBeenCalledExactlyOnceWith(7);
  const staleSuccess = watchPosition.mock.calls[0][0];
  act(() => staleSuccess({ coords: { latitude: 48.58, longitude: 7.74 }, timestamp: 1000 }));
  expect(hook.result.current.position).toBeNull();
});

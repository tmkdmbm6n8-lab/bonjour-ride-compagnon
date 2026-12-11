import { afterEach, expect, it, vi } from "vitest";
import { clearChatMedia, loadChatMedia, whenChatMessageReady } from "@/lib/chat-media-cache";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/archive-fetch", () => ({ apiFetch }));

const signedUrl = "https://files.invalid/test";
const message = { id: "message", type: "audio" };
afterEach(() => {
  clearChatMedia();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("shares one download and releases the private media on session exit", async () => {
  apiFetch.mockResolvedValue({ ok: true, json: async () => ({ url: signedUrl }) });
  const fetcher = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["test"]) });
  vi.stubGlobal("fetch", fetcher);
  const createObjectURL = vi.fn().mockReturnValue("blob:test");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });

  await expect(Promise.all([loadChatMedia("ride", message), loadChatMedia("ride", message)]))
    .resolves.toEqual(["blob:test", "blob:test"]);
  expect(fetcher).toHaveBeenCalledTimes(1);

  clearChatMedia();
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:test");
  await loadChatMedia("ride", message);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it("drops a queued notification and avoids downloading after the session closes", async () => {
  let finish!: (value: unknown) => void;
  apiFetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);

  const pendingNotification = whenChatMessageReady("ride", message);
  clearChatMedia();
  finish({ ok: true, json: async () => ({ url: signedUrl }) });

  await expect(pendingNotification).resolves.toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

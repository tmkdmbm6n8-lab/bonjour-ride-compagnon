import { describe, expect, it } from "vitest";
import { checkDriverFix } from "@/lib/security.server";

const now = Date.now();
const last = { lat: 48.58, lng: 7.75, observedAt: new Date(now - 1000).toISOString() };

describe("position du chauffeur", () => {
  it("accepte les positions reçues d'un coup après une coupure", () => {
    expect(checkDriverFix(last, { lat: 48.5827, lng: 7.75 }, now).ok).toBe(true);
  });
  it("refuse toujours un vrai saut", () => {
    expect(checkDriverFix(last, { lat: 48.6, lng: 7.75 }, now).ok).toBe(false);
  });
});

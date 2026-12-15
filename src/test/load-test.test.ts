import { describe, expect, it } from "vitest";
import { isLoadTestEmail, sameWorld, loadTestBlocked, LOAD_TEST_CARD_PAYMENT } from "@/lib/load-test";
import { osrmRouteBetween } from "@/lib/load-test.server";

const real = { user_id: "real-1" };
const fake = { user_id: "test-1", load_test: true };

describe("load-test isolation", () => {
  it("recognises only the test e-mail domain", () => {
    expect(isLoadTestEmail("client001@test.strasdrive.fr")).toBe(true);
    expect(isLoadTestEmail("Chauffeur150@TEST.strasdrive.fr")).toBe(true);
    expect(isLoadTestEmail("world.poker74@gmail.com")).toBe(false);
    expect(isLoadTestEmail("someone@strasdrive.fr")).toBe(false);
    expect(isLoadTestEmail(undefined)).toBe(false);
  });

  it("offers a load-test ride only to load-test drivers", () => {
    expect(sameWorld(true, [real, fake])).toEqual([fake]);
  });

  it("never offers a real ride to a load-test driver", () => {
    expect(sameWorld(false, [real, fake])).toEqual([real]);
    expect(sameWorld(undefined, [real, fake])).toEqual([real]);
  });

  it("keeps load-test accounts away from the bank and from advance reservations", () => {
    expect(loadTestBlocked("/api/rider/cards/setup", "POST")).toBeTruthy();
    expect(loadTestBlocked("/api/wallet/checkout", "POST")).toBeTruthy();
    expect(loadTestBlocked("/api/rides/card-checkout", "POST")).toBeTruthy();
    expect(loadTestBlocked("/api/riders/me/scheduled-requests", "POST")).toBeTruthy();
    expect(loadTestBlocked("/api/drivers/me/advance-reservations/accept", "POST")).toBeTruthy();
    expect(loadTestBlocked("/api/rider/cards", "GET")).toBeNull();
    expect(loadTestBlocked("/api/rides", "POST")).toBeNull();
  });

  it("simulates the card without any bank reference", () => {
    expect(LOAD_TEST_CARD_PAYMENT.method).toBe("card");
    expect(LOAD_TEST_CARD_PAYMENT).not.toHaveProperty("intent_id");
    expect(LOAD_TEST_CARD_PAYMENT).not.toHaveProperty("stripeSessionId");
  });

  it("routes through OpenStreetMap, never Mapbox, and falls back to an estimate", async () => {
    const a = { lat: 48.58, lng: 7.75 };
    const b = { lat: 48.6, lng: 7.78 };
    const urls: string[] = [];
    const ok = async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ routes: [{ distance: 3200, duration: 540, geometry: { coordinates: [[7.75, 48.58], [7.78, 48.6]] } }] }));
    };
    const route = await osrmRouteBetween(a, b, undefined, ok as unknown as typeof fetch);
    expect(route.source).toBe("osrm");
    expect(route.distanceMeters).toBe(3200);
    expect(urls[0]).toContain("router.project-osrm.org");
    expect(urls[0]).not.toContain("mapbox");
    const down = async () => new Response("busy", { status: 429 });
    const fallback = await osrmRouteBetween(a, b, undefined, down as unknown as typeof fetch);
    expect(fallback.approximate).toBe(true);
    expect(fallback.geometry).toBeNull();
  });
});

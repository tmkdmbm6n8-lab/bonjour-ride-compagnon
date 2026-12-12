// @ts-nocheck
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { geoSearch, mapboxGeocodingPaused, resetGeocodingCooldown } from "@/lib/vtc-geocoding.server.js";

beforeEach(() => {
  vi.stubEnv("MAPBOX_SERVER_TOKEN", "pk.test-public-token");
  resetGeocodingCooldown();
});
afterEach(() => vi.unstubAllEnvs());
const result = {
  geometry: { coordinates: [7.73, 48.58] },
  properties: { name: "Place de la Gare", full_address: "Place de la Gare, Strasbourg", feature_type: "street" },
};
const mb = (features) => Response.json({ type: "FeatureCollection", features });
const banFeature = {
  geometry: { coordinates: [7.7356, 48.5844] },
  properties: { label: "Place de la Gare 67000 Strasbourg", name: "Place de la Gare", type: "street" },
};
const photonFeature = {
  geometry: { coordinates: [7.8073, 48.5749] },
  properties: { name: "Kehl Bahnhof", street: "Hauptstraße", postcode: "77694", city: "Kehl", osm_value: "station" },
};

/** Mapbox answers `google`, the backups answer with one feature each. */
function fakeNetwork(google: () => Response) {
  return vi.fn(async (url: string) => {
    if (url.includes("api.mapbox.com")) return google();
    if (url.includes("data.geopf.fr")) return Response.json({ features: [banFeature] });
    if (url.includes("photon.komoot.io")) return Response.json({ features: [photonFeature] });
    throw new Error("unexpected " + url);
  });
}

describe("recherche d’adresses", () => {
  it("utilise Mapbox Geocoding v6 en premier avec le jeton public", async () => {
    const fetcher = fakeNetwork(() => mb([result]));
    const out = await geoSearch(new URLSearchParams({ q: "gare" }), fetcher);
    const [url] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("api.mapbox.com/search/geocode/v6/forward");
    expect(url).toContain("access_token=pk.test-public-token");
    expect(url).toContain("country=fr");
    expect(out.provider).toBe("mapbox");
    expect(out.results[0]).toMatchObject({ address: "Place de la Gare, Strasbourg", lat: 48.58, lng: 7.73 });
  });
  it("convertit les coordonnées GPS en adresse", async () => {
    const fetcher = fakeNetwork(() => mb([result]));
    await geoSearch(new URLSearchParams({ reverse: "1", lat: "48.58", lng: "7.73" }), fetcher);
    expect(fetcher.mock.calls[0][0]).toContain("geocode/v6/reverse?");
    expect(fetcher.mock.calls[0][0]).toContain("longitude=7.73&latitude=48.58");
  });
  it("trouve les lieux inconnus de Mapbox (aéroport, hôtel) dans les bases gratuites", async () => {
    const fetcher = fakeNetwork(() => mb([]));
    const out = await geoSearch(new URLSearchParams({ q: "aeroport" }), fetcher);
    expect(out.results.length).toBe(2);
    expect(mapboxGeocodingPaused()).toBe(false);
  });
  it("écarte les résultats Mapbox hors de la zone de Strasbourg", async () => {
    const far = { geometry: { coordinates: [8.4, 48.8] }, properties: { name: "Kleine Str.", full_address: "Kleine Str., Hügelsheim" } };
    const fetcher = fakeNetwork(() => mb([far]));
    const out = await geoSearch(new URLSearchParams({ q: "place kl" }), fetcher);
    expect(out.results.map((r) => r.address)).not.toContain("Kleine Str., Hügelsheim");
  });
  it("bascule sur les secours quand le quota Mapbox est épuisé (429)", async () => {
    const fetcher = fakeNetwork(() => new Response("Rate limit exceeded", { status: 429 }));
    const out = await geoSearch(new URLSearchParams({ q: "gare" }), fetcher);
    expect(out.backup).toBe(true);
    expect(out.results.map((r) => r.address)).toEqual([
      "Place de la Gare 67000 Strasbourg",
      "Kehl Bahnhof, Hauptstraße, 77694 Kehl",
    ]);
    expect(mapboxGeocodingPaused()).toBe(true);
  });
  it("n’appelle plus Mapbox pendant la pause après un quota épuisé", async () => {
    const fetcher = fakeNetwork(() => new Response("", { status: 429 }));
    await geoSearch(new URLSearchParams({ q: "gare" }), fetcher);
    fetcher.mockClear();
    await geoSearch(new URLSearchParams({ q: "gare centrale" }), fetcher);
    expect(fetcher.mock.calls.some(([u]) => String(u).includes("api.mapbox.com"))).toBe(false);
  });
  it("bascule aussi sur OVER_QUERY_LIMIT et les erreurs Mapbox", async () => {
    for (const status of [401, 500]) {
      resetGeocodingCooldown();
      const fetcher = fakeNetwork(() => new Response("", { status }));
      const out = await geoSearch(new URLSearchParams({ q: "gare" }), fetcher);
      expect(out.backup).toBe(true);
      expect(out.results.length).toBe(2);
    }
  });
  it("utilise le secours si Mapbox n’est pas configuré", async () => {
    vi.stubEnv("MAPBOX_SERVER_TOKEN", "");
    vi.stubEnv("VITE_MAPBOX_ACCESS_TOKEN", "");
    const out = await geoSearch(new URLSearchParams({ q: "gare" }), fakeNetwork(() => Response.json({})));
    expect(out.backup).toBe(true);
  });
  it("garde un seul résultat en recherche inverse", async () => {
    const fetcher = fakeNetwork(() => new Response("", { status: 429 }));
    const out = await geoSearch(new URLSearchParams({ reverse: "1", lat: "48.58", lng: "7.73" }), fetcher);
    expect(out.results).toHaveLength(1);
  });
  it("signale une erreur si Mapbox et tous les secours sont indisponibles", async () => {
    const fetcher = vi.fn(async () => new Response("", { status: 503 }));
    await expect(geoSearch(new URLSearchParams({ q: "gare" }), fetcher)).rejects.toThrow(/indisponible/);
  });
  it("refuse un jeton secret sk. côté serveur", async () => {
    vi.stubEnv("MAPBOX_SERVER_TOKEN", "sk.secret");
    vi.stubEnv("VITE_MAPBOX_ACCESS_TOKEN", "");
    const fetcher = fakeNetwork(() => mb([result]));
    const out = await geoSearch(new URLSearchParams({ q: "gare" }), fetcher);
    expect(out.backup).toBe(true);
    expect(fetcher.mock.calls.some(([u]) => String(u).includes("sk.secret"))).toBe(false);
  });
  it("accepte l’ancien réglage google comme Mapbox", async () => {
    const out = await geoSearch(new URLSearchParams({ q: "gare" }), fakeNetwork(() => mb([result])), "google");
    expect(out.provider).toBe("mapbox");
  });
  it("valide les coordonnées avant tout appel", async () => {
    const fetcher = vi.fn();
    await expect(
      geoSearch(new URLSearchParams({ reverse: "1", lat: "91", lng: "7" }), fetcher),
    ).rejects.toThrow(/Latitude/);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

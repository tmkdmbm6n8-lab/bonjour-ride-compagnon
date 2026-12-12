// @ts-nocheck
import { describe, expect, it } from "vitest";
import { directionsUrl, routeFromMapbox, matrixUrl, matrixFromMapbox, placesFromMapbox, isTrafficSource, mapboxServerToken } from "@/lib/vtc-mapbox.js";

const A = { lat: 48.5734, lng: 7.7521 }, B = { lat: 48.5844, lng: 7.7356 };

describe("Mapbox Directions avec trafic", () => {
  it("demande le profil driving-traffic en GeoJSON complet", () => {
    const u = directionsUrl(A, B, "pk.x");
    expect(u).toContain("/directions/v5/mapbox/driving-traffic/7.752100,48.573400;7.735600,48.584400?");
    expect(u).toContain("geometries=geojson");
    expect(u).toContain("overview=full");
  });
  it("garde distance, durée et tracé du même itinéraire et calcule le retard trafic", () => {
    const r = routeFromMapbox({ code: "Ok", routes: [{ distance: 6700, duration: 890, duration_typical: 836, geometry: { coordinates: [[7.75, 48.57], [7.73, 48.58]] } }] });
    expect(r).toMatchObject({ distanceMeters: 6700, durationSeconds: 890, trafficDelaySeconds: 54, source: "mapbox", traffic: true, approximate: false });
  });
  it("refuse une réponse sans itinéraire", () => {
    expect(routeFromMapbox({ code: "NoRoute", routes: [] })).toBeNull();
    expect(routeFromMapbox({ code: "Ok", routes: [{ duration: 5, geometry: { coordinates: [[7, 48]] } }] })).toBeNull();
  });
  it("les trajets Mapbox restent éligibles aux courses enchaînées", () => {
    expect(isTrafficSource("mapbox")).toBe(true);
    expect(isTrafficSource("estimate")).toBe(false);
  });
});

describe("Mapbox Matrix", () => {
  it("sépare sources et destinations", () => {
    const u = matrixUrl([A], [B, A], "pk.x");
    expect(u).toContain("sources=0&destinations=1%3B2");
    expect(u).toContain("annotations=duration%2Cdistance");
  });
  it("limite à 10 points", () => {
    expect(() => matrixUrl(Array(6).fill(A), Array(5).fill(B), "pk.x")).toThrow();
  });
  it("lit durées et distances", () => {
    expect(matrixFromMapbox({ code: "Ok", durations: [[120, null]], distances: [[900, null]] })).toEqual([[{ durationSeconds: 120, distanceMeters: 900 }, null]]);
  });
});

describe("jeton serveur", () => {
  it("n’accepte qu’un jeton public pk.", () => {
    expect(mapboxServerToken({ MAPBOX_SERVER_TOKEN: "pk.a" })).toBe("pk.a");
    expect(mapboxServerToken({ MAPBOX_SERVER_TOKEN: "sk.a" })).toBe("");
  });
  it("lit les adresses Geocoding v6", () => {
    expect(placesFromMapbox({ features: [{ geometry: { coordinates: [7.7, 48.5] }, properties: { name: "Gare", full_address: "Gare, Strasbourg", feature_type: "poi" } }] })[0]).toEqual({ name: "Gare", address: "Gare, Strasbourg", lat: 48.5, lng: 7.7, type: "poi" });
  });
});

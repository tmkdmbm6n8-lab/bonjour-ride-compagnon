// @ts-nocheck
import { describe, expect, it } from "vitest";
import { guidanceAt, locate, prepareRoute, spoken } from "@/lib/web-guidance";
import { directionsUrl, routeFromMapbox } from "@/lib/vtc-mapbox.js";

// 1 km vers l'est, demi-tour, retour par l'autre sens à 15 m.
const line = [[7.7, 48.58], [7.7068, 48.58], [7.7136, 48.58], [7.7136, 48.57987], [7.7, 48.57987]];
const route = { geometry: line, durationSeconds: 200, limits: [[0, 50], [2, 30]], steps: [
  { type: "depart", instruction: "Partez", location: line[0] },
  { type: "turn", modifier: "uturn", name: "Route des Romains", location: line[2] },
  { type: "arrive", location: line[4] }] };
describe("guidage du site", () => {
  const ready = prepareRoute(route);
  it("donne la prochaine manœuvre, sa distance et la limitation", () => {
    const g = guidanceAt(ready, locate(ready, { lat: 48.58, lng: 7.7068 }));
    expect(g.next).toMatchObject({ icon: "uturn", street: "Route des Romains", distance: "500 m" });
    expect(g.limit).toBe(50); expect(g.meters).toBeGreaterThan(1400);
  });
  it("choisit le bon sens d'une avenue, puis annonce l'arrivée", () => {
    const back = locate(ready, { lat: 48.57993, lng: 7.7068, heading: 270, speed: 10 });
    expect(back.index).toBe(3);
    const g = guidanceAt(ready, back);
    expect(g.next.arrive).toBe(true); expect(g.limit).toBe(30);
    expect(locate(ready, { lat: 48.57993, lng: 7.7068, heading: 90, speed: 10 }).index).toBeLessThan(2);
  });
  it("se tait loin du trajet, sans trajet ou sans manœuvres", () => {
    expect(guidanceAt(ready, locate(ready, { lat: 48.6, lng: 7.7 }))).toBeNull();
    expect(prepareRoute(null)).toBeNull();
    const bare = prepareRoute({ geometry: line });
    expect(guidanceAt(bare, locate(bare, { lat: 48.58, lng: 7.7 }))).toMatchObject({ next: null, limit: 0 });
  });
  it("arrondit les distances", () => { expect([spoken(43), spoken(262), spoken(1240)]).toEqual(["40 m", "250 m", "1,2 km"]); });
  it("ajoute les limitations sans rien retirer aux manœuvres", () => {
    expect(directionsUrl({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "pk.x", { steps: true })).toContain("annotations=maxspeed");
    expect(directionsUrl({ lat: 1, lng: 1 }, { lat: 2, lng: 2 }, "pk.x")).not.toContain("annotations");
    const r = routeFromMapbox({ code: "Ok", routes: [{ distance: 1, duration: 2, geometry: { coordinates: line }, legs: [{ annotation: { maxspeed: [{ speed: 50, unit: "km/h" }, { speed: 50, unit: "km/h" }, { unknown: true }, { speed: 30, unit: "km/h" }] }, steps: [{ name: "Rue A", maneuver: { type: "turn", modifier: "left", instruction: "Tournez", location: line[1] } }] }] }] });
    expect(r.limits).toEqual([[0, 50], [2, 0], [3, 30]]);
    expect(r.steps[0]).toEqual({ instruction: "Tournez", modifier: "left", location: line[1], type: "turn", name: "Rue A" });
  });
  it("donne les voies à l'approche, seulement s'il y a un choix", () => {
    const build = (lanes) => routeFromMapbox({ code: "Ok", routes: [{ distance: 1, duration: 2, geometry: { coordinates: line }, legs: [{ steps: [{ maneuver: { type: "turn", modifier: "right", instruction: "Tournez", location: line[2] }, intersections: [{ lanes }] }] }] }] });
    const r = build([{ valid: false, active: false, indications: ["straight"] }, { valid: true, active: true, valid_indication: "right", indications: ["straight", "right"] }]);
    expect(r.steps[0].lanes).toEqual([{ ways: ["straight"], on: false }, { ways: ["straight", "right"], on: true, go: "right" }]);
    const p = prepareRoute(r);
    expect(guidanceAt(p, locate(p, { lat: 48.58, lng: 7.7068 })).next.lanes).toEqual([]);
    expect(guidanceAt(p, locate(p, { lat: 48.58, lng: 7.71 })).next.lanes).toHaveLength(2);
    expect(build([{ valid: true, active: true, indications: ["left"] }]).steps[0].lanes).toBeUndefined();
  });
});

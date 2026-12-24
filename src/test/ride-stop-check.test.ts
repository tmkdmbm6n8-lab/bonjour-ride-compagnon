// @ts-nocheck
import { beforeEach, describe, expect, it, vi } from "vitest";
const push = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/vtc-push.server", () => ({ pushUsers: push }));
vi.mock("@/lib/live-push.server", () => ({ publishLive: vi.fn(async () => {}) }));
vi.mock("@/lib/admin-notify.server", () => ({ notifyAdmins: vi.fn(async () => {}) }));
import { nextStill, stopDue } from "@/lib/ride-stop-check";
import { askAboutStop, checkStops, endStop } from "@/lib/ride-stop-check.server";

const T = Date.parse("2026-12-24T21:00:00Z"), MIN = 60000;
const home = { lat: 48.5941, lng: 7.6988 }, far = { lat: 48.5955, lng: 7.6988 }; // 155 m
const db = { rides: [], drivers: [], writes: 0, reads: 0 };
const admin = { from(table) {
  const f = []; let patch = null, one = false;
  const q = { select: () => q, order: () => q, limit: () => q, not: () => q, in: (k, v) => (f.push((r) => v.includes(r[k])), q),
    eq: (k, v) => (f.push((r) => (k === "fare" ? JSON.stringify(r.fare) === v : r[k] === v)), q),
    update: (p) => ((patch = p), q), maybeSingle: () => ((one = true), q),
    then: (ok, ko) => { const rows = db[table].filter((r) => f.every((t) => t(r)));
      if (patch) { db.writes++; rows.forEach((r) => Object.assign(r, structuredClone(patch))); } else db.reads++;
      const out = rows.map((r) => structuredClone(table === "drivers" ? { user_id: r.user_id, still: r.location?.still } : { ...r, stopCheck: r.fare.stopCheck }));
      return Promise.resolve({ data: one ? out[0] || null : out, error: null }).then(ok, ko); } };
  return q;
} };
const setup = (since) => {
  db.rides = [{ id: "r1", rider_id: "c", driver_id: "d", status: "in_progress", is_test: false, dropoff: { lat: 48.54, lng: 7.63 }, fare: { startedAt: new Date(T).toISOString() } }];
  db.drivers = [{ user_id: "d", location: { still: { ride: "r1", ...home, since } } }];
  db.writes = db.reads = 0;
};
beforeEach(() => { vi.useFakeTimers({ now: T + 6 * MIN }); push.mockClear(); });

describe("compteur d'arrêt", () => {
  const start = { ride: "r1", ...home, since: T };
  it("ne repart pas à zéro pour un ou deux sauts du GPS", () => {
    let s = nextStill(start, far, "r1", T + MIN);
    s = nextStill(s, far, "r1", T + MIN + 5000);
    expect(s.since).toBe(T);
    s = nextStill(s, home, "r1", T + MIN + 10000);
    expect(s).toEqual(start);
    // Un saut par minute ne s'additionne pas.
    for (let i = 2; i < 6; i++) s = nextStill(s, far, "r1", T + i * MIN + 1);
    expect(s.since).toBe(T);
  });
  it("repart quand la voiture roule vraiment, ou pour une autre course", () => {
    let s = start;
    for (let i = 0; i < 3; i++) s = nextStill(s, { ...far, lat: far.lat + i * 0.001 }, "r1", T + MIN + i * 5000);
    expect(s.since).toBe(T + MIN + 10000);
    expect(nextStill(start, home, "r2", T + MIN).since).toBe(T + MIN);
  });
  it("attend un instant si la voiture semble repartir", () => {
    const s = nextStill(start, far, "r1", T + 6 * MIN);
    expect(stopDue(s, T + 6 * MIN)).toBe(false);
    expect(stopDue(s, T + 7 * MIN + 1)).toBe(true);
  });
});

describe("vérification de chaque minute", () => {
  it("pose la question une seule fois, même si le téléphone n'envoie rien", async () => {
    setup(T);
    expect(await checkStops(admin)).toBe(1);
    expect(push).toHaveBeenCalledTimes(2);
    expect(db.rides[0].fare.stopChecks).toHaveLength(1);
    vi.setSystemTime(T + 9 * MIN);
    db.writes = db.reads = 0;
    expect(await checkStops(admin)).toBe(0);
    expect([db.reads, db.writes]).toEqual([2, 0]);
    // La position suivante du téléphone ne la repose pas et retient qu'elle est posée.
    expect(await askAboutStop(admin, "r1", db.drivers[0].location.still)).toBe(true);
    expect(push).toHaveBeenCalledTimes(2);
  });
  it("ne demande rien avant 5 minutes, sans course, ou près de l'arrivée", async () => {
    setup(T + 2 * MIN);
    expect(await checkStops(admin)).toBe(0);
    setup(T); db.rides[0].dropoff = home;
    expect(await checkStops(admin)).toBe(0);
    setup(T); db.rides[0].status = "completed";
    expect(await checkStops(admin)).toBe(0);
    expect(db.reads).toBe(1); expect(db.writes).toBe(0); expect(push).not.toHaveBeenCalled();
  });
  it("repose la question à un nouvel arrêt et garde les deux heures", async () => {
    setup(T); await checkStops(admin); await endStop(admin, "r1");
    expect(db.rides[0].fare.stopCheck.ended).toBe(true);
    db.drivers[0].location.still = { ride: "r1", ...far, since: T + 10 * MIN };
    vi.setSystemTime(T + 16 * MIN);
    expect(await checkStops(admin)).toBe(1);
    expect(db.rides[0].fare.stopChecks).toHaveLength(2);
  });
});

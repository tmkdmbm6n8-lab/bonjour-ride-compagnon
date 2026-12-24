import { beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/vtc-push.server", () => ({ pushUsers: push }));
import { canStart } from "@/lib/scheduled-rides";
import { stableId, startReservation, startedRides } from "@/lib/scheduled-rides.server";

const ID = "11111111-1111-4111-8111-111111111111", DRIVER = "d1", RIDER = "r1";
const NOW = Date.parse("2026-12-24T10:20:00Z");
const RIDE = stableId("ride", ID);
let tables: Record<string, any[]>;

/** Petite base en mémoire : seulement les filtres utilisés ici. */
function db() {
  return {
    from(table: string) {
      const tests: ((row: any) => boolean)[] = [];
      let one = false, remove = false;
      const q: any = {
        select: () => q, limit: () => q, order: () => q,
        delete: () => ((remove = true), q),
        eq: (k: string, v: any) => (tests.push((r) => r[k] === v), q),
        neq: (k: string, v: any) => (tests.push((r) => r[k] !== v), q),
        is: (k: string, v: any) => (tests.push((r) => (r[k] ?? null) === v), q),
        in: (k: string, v: any[]) => (tests.push((r) => v.includes(r[k])), q),
        maybeSingle: () => ((one = true), q), single: () => ((one = true), q),
        then: (ok: any, ko: any) => {
          const rows = (tables[table] || []).filter((r) => tests.every((t) => t(r)));
          if (remove) tables[table] = tables[table].filter((r) => !rows.includes(r));
          return Promise.resolve({ data: one ? rows[0] || null : rows, error: null }).then(ok, ko);
        },
      };
      return q;
    },
  };
}
const steps = (accept?: () => Promise<any>) => ({
  launch: vi.fn(async (_db: any, x: any) => { const ride = { id: x.rideId, rider_id: RIDER, status: "searching", driver_id: null, declined: [], pickup: x.pickup, payment: { method: "cash" } }; tables.rides.push(ride); return ride; }),
  accept: vi.fn(accept || (async (id: string) => { Object.assign(tables.rides.find((r) => r.id === id), { status: "accepted", driver_id: DRIVER }); })),
  routeBetween: vi.fn(async () => ({ durationSeconds: 420 })),
});
const start = (s: any, now = NOW) => startReservation(db() as any, DRIVER, ID, s, now);

beforeEach(() => {
  push.mockClear();
  tables = {
    rider_scheduled_requests: [{ id: ID, kind: "transport", status: "confirmed", favorite_driver_id: DRIVER, rider_id: RIDER, scheduled_at: "2026-12-24T11:00:00Z", pickup_address: "A", dropoff_address: "B" }],
    drivers: [{ user_id: DRIVER, is_online: true, location: { lat: 48.5, lng: 7.7 } }],
    profiles: [{ id: DRIVER, name: "Karim Test" }], rides: [],
    contact_messages: [{ id: stableId("plan", ID), topic: "reservation_plan", email: "internal-reservations@strasdrive.invalid", name: `Reservation ${ID}`, message: JSON.stringify({ pickup: { lat: 48.6, lng: 7.8 }, dropoff: { lat: 48.5, lng: 7.6 }, vehicleType: "economy" }) }],
  };
});

describe("Démarrer une réservation", () => {
  it("s'ouvre 45 minutes avant, jamais plus tôt", async () => {
    const row = tables.rider_scheduled_requests[0];
    expect(canStart(row, Date.parse("2026-12-24T10:14:00Z"))).toBe(false);
    expect(canStart(row, Date.parse("2026-12-24T10:15:00Z"))).toBe(true);
    await expect(start(steps(), Date.parse("2026-12-24T09:00:00Z"))).rejects.toThrow("11:15");
    expect(tables.rides).toHaveLength(0);
  });
  it("crée la course, l'attribue et prévient le client une seule fois", async () => {
    const s = steps();
    expect(await start(s)).toEqual({ rideId: RIDE });
    expect(await start(s)).toEqual({ rideId: RIDE });
    expect(s.launch).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledTimes(1);
    const [, users, message] = push.mock.calls[0] as any[];
    expect(users).toEqual([RIDER]);
    expect(message.notification).toEqual({ title: "Votre chauffeur est en route", body: "Karim vient vous chercher pour votre réservation de 12:00. Arrivée dans 7 min." });
    expect((await startedRides(db() as any, tables.rider_scheduled_requests, NOW)).get(ID).status).toBe("accepted");
  });
  it("retire la course si l'attribution échoue, sans prévenir le client", async () => {
    await expect(start(steps(async () => { throw new Error("DRIVER_SUSPENDED"); }))).rejects.toThrow("DRIVER_SUSPENDED");
    expect(tables.rides).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });
  it("refuse hors ligne, déjà en course, ou réservation d'un autre", async () => {
    tables.drivers[0].is_online = false;
    await expect(start(steps())).rejects.toThrow("en ligne");
    tables.drivers[0].is_online = true;
    tables.rides.push({ id: "x", driver_id: DRIVER, rider_id: "z", status: "arrived" });
    await expect(start(steps())).rejects.toThrow("course en cours");
    tables.rider_scheduled_requests[0].favorite_driver_id = "autre";
    await expect(start(steps())).rejects.toThrow("plus disponible");
  });
  it("ne dit jamais au chauffeur pourquoi le paiement du client bloque", async () => {
    const s = steps(); s.launch.mockRejectedValueOnce(new Error("Aucune carte bancaire enregistrée"));
    const error = await start(s).catch((e: Error) => e.message);
    expect(error).not.toMatch(/carte/i);
  });
});

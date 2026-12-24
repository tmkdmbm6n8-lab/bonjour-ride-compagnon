import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ push: vi.fn(async (..._a: any[]) => {}), tip: vi.fn(async (..._a: any[]) => {}), stripe: {} as any }));
vi.mock("@/lib/vtc-push.server", () => ({ pushUsers: mocks.push, pushTip: mocks.tip }));
vi.mock("@/lib/live-push.server", () => ({ publishLive: vi.fn(async () => {}) }));
vi.mock("@/lib/payment-mode.server", () => ({ paymentEnvironment: async () => "sandbox" }));
vi.mock("@/lib/stripe.server", () => ({ createStripeClient: () => mocks.stripe }));
import { chargeRide, finishRide, rateReminder, runPendingCharges, thankRider } from "@/lib/ride-tips.server";

const T0 = Date.parse("2026-12-24T10:00:00Z"), iso = (ms: number) => new Date(ms).toISOString();
let ride: any, wallet: any[], pis: Record<string, any>, keys: Record<string, any>, decline: boolean, cut: boolean;
const at = (row: any, key: string) => { const m = key.match(/^(\w+)->>(\w+)$/); return m ? row[m[1]]?.[m[2]] : row[key]; };

function db(): any {
  return {
    from: (table: string) => {
      const tests: any[] = []; let patch: any = null, one = false;
      const q: any = {
        select: () => q, order: () => q, limit: () => q, update: (p: any) => ((patch = p), q),
        eq: (k: string, v: any) => (tests.push((r: any) => at(r, k) === v), q), is: (k: string, v: any) => (tests.push((r: any) => (at(r, k) ?? null) === v), q),
        in: (k: string, v: any[]) => (tests.push((r: any) => v.includes(at(r, k))), q), gte: (k: string, v: any) => (tests.push((r: any) => at(r, k) >= v), q),
        single: () => ((one = true), q), maybeSingle: () => ((one = true), q),
        then: (ok: any, ko: any) => {
          const source = table === "rides" ? [ride] : [{ id: "driver", name: "Karim B" }, { id: "rider", name: "Camille D" }];
          const rows = source.filter((r) => tests.every((t) => t(r)));
          if (patch) for (const r of rows) Object.assign(r, structuredClone(patch));
          const data = structuredClone(rows);
          return Promise.resolve({ data: one ? data[0] || null : data, error: null }).then(ok, ko);
        },
      };
      return q;
    },
    rpc: async (_n: string, a: any) => { if (!wallet.some((w) => w._provider === a._provider)) wallet.push(a); return { data: 0, error: null }; },
  };
}
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ now: T0 }); decline = false; cut = false; wallet = []; keys = {};
  pis = { hold: { id: "hold", status: "requires_capture", currency: "eur", amount: 1840, amount_capturable: 1840, amount_received: 0, livemode: false, customer: "c", payment_method: "pm", metadata: { user_id: "rider" } } };
  mocks.stripe.paymentIntents = {
    retrieve: async (id: string) => structuredClone(pis[id]),
    create: async (p: any, { idempotencyKey }: any) => {
      if (keys[idempotencyKey]) return keys[idempotencyKey];
      if (decline) throw Object.assign(new Error("declined"), { type: "StripeCardError" });
      const made = { ...p, id: `pi_${Object.keys(pis).length}`, status: "succeeded", amount_received: p.amount };
      pis[made.id] = made; keys[idempotencyKey] = made;
      if (cut) { cut = false; throw Object.assign(new Error("réseau"), { type: "StripeConnectionError" }); }
      return made;
    },
    capture: async (id: string, { amount_to_capture }: any) => Object.assign(pis[id], { status: "succeeded", amount_received: amount_to_capture }),
    cancel: async (id: string) => Object.assign(pis[id], { status: "canceled" }),
  };
  ride = { id: "ride", rider_id: "rider", driver_id: "driver", status: "completed", is_test: false, completed_at: iso(T0), fare: { total: 18.4, driverEarnings: 15.64 }, rating: {},
    payment: { method: "card", intent_id: "hold", status: "paid", charge: "pending", tip_until: iso(T0 + 140000) } };
});
const received = () => Object.values(pis).reduce((sum: number, p: any) => sum + (p.amount_received || 0), 0);

describe("Pourboire et débit de fin de course", () => {
  it("débite course et pourboire en un seul paiement, et le donne en entier au chauffeur", async () => {
    expect(await finishRide(db(), ride, { tip: 3, rating: 5 })).toEqual({ tip: 3, refused: false, late: false });
    expect(received()).toBe(2140);
    expect(pis.hold.status).toBe("canceled");
    expect(wallet).toEqual([expect.objectContaining({ _user: "driver", _amount: 3, _type: "tip" })]);
    expect(ride.rating.byRider).toBe(5);
    expect(mocks.tip).toHaveBeenCalledTimes(1);
    await finishRide(db(), structuredClone(ride), { tip: 10 });
    await runPendingCharges(db(), T0 + 3600000);
    expect(received()).toBe(2140);
  });
  it("sans pourboire, l'empreinte est encaissée telle quelle", async () => {
    await finishRide(db(), ride, { tip: 0 });
    expect(received()).toBe(1840); expect(pis.hold.status).toBe("succeeded"); expect(wallet).toEqual([]);
  });
  it("banque qui refuse le total : la course seule est payée", async () => {
    decline = true;
    expect(await finishRide(db(), ride, { tip: 5 })).toMatchObject({ tip: 0, refused: true });
    expect(received()).toBe(1840); expect(wallet).toEqual([]); expect(mocks.tip).not.toHaveBeenCalled();
  });
  it("coupure pendant le paiement : la reprise ne débite pas deux fois et garde le pourboire", async () => {
    cut = true;
    await expect(finishRide(db(), ride, { tip: 2 })).rejects.toThrow();
    expect(ride.payment.charge).toBe("charging");
    await chargeRide(db(), "ride", 0, T0 + 60000);
    expect(ride.payment.charge).toBe("charging");
    vi.setSystemTime(T0 + 240000);
    await chargeRide(db(), "ride", 0, T0 + 240000);
    expect(received()).toBe(2040); expect(wallet).toHaveLength(1); expect(ride.payment).toMatchObject({ charge: "done", tip: 2 });
  });
  it("page oubliée : débitée par le serveur, plus de pourboire ensuite", async () => {
    await runPendingCharges(db(), T0 + 7200000);
    expect(received()).toBe(1840);
    expect(await finishRide(db(), ride, { tip: 4 }, T0 + 7200000)).toMatchObject({ tip: 0, late: true });
    expect(received()).toBe(1840);
  });
  it("page encore ouverte : le serveur attend, et un geste la prolonge jusqu'à 10 minutes", async () => {
    await runPendingCharges(db(), T0 + 7300000 - 7200000);
    expect(received()).toBe(0);
    await finishRide(db(), ride, { touch: true }, T0 + 60000);
    expect(ride.payment.tip_until).toBe(iso(T0 + 620000));
  });
  it("refuse un pourboire hors limites", async () => {
    for (const tip of [11, -1, 2.5, "x"]) await expect(finishRide(db(), structuredClone(ride), { tip })).rejects.toThrow("10 €");
    expect(received()).toBe(0);
  });
  it("remercie une seule fois, seulement s'il y a un pourboire", async () => {
    await expect(thankRider(db(), structuredClone(ride), "driver")).rejects.toThrow();
    await finishRide(db(), ride, { tip: 1 });
    await thankRider(db(), structuredClone(ride), "driver"); await thankRider(db(), structuredClone(ride), "driver");
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(mocks.push.mock.calls[0][2].notification.title).toBe("Karim vous remercie");
  });
  it("rappelle la note une seule fois, jamais après une page refermée", async () => {
    expect(await rateReminder(db(), "rider", T0 + 1000)).toHaveProperty("page");
    await runPendingCharges(db(), T0 + 14400000);
    expect(await rateReminder(db(), "rider", T0 + 14400000)).toHaveProperty("remind");
    expect(await rateReminder(db(), "rider", T0 + 14500000)).toEqual({});
    ride.rating = {};
    await finishRide(db(), structuredClone(ride), { tip: 0, closed: true }, T0 + 14600000);
    expect(await rateReminder(db(), "rider", T0 + 14600000)).toEqual({});
  });
});

import { afterEach, expect, it, vi } from "vitest";
vi.mock("../lib/stripe.server", () => ({ createStripeClient: vi.fn().mockReturnValue({}) }));
vi.mock('../lib/payment-mode.server', () => ({ paymentEnvironment: async () => 'live', withPaymentLease: async (run: () => Promise<unknown>) => run() }));
import { handlePayments, runWeeklyPayouts } from "../lib/vtc-payments.server";

afterEach(() => vi.unstubAllEnvs());

it("refuse tout accès non administrateur aux versements des autres chauffeurs", async () => {
  const from = vi.fn(),
    rpc = vi.fn();
  await expect(
    handlePayments({
      admin: { from, rpc },
      profile: {},
      uid: "test",
      role: "driver",
      p: "/api/admin/withdrawals",
      q: {},
      method: "GET",
      body: {},
    }),
  ).rejects.toThrow("Accès refusé");
  expect(from).not.toHaveBeenCalled();
  expect(rpc).not.toHaveBeenCalled();
});

it("bloque validation et virement hebdomadaire en réel avant tout débit", async () => {
  vi.stubEnv("PAYMENTS_STRIPE_ENV", "live");
  const rpc = vi.fn();
  const from = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { live_authorized: false } }),
      }),
    }),
  });
  const admin = { from, rpc };
  await expect(
    handlePayments({
      admin,
      profile: {},
      uid: "admin",
      role: "admin",
      p: "/api/admin/withdrawals",
      q: {},
      method: "POST",
      body: { action: "approve" },
    }),
  ).rejects.toThrow("non autorisés");
  expect(rpc).not.toHaveBeenCalled();
  expect(await runWeeklyPayouts(admin, new Date("2026-12-13T23:00:00Z"))).toEqual({
    week: "2026-12-14",
    paid: 0,
    skipped: "live_payouts_not_authorized",
  });
  expect(from.mock.calls.every(([table]) => table === "connect_payout_settings")).toBe(true);
});

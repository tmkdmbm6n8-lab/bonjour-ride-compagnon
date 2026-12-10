import { describe, expect, it, vi } from "vitest";
import { reconcileBankOperation, sendBankPayout } from "../lib/connect-payouts.server";
import { createDriverAccount, driverOnboardingLink } from "../lib/connect-onboarding.server";

function fixture() {
  const operation: Record<string, unknown> = {
    payout_id: "p1",
    environment: "sandbox",
    account_id: "acct_driver",
    amount_cents: 1000,
    method: "instant",
    transfer_id: null,
    bank_payout_id: null,
    bank_status: "prepared",
    created_at: new Date().toISOString(),
  };
  const rpc = vi.fn().mockImplementation(async (_name: string, args: Record<string, unknown>) => {
    if (_name === "finish_connect_bank_operation") {
      operation["transfer_id"] = args["_transfer"];
      operation["bank_payout_id"] = args["_bank"];
      operation["bank_status"] = args["_status"];
    }
    return { data: null };
  });
  const from = vi.fn().mockImplementation((table: string) => {
    const single = vi.fn().mockImplementation(async () => ({
      data: table === "connect_payout_settings" ? { live_authorized: false } : { ...operation },
    }));
    return {
      upsert: vi.fn().mockResolvedValue({ data: null }),
      select: vi.fn().mockReturnValue({ eq: vi.fn().mockReturnValue({ single }) }),
    };
  });
  const transfer = {
    id: "tr_1",
    destination: "acct_driver",
    amount: 1000,
    currency: "eur",
    livemode: false,
    reversed: false,
    amount_reversed: 0,
    metadata: { payoutId: "p1" },
  };
  const bank = {
    id: "po_1",
    status: "paid",
    amount: 1000,
    currency: "eur",
    method: "instant",
    livemode: false,
    balance_transaction: null,
    metadata: { payoutId: "p1" },
  };
  const stripe = {
    transfers: {
      create: vi.fn().mockResolvedValue(transfer),
      retrieve: vi.fn().mockResolvedValue(transfer),
      list: vi.fn().mockResolvedValue({ data: [transfer], has_more: false }),
    },
    payouts: {
      create: vi.fn().mockResolvedValue(bank),
      retrieve: vi.fn().mockResolvedValue(bank),
      list: vi.fn().mockResolvedValue({ data: [bank], has_more: false }),
    },
    accounts: {
      listExternalAccounts: vi.fn().mockResolvedValue({
        data: [{ id: "ba_1", currency: "eur", available_payout_methods: ["instant"] }],
      }),
    },
    balance: {
      retrieve: vi
        .fn()
        .mockResolvedValue({ instant_available: [{ currency: "eur", amount: 1000 }] }),
    },
  };
  return { admin: { from, rpc }, operation, stripe };
}

describe("parcours bancaire isolé avec les fonctions de StrasDrive", () => {
  it("envoie 10 € en deux étapes, puis reprend sans second mouvement", async () => {
    const { admin, operation, stripe } = fixture();
    expect(
      await sendBankPayout(
        admin,
        stripe,
        { id: "p1", amount: 10 },
        "acct_driver",
        "sandbox",
        "instant",
      ),
    ).toEqual({ status: "paid", actualFeeCents: null });
    expect(stripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1000 }),
      { idempotencyKey: "payout-p1" },
    );
    expect(stripe.payouts.create).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 1000, method: "instant", destination: "ba_1" }),
      { stripeAccount: "acct_driver", idempotencyKey: "bank-payout-p1" },
    );
    expect(operation["bank_status"]).toBe("paid");
    await sendBankPayout(
      admin,
      stripe,
      { id: "p1", amount: 10 },
      "acct_driver",
      "sandbox",
      "instant",
    );
    expect(stripe.transfers.create).toHaveBeenCalledTimes(1);
    expect(stripe.payouts.create).toHaveBeenCalledTimes(1);
  });
  it("retrouve les deux références après perte de la confirmation, sans renvoyer d’argent", async () => {
    const { admin, operation, stripe } = fixture();
    expect(await reconcileBankOperation(admin, stripe, operation)).toEqual({
      status: "paid",
      actualFeeCents: null,
    });
    expect(operation["transfer_id"]).toBe("tr_1");
    expect(operation["bank_payout_id"]).toBe("po_1");
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });
  it("bloque la reprise d’un ancien envoi sans référence bancaire", async () => {
    const { admin, operation, stripe } = fixture();
    operation["created_at"] = new Date(Date.now() - 24 * 3600000).toISOString();
    await expect(
      sendBankPayout(admin, stripe, { id: "p1", amount: 10 }, "acct_driver", "sandbox", "instant"),
    ).rejects.toThrow("ancien");
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });
  it("conserve le transfert si les fonds instantanés ne sont pas disponibles", async () => {
    const { admin, operation, stripe } = fixture();
    stripe.balance.retrieve.mockResolvedValue({
      instant_available: [{ currency: "eur", amount: 999 }],
    });
    await expect(
      sendBankPayout(admin, stripe, { id: "p1", amount: 10 }, "acct_driver", "sandbox", "instant"),
    ).rejects.toThrow("insuffisants");
    expect(operation["transfer_id"]).toBe("tr_1");
    expect(operation["bank_status"]).toBe("transferred");
    expect(stripe.payouts.create).not.toHaveBeenCalled();
    expect(admin.rpc.mock.calls.map(([name]) => name)).toEqual(["finish_connect_bank_operation"]);
  });
  it("ne crée rien quand le compte bancaire n’est pas éligible à instant", async () => {
    const { admin, stripe } = fixture();
    stripe.accounts.listExternalAccounts.mockResolvedValue({
      data: [{ id: "ba_1", currency: "eur", available_payout_methods: ["standard"] }],
    });
    await expect(
      sendBankPayout(admin, stripe, { id: "p1", amount: 10 }, "acct_driver", "sandbox", "instant"),
    ).rejects.toThrow("ne permet pas");
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });
  it("prépare Express V2 et son inscription recipient avec une clé stable", async () => {
    const create = vi.fn().mockResolvedValue({ id: "acct_new" });
    const link = vi.fn().mockResolvedValue({ url: "https://connect.stripe.com/test" });
    const stripe = { v2: { core: { accounts: { create }, accountLinks: { create: link } } } };
    await createDriverAccount(stripe, {
      email: "driver@example.fr",
      userId: "d1",
      environment: "sandbox",
    });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        contact_email: "driver@example.fr",
        dashboard: "express",
        identity: { country: "FR" },
      }),
      { idempotencyKey: "connect-account-sandbox-d1" },
    );
    await driverOnboardingLink(stripe, "acct_new", "https://strasdrive.fr", true);
    expect(link).toHaveBeenCalledWith(
      expect.objectContaining({
        account: "acct_new",
        use_case: {
          type: "account_onboarding",
          account_onboarding: {
            configurations: ["recipient"],
            return_url: "https://strasdrive.fr/driver/earnings?payout=done",
            refresh_url: "https://strasdrive.fr/driver/earnings?payout=refresh",
          },
        },
      }),
    );
  });
});

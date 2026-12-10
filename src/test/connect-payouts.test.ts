import { describe, expect, it, vi } from "vitest";
import {
  actualPayoutFee,
  assertBankPayout,
  assertPayoutAuthority,
  bankStatus,
  instantDestination,
} from "../lib/connect-payouts";
import {
  handleConnectEvent,
  reconcileBankOperation,
  sendBankPayout,
} from "../lib/connect-payouts.server";

const operation = {
  payout_id: "p1",
  environment: "sandbox",
  account_id: "acct_driver",
  amount_cents: 1000,
  method: "instant",
  transfer_id: "tr_1",
  bank_payout_id: "po_1",
  created_at: new Date().toISOString(),
};
const bank = {
  id: "po_1",
  status: "pending",
  amount: 1000,
  currency: "eur",
  method: "instant",
  livemode: false,
  balance_transaction: "txn_1",
};
const transfer = {
  id: "tr_1",
  amount: 1000,
  currency: "eur",
  destination: "acct_driver",
  livemode: false,
  amount_reversed: 0,
  reversed: false,
};
const transaction = {
  id: "txn_1",
  source: "po_1",
  currency: "eur",
  type: "payout",
  fee: 50,
  fee_details: [{ type: "stripe_fee", amount: 50, currency: "eur" }],
};

describe("versements Connect", () => {
  it("bloque le réel sans autorisation explicite", () => {
    expect(() => assertPayoutAuthority("live", { live_authorized: false })).toThrow(
      "non autorisés",
    );
    expect(() => assertPayoutAuthority("live", {})).toThrow("non autorisés");
    expect(() => assertPayoutAuthority("sandbox", { live_authorized: false })).not.toThrow();
  });
  it("ne transforme jamais un transfert en preuve de réception bancaire", () => {
    expect(bankStatus({ status: "transferred" })).toBe("manual_review");
    expect(bankStatus(bank)).toBe("pending");
  });
  it("constate 0,50 € uniquement avec une écriture Stripe du versement", () => {
    expect(actualPayoutFee(transaction, "po_1")).toEqual({ cents: 50, reference: "txn_1" });
    expect(actualPayoutFee({ ...transaction, source: "ch_initial" }, "po_1")).toBeNull();
    expect(actualPayoutFee({ ...transaction, type: "charge" }, "po_1")).toBeNull();
    expect(actualPayoutFee(null, "po_1")).toBeNull();
  });
  it("exclut la marge de plateforme des frais Stripe réels", () => {
    expect(
      actualPayoutFee(
        {
          ...transaction,
          fee: 100,
          fee_details: [
            ...transaction.fee_details,
            { type: "application_fee", amount: 50, currency: "eur" },
          ],
        },
        "po_1",
      )?.cents,
    ).toBe(50);
  });
  it("refuse un versement de 10,01 € pour une opération de 10 €", () => {
    expect(() => assertBankPayout(operation, { ...bank, amount: 1001 })).toThrow("incohérent");
    expect(() => assertBankPayout(operation, { ...bank, livemode: true })).toThrow("incohérent");
  });
  it("exige un compte EUR éligible à instant", () => {
    expect(
      instantDestination({
        data: [{ id: "ba_standard", currency: "eur", available_payout_methods: ["standard"] }],
      }),
    ).toBeNull();
    expect(
      instantDestination({
        data: [{ id: "ba_instant", currency: "eur", available_payout_methods: ["instant"] }],
      }),
    ).toBe("ba_instant");
  });
  it.each(["pending", "paid", "failed", "canceled"])(
    "rapproche %s sans nouveau transfert ni recrédit prématuré",
    async (status) => {
      const rpc = vi.fn().mockResolvedValue({ data: null });
      const stripe = {
        transfers: { retrieve: vi.fn().mockResolvedValue(transfer), create: vi.fn() },
        payouts: { retrieve: vi.fn().mockResolvedValue({ ...bank, status }), create: vi.fn() },
        balanceTransactions: { retrieve: vi.fn().mockResolvedValue(transaction) },
      };
      expect(await reconcileBankOperation({ rpc }, stripe, operation)).toEqual({
        status,
        actualFeeCents: 50,
      });
      expect(rpc).toHaveBeenCalledWith(
        "finish_connect_bank_operation",
        expect.objectContaining({ _status: status, _fee: 50, _fee_ref: "txn_1" }),
      );
      expect(stripe.transfers.create).not.toHaveBeenCalled();
      expect(stripe.payouts.create).not.toHaveBeenCalled();
      expect(rpc.mock.calls.some(([name]) => name === "finish_payout")).toBe(false);
    },
  );
  it("ne recrédite un retour partiel que par examen humain", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null });
    const stripe = {
      transfers: { retrieve: vi.fn().mockResolvedValue({ ...transfer, amount_reversed: 500 }) },
    };
    expect(await reconcileBankOperation({ rpc }, stripe, operation)).toEqual({
      status: "manual_review",
    });
    expect(rpc).toHaveBeenCalledWith(
      "finish_connect_bank_operation",
      expect.objectContaining({ _status: "manual_review" }),
    );
  });
  it("confirme le retour intégral de 10 € avant le recrédit SQL", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null });
    const stripe = {
      transfers: {
        retrieve: vi.fn().mockResolvedValue({ ...transfer, amount_reversed: 1000, reversed: true }),
      },
    };
    expect(await reconcileBankOperation({ rpc }, stripe, operation)).toEqual({
      status: "reversed",
    });
  });
  it("bloque le réel avant tout mouvement et toute préparation de versement", async () => {
    const single = vi.fn().mockResolvedValue({ data: { live_authorized: false } });
    const eq = vi.fn().mockReturnValue({ single });
    const select = vi.fn().mockReturnValue({ eq });
    const from = vi.fn().mockReturnValue({ select });
    const stripe = { transfers: { create: vi.fn() }, payouts: { create: vi.fn() } };
    await expect(
      sendBankPayout({ from }, stripe, { id: "p1", amount: 10 }, "acct_driver", "live", "instant"),
    ).rejects.toThrow("non autorisés");
    expect(from).toHaveBeenCalledTimes(1);
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.payouts.create).not.toHaveBeenCalled();
  });
  it("journalise une contestation sans débit de portefeuille", async () => {
    const upsert = vi.fn().mockResolvedValue({ data: null });
    const from = vi.fn().mockReturnValue({ upsert });
    const rpc = vi.fn();
    const retrieve = vi.fn().mockResolvedValue({
      id: "dp_1",
      charge: "ch_1",
      amount: 1000,
      currency: "eur",
      status: "needs_response",
      reason: "fraudulent",
      evidence_details: { due_by: 1800000000 },
    });
    await handleConnectEvent({ from, rpc }, { disputes: { retrieve } }, "sandbox", {
      id: "evt_1",
      type: "charge.dispute.created",
      livemode: false,
      data: { object: { id: "dp_1" } },
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({ dispute_id: "dp_1", amount_cents: 1000, status: "needs_response" }),
      { onConflict: "environment,dispute_id" },
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});

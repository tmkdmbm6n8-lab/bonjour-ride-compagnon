import {
  actualPayoutFee,
  assertBankPayout,
  assertPayoutAuthority,
  bankStatus,
  instantDestination,
} from "./connect-payouts";

const checked = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

export async function payoutAuthority(admin, environment) {
  const settings = checked(
    await admin.from("connect_payout_settings").select("live_authorized").eq("id", 1).single(),
  );
  assertPayoutAuthority(environment, settings);
}

async function persist(admin, operation, status, fee = null, failure = null) {
  checked(
    await admin.rpc("finish_connect_bank_operation", {
      _payout: operation.payout_id,
      _status: status,
      _transfer: operation.transfer_id ?? null,
      _bank: operation.bank_payout_id ?? null,
      _fee: fee?.cents ?? null,
      _fee_ref: fee?.reference ?? null,
      _failure: failure,
    }),
  );
  if (status === "paid")
    checked(await admin.rpc("settle_connect_bank_fee", { _payout: operation.payout_id }));
}

/** Reads authoritative bank state; never sends/retries money or refunds a failed bank payout. */
export async function reconcileBankOperation(admin, stripe, operation) {
  // Recover a successful provider send whose response/DB confirmation was lost.
  // This is an authoritative lookup only, never a second provider creation.
  const since = Math.max(0, Math.floor(Date.parse(operation.created_at) / 1000) - 300);
  if (!Number.isFinite(since)) throw new Error("Date bancaire invalide");
  if (!operation.transfer_id) {
    const found = await stripe.transfers.list({
      destination: operation.account_id,
      created: { gte: since },
      limit: 100,
    });
    const matches = found.data.filter(
      (row) =>
        row.metadata?.payoutId === operation.payout_id &&
        row.amount === Number(operation.amount_cents),
    );
    if (matches.length !== 1 || found.has_more) return { status: "prepared", unresolved: true };
    operation = { ...operation, transfer_id: matches[0].id };
    await persist(admin, operation, "transferred");
  }
  const transfer = await stripe.transfers.retrieve(operation.transfer_id);
  if (
    transfer.destination !== operation.account_id ||
    transfer.amount !== Number(operation.amount_cents) ||
    transfer.currency !== "eur" ||
    transfer.livemode !== (operation.environment === "live")
  )
    throw new Error("Transfert Connect incohérent");
  if (transfer.amount_reversed > 0) {
    const fullyReturned =
      transfer.reversed === true && transfer.amount_reversed === transfer.amount;
    const status = fullyReturned ? "reversed" : "manual_review";
    await persist(
      admin,
      operation,
      status,
      null,
      fullyReturned ? null : "Retour partiel : examen requis",
    );
    return { status };
  }
  if (!operation.bank_payout_id) {
    const found = await stripe.payouts.list(
      { created: { gte: since }, limit: 100 },
      { stripeAccount: operation.account_id },
    );
    const matches = found.data.filter(
      (row) =>
        row.metadata?.payoutId === operation.payout_id &&
        row.amount === Number(operation.amount_cents),
    );
    if (matches.length !== 1 || found.has_more) return { status: "transferred", unresolved: true };
    operation = { ...operation, bank_payout_id: matches[0].id };
    await persist(admin, operation, "pending");
  }
  const payout = await stripe.payouts.retrieve(operation.bank_payout_id, {
    stripeAccount: operation.account_id,
  });
  assertBankPayout(operation, payout);
  let fee = null;
  const transactionId =
    typeof payout.balance_transaction === "string"
      ? payout.balance_transaction
      : payout.balance_transaction?.id;
  if (transactionId) {
    const transaction = await stripe.balanceTransactions.retrieve(transactionId, {
      stripeAccount: operation.account_id,
    });
    fee = actualPayoutFee(transaction, payout.id);
  }
  const status = bankStatus(payout);
  // failed/canceled funds are still on the connected account. No wallet recredit here.
  await persist(admin, operation, status, fee, payout.failure_code ?? null);
  return { status, actualFeeCents: fee?.cents ?? null };
}

/** Two independently idempotent legs: platform -> Connect, then Connect -> bank. */
export async function sendBankPayout(admin, stripe, payout, accountId, environment, method) {
  await payoutAuthority(admin, environment);
  const amount = Math.round(Number(payout.amount) * 100);
  if (!Number.isSafeInteger(amount) || amount <= 0 || !["standard", "instant"].includes(method))
    throw new Error("Versement invalide");
  checked(
    await admin.from("connect_bank_operations").upsert(
      {
        payout_id: payout.id,
        environment,
        account_id: accountId,
        amount_cents: amount,
        method,
      },
      { onConflict: "payout_id", ignoreDuplicates: true },
    ),
  );
  let operation = checked(
    await admin.from("connect_bank_operations").select("*").eq("payout_id", payout.id).single(),
  );
  if (
    operation.environment !== environment ||
    operation.account_id !== accountId ||
    Number(operation.amount_cents) !== amount ||
    operation.method !== method
  )
    throw new Error("Versement déjà préparé avec des paramètres différents");
  if (operation.bank_payout_id || operation.bank_status === "reversed")
    return reconcileBankOperation(admin, stripe, operation);
  // Stripe can discard old idempotency keys. Never blindly create after that window.
  if (
    !Number.isFinite(Date.parse(operation.created_at)) ||
    Date.now() - Date.parse(operation.created_at) >= 23 * 3600000
  )
    throw new Error(
      "Versement ancien : vérification bancaire manuelle obligatoire, aucune nouvelle sortie.",
    );
  let destination = null;
  if (method === "instant") {
    const external = await stripe.accounts.listExternalAccounts(accountId, { limit: 100 });
    destination = instantDestination(external);
    if (!destination)
      throw new Error("Ce compte bancaire ne permet pas les versements instantanés.");
  }
  if (!operation.transfer_id) {
    const transfer = await stripe.transfers.create(
      {
        amount,
        currency: "eur",
        destination: accountId,
        metadata: { payoutId: payout.id },
      },
      { idempotencyKey: `payout-${payout.id}` },
    );
    operation = { ...operation, transfer_id: transfer.id };
    await persist(admin, operation, "transferred");
  }
  if (method === "instant") {
    const balance = await stripe.balance.retrieve({ stripeAccount: accountId });
    const available = balance.instant_available?.find((row) => row.currency === "eur")?.amount ?? 0;
    if (available < amount)
      throw new Error(
        "Fonds instantanés insuffisants. Transfert Connect conservé, aucun second débit.",
      );
  }
  const bank = await stripe.payouts.create(
    {
      amount,
      currency: "eur",
      method,
      ...(destination ? { destination } : {}),
      metadata: { payoutId: payout.id },
    },
    { stripeAccount: accountId, idempotencyKey: `bank-payout-${payout.id}` },
  );
  operation = { ...operation, bank_payout_id: bank.id };
  await persist(admin, operation, "pending");
  return reconcileBankOperation(admin, stripe, operation);
}

export async function reconcileConnect(admin, stripe, environment) {
  const rows = checked(
    await admin
      .from("connect_bank_operations")
      .select("*")
      .eq("environment", environment)
      .neq("bank_status", "reversed")
      .order("last_checked_at", { ascending: true, nullsFirst: true })
      .limit(10),
  );
  const results = [];
  for (const operation of rows) {
    try {
      results.push(await reconcileBankOperation(admin, stripe, operation));
    } catch (error) {
      results.push({ status: "unresolved", error: error.message });
    }
    // Rotate the bounded batch even if a provider call fails or there is no bank ID yet.
    checked(
      await admin
        .from("connect_bank_operations")
        .update({ last_checked_at: new Date().toISOString() })
        .eq("payout_id", operation.payout_id),
    );
  }
  return {
    checked: results.length,
    unresolved: results.filter((r) => r.unresolved || r.status === "unresolved").length,
  };
}

/** Called only after webhook signature verification. Re-read objects, never trust event ordering. */
export async function handleConnectEvent(admin, stripe, environment, event) {
  if (event.livemode !== (environment === "live")) throw new Error("Environnement incompatible");
  const isDispute = event.type.startsWith("charge.dispute.");
  const isBank = event.type.startsWith("payout.");
  const isTransfer = event.type.startsWith("transfer.");
  if (!isDispute && !isBank && !isTransfer) return false;
  const object = event.data.object;
  if (isDispute) {
    const options = event.account ? { stripeAccount: event.account } : {};
    const dispute = await stripe.disputes.retrieve(object.id, options);
    checked(
      await admin.from("connect_disputes").upsert(
        {
          environment,
          dispute_id: dispute.id,
          account_id: event.account ?? "",
          charge_id: typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id,
          amount_cents: dispute.amount,
          currency: dispute.currency,
          status: dispute.status,
          reason: dispute.reason,
          evidence_due_at: dispute.evidence_details?.due_by
            ? new Date(dispute.evidence_details.due_by * 1000).toISOString()
            : null,
          last_checked_at: new Date().toISOString(),
        },
        { onConflict: "environment,dispute_id" },
      ),
    );
  } else {
    const field = isBank ? "bank_payout_id" : "transfer_id";
    const operation = checked(
      await admin
        .from("connect_bank_operations")
        .select("*")
        .eq("environment", environment)
        .eq(field, object.id)
        .maybeSingle(),
    );
    if (operation) {
      if (isBank && event.account !== operation.account_id)
        throw new Error("Compte bancaire incompatible");
      await reconcileBankOperation(admin, stripe, operation);
    }
  }
  // Journal only identifiers, not cardholder information. Duplicate events remain harmless.
  checked(
    await admin.from("connect_bank_events").upsert(
      {
        environment,
        event_id: event.id,
        event_type: event.type,
        object_id: object.id,
        account_id: event.account ?? null,
      },
      { onConflict: "environment,event_id", ignoreDuplicates: true },
    ),
  );
  return true;
}

export async function bankOverview(admin, ids = null) {
  let query = admin
    .from("connect_bank_operations")
    .select(
      "payout_id,bank_status,method,actual_fee_cents,charged_fee_cents,reserved_fee_cents,fee_transaction_id,failure",
    );
  if (ids) {
    if (!ids.length) return [];
    query = query.in("payout_id", ids);
  }
  return checked(await query.limit(100));
}

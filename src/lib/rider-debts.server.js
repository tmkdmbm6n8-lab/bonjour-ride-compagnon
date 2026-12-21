import { DEBT_BOOKING_MESSAGE, DEVICE_RESTRICTED_MESSAGE, debtSummary, debtDueCents, debtKind, DEBT_KIND_LABELS } from "./rider-debts";

const required = ({ data, error }) => {
  if (error) throw new Error(error.message);
  return data;
};

/** The client sends a random install key; only its SHA-256 is stored. Not a hardware identifier. */
export async function deviceHash(deviceKey) {
  if (typeof deviceKey !== "string" || !/^[0-9a-f]{32,128}$/i.test(deviceKey)) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`strasdrive-install:${deviceKey.toLowerCase()}`));
  return Buffer.from(new Uint8Array(digest)).toString("hex");
}

export async function debtEnabled(admin) {
  const { data } = await admin.from("cancellation_settings").select("debt_enabled").eq("id", 1).maybeSingle();
  return data?.debt_enabled === true;
}

export async function riderDebts(admin, uid) {
  return required(await admin.from("rider_debts").select("*").eq("rider_id", uid).order("created_at", { ascending: false }).limit(50));
}

/**
 * Server gate shared by every booking path (immediate, card, cash, scheduled, recurring; web and native).
 * Records the install key, then refuses while the rider owes money or the device carries another account's debt.
 */
export async function assertNoUnpaidBalance(admin, uid, deviceKey) {
  const hash = await deviceHash(deviceKey);
  if (hash) {
    await admin.from("rider_devices").upsert({ device_hash: hash, rider_id: uid, last_seen_at: new Date().toISOString() });
  }
  const own = required(await admin.from("rider_debts").select("id").eq("rider_id", uid).eq("status", "open").limit(1));
  if (own.length) throw new Error(DEBT_BOOKING_MESSAGE);
  if (hash) {
    const other = required(await admin.from("device_restrictions").select("rider_id").eq("device_hash", hash).eq("status", "active").neq("rider_id", uid).limit(1));
    if (other.length) throw new Error(DEVICE_RESTRICTED_MESSAGE);
  }
}

export async function riderDebtView(admin, uid) {
  const debts = await riderDebts(admin, uid);
  return {
    ...debtSummary(debts),
    debts: debts.map((d) => ({
      id: d.id, rideId: d.ride_id, status: d.status, createdAt: d.created_at, settledAt: d.settled_at,
      kind: debtKind(d), label: DEBT_KIND_LABELS[debtKind(d)],
      advancedCents: d.advanced_cents, feeCents: d.regularization_fee_cents, repaidCents: d.repaid_cents, dueCents: debtDueCents(d),
    })),
  };
}

/** Applies a paid repayment Checkout Session once (webhook and return page share it). */
export async function applyDebtSession(admin, session) {
  const userId = session?.metadata?.userId;
  const debtId = session?.metadata?.debtId;
  if (session?.payment_status !== "paid" || !userId || !debtId || session.client_reference_id !== userId ||
      !Number.isSafeInteger(session.amount_total) || session.amount_total <= 0 || session.currency?.toLowerCase() !== "eur")
    return false;
  required(await admin.rpc("apply_rider_debt_payment", { _debt: debtId, _rider: userId, _provider: `checkout:${session.id}`, _amount_cents: session.amount_total }));
  return true;
}

export async function adminDebts(admin, uid, method, body, q) {
  if (method === "POST") {
    const amount = body.amountCents == null || body.amountCents === "" ? null : Number(body.amountCents);
    if (amount !== null && !Number.isSafeInteger(amount)) throw new Error("Montant invalide");
    required(await admin.rpc("admin_rider_debt_action", { _admin: uid, _debt: String(body.debtId || ""), _action: String(body.action || ""), _reason: String(body.reason || ""), _amount_cents: amount }));
  }
  const status = q.get("status");
  const from = q.get("from");
  const to = q.get("to");
  const search = String(q.get("q") || "").trim();
  let query = admin.from("rider_debts").select("*").order("created_at", { ascending: false }).limit(200);
  if (["open", "settled", "disputed", "written_off"].includes(status)) query = query.eq("status", status);
  if (from && Number.isFinite(Date.parse(from))) query = query.gte("created_at", new Date(from).toISOString());
  if (to && Number.isFinite(Date.parse(to))) query = query.lte("created_at", new Date(to).toISOString());
  if (/^[0-9a-f-]{36}$/i.test(search)) query = query.or(`rider_id.eq.${search},ride_id.eq.${search}`);
  const debts = required(await query);
  const all = required(await admin.from("rider_debts").select("rider_id,status,advanced_cents,regularization_fee_cents,repaid_cents"));
  const restrictions = required(await admin.from("device_restrictions").select("status"));
  const ids = debts.map((d) => d.id);
  const events = ids.length ? required(await admin.from("rider_debt_events").select("*").in("debt_id", ids).order("created_at", { ascending: false }).limit(500)) : [];
  const open = all.filter((d) => d.status === "open");
  return {
    totals: {
      riders: new Set(open.map((d) => d.rider_id)).size,
      dueCents: open.reduce((s, d) => s + debtDueCents(d), 0),
      advancedCents: all.reduce((s, d) => s + d.advanced_cents, 0),
      feeCents: all.reduce((s, d) => s + (d.regularization_fee_cents || 0), 0),
      repaidCents: all.reduce((s, d) => s + d.repaid_cents, 0),
      disputed: all.filter((d) => d.status === "disputed").length,
      activeDevices: restrictions.filter((r) => r.status === "active").length,
      disputedDevices: restrictions.filter((r) => r.status === "disputed").length,
    },
    debts: debts.map((d) => ({ ...d, due_cents: debtDueCents(d), events: events.filter((e) => e.debt_id === d.id) })),
  };
}

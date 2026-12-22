import { stableId, PLAN_TOPIC } from "./scheduled-rides.server";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const EMAIL = "internal-reservations@strasdrive.invalid";

const place = (value) => {
  const lat = Number(value?.lat), lng = Number(value?.lng);
  const address = typeof value?.address === "string" ? value.address.trim().slice(0, 240) : "";
  if (address.length < 3 || value?.lat == null || value?.lng == null || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return null;
  return { address, lat, lng };
};

async function savedPlaces(admin, uid) {
  const row = required(await admin.from("contact_messages").select("message").eq("id", stableId("places", uid)).eq("email", EMAIL).maybeSingle());
  try { return row ? JSON.parse(row.message).places || {} : {}; } catch { return {}; }
}

/** Maison et travail, dernières destinations et dernier trajet du client. */
export async function riderPlaces(admin, uid) {
  const [saved, rows] = await Promise.all([
    savedPlaces(admin, uid),
    admin.from("rides").select("id,pickup,dropoff,fare,created_at").eq("rider_id", uid).eq("status", "completed").eq("is_test", false)
      .order("created_at", { ascending: false }).limit(30).then(required),
  ]);
  const recent = [];
  for (const row of rows) {
    const spot = place(row.dropoff);
    if (spot && !recent.some((known) => known.address === spot.address) && recent.length < 5) recent.push(spot);
  }
  const last = rows[0] && place(rows[0].dropoff) ? { ...place(rows[0].dropoff), pickup: place(rows[0].pickup), total: Number(rows[0].fare?.total) || null } : null;
  return { home: saved.home || null, work: saved.work || null, recent, last };
}

export async function savePlace(admin, uid, body) {
  if (!["home", "work"].includes(body.key)) throw new Error("Adresse invalide");
  const spot = body.place === null ? null : place(body.place);
  if (body.place !== null && !spot) throw new Error("Choisissez une adresse dans la liste");
  const places = { ...(await savedPlaces(admin, uid)), [body.key]: spot };
  const at = new Date().toISOString();
  required(await admin.from("contact_messages").upsert({
    id: stableId("places", uid), name: "Adresses", email: EMAIL, topic: PLAN_TOPIC, status: "resolved", resolved_at: at, created_at: at,
    message: JSON.stringify({ userId: uid, places }),
  }));
  return riderPlaces(admin, uid);
}

/** Ce que le client a payé : courses, frais d'annulation et remboursements, avec le moyen de paiement. */
export async function riderPayments(admin, uid, balance) {
  const [rides, refunds] = await Promise.all([
    admin.from("rides").select("id,status,dropoff,fare,payment,completed_at,created_at").eq("rider_id", uid).in("status", ["completed", "cancelled"]).eq("is_test", false)
      .order("created_at", { ascending: false }).limit(60).then(required),
    admin.from("wallet_transactions").select("id,amount,type,created_at").eq("user_id", uid).eq("type", "refund").order("created_at", { ascending: false }).limit(20).then(required),
  ]);
  const methodOf = (payment) => payment?.method === "cash" ? "Espèces" : payment?.method === "card" ? [payment.brand ? payment.brand[0].toUpperCase() + payment.brand.slice(1) : "Carte", payment.last4].filter(Boolean).join(" ") : "Solde";
  const items = [
    ...rides.flatMap((ride) => {
      const amount = Number(ride.status === "completed" ? ride.fare?.total : ride.fare?.cancellationFee) || 0;
      if (amount <= 0) return [];
      return [{ id: ride.id, rideId: ride.id, kind: ride.status === "completed" ? "ride" : "cancellation",
        title: ride.status === "completed" ? ride.dropoff?.address || "Course" : "Frais d’annulation", method: methodOf(ride.payment), amount, at: ride.completed_at || ride.created_at }];
    }),
    ...refunds.map((row) => ({ id: row.id, rideId: null, kind: "refund", title: "Remboursement", method: "Solde", amount: Math.abs(Number(row.amount)), at: row.created_at })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);
  const month = (at) => new Date(at).toLocaleDateString("fr-FR", { month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const current = month(Date.now());
  return {
    month: current,
    monthTotal: Math.round(items.filter((item) => item.kind !== "refund" && month(item.at) === current).reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
    // Argent déjà rechargé avant la fin des recharges : utilisable jusqu'à zéro.
    remaining: Number(balance) > 0 ? Number(balance) : 0,
    items,
  };
}

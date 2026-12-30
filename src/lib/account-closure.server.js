import { clearPlans, cancelReservations } from "./scheduled-rides.server";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const euros = (value) => `${Number(value).toFixed(2).replace(".", ",")} €`;
const OPEN = ["pending", "confirmed", "modified_pending"];

/** Ce qui empêche la suppression : de l'argent à verser, à rembourser ou à régler. */
export async function closureProblem(admin, uid, { balance, driver }) {
  if (Number(balance) > 0)
    return driver
      ? `Il vous reste ${euros(balance)} à recevoir. Votre compte pourra être supprimé après votre prochain virement.`
      : `Il vous reste ${euros(balance)} sur votre compte. Utilisez-les ou demandez leur remboursement à l’assistance avant de supprimer le compte.`;
  if (Number(balance) < 0) return `Il reste ${euros(-Number(balance))} à régler avant de supprimer votre compte.`;
  const debts = await admin.from("rider_debts").select("id").eq("rider_id", uid).eq("status", "open").limit(1);
  if (!["42P01", "PGRST205"].includes(debts.error?.code) && required(debts).length) return "Réglez d’abord votre solde à régulariser.";
  const moving = await admin.from("withdrawal_requests").select("id").eq("driver_id", uid).in("status", ["pending", "processing"]).limit(1);
  if (!["42P01", "PGRST205"].includes(moving.error?.code) && required(moving).length) return "Un virement est en cours. Réessayez quand il sera arrivé.";
  return null;
}

/** Un compte qui a déjà payé ou été payé : ses lignes comptables restent, tout ce qui permet de le reconnaître est effacé. */
export async function hasFinancialRecords(admin, uid) {
  for (const [table, column] of [["wallet_transactions", "user_id"], ["payouts", "driver_id"], ["withdrawal_requests", "driver_id"]])
    if (required(await admin.from(table).select("id").eq(column, uid).limit(1)).length) return true;
  return false;
}

export async function anonymizeAccount(admin, { uid, email, driver, files, bucket }) {
  const open = required(await admin.from("rider_scheduled_requests").select("id").eq("rider_id", uid).in("status", OPEN).limit(1000));
  await cancelReservations(admin, uid, open.map((row) => row.id));
  await clearPlans(admin, uid);
  await (await import("./apple-gold.server")).clearAppleGold(admin, uid);
  await (await import("./identity.server")).clearIdentity(admin, uid);
  const { listRiderCards, deleteRiderCard } = await import("./vtc-card-hold.server.js");
  for (const card of await listRiderCards(admin, uid)) await deleteRiderCard(admin, { userId: uid, cardId: card.id });
  required(await admin.from("rider_favorite_drivers").delete().or(`rider_id.eq.${uid},driver_id.eq.${uid}`));
  if (driver) {
    required(await admin.from("driver_documents").delete().eq("user_id", uid));
    required(await admin.from("drivers").update({ is_approved: false, is_online: false, location: null, documents_override: false }).eq("user_id", uid));
  }
  required(await admin.from("push_tokens").delete().eq("user_id", uid));
  required(await admin.from("contact_messages").delete().in("topic", ["driver_conversation", "driver_feedback_idea", "driver_feedback_report"]).like("message", `%"userId":"${uid}"%`));
  if (email) required(await admin.from("contact_messages").delete().eq("email", email.toLowerCase()));
  if (files.length) required(await admin.storage.from(bucket).remove(files.map((file) => `${uid}/${file.name}`)));
  required(await admin.from("profiles").update({ name: "Compte supprimé", username: "", phone: "", avatar: "" }).eq("id", uid));
  // Suppression « douce » : adresse e-mail, mot de passe et connexions effacés, l'identifiant technique reste pour la comptabilité.
  const { error } = await admin.auth.admin.deleteUser(uid, true);
  if (error && !/not.?found/i.test(error.message))
    throw new Error(`Données effacées, mais l'accès au compte n'a pas pu être supprimé : ${error.message}`);
  return { ok: true, anonymized: true };
}

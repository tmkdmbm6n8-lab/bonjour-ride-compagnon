import { awayLabel, disputeText } from "./ride-disputes";
import { newSupportThread } from "./vtc-support";
import { rejectInappropriateMessage } from "./message-moderation";
import { moderateMessageText } from "./message-moderation.server";
import { notifyAdmins } from "./admin-notify.server";
import { pushUsers } from "./vtc-push.server";

const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };

/** Litige de cette course, s'il existe : conservé avec les conversations d'assistance, sans changement de la base. */
export async function rideDispute(admin, rideId, uid) {
  const rows = required(await admin.from("contact_messages").select("id,status,message,created_at")
    .eq("topic", "driver_conversation").like("message", `%"disputeRideId":"${rideId}"%`).order("created_at", { ascending: true }).limit(20));
  for (const row of rows) {
    try {
      const thread = JSON.parse(row.message);
      if (thread.disputeRideId === rideId && thread.userId === uid) return { id: row.id, status: row.status, createdAt: row.created_at };
    } catch { /* Autre message : ignoré. */ }
  }
  return null;
}

/** Un seul litige par course. L'argent ne bouge pas tout seul : un administrateur décide. */
export async function openDispute(admin, { ride, uid, email, name, body }) {
  const { subject, text, details } = disputeText(ride, uid, body);
  if (!email) throw new Error("Une adresse e-mail de compte est nécessaire");
  const previous = await rideDispute(admin, ride.id, uid);
  if (previous) return { dispute: previous };
  if (details) {
    rejectInappropriateMessage(details);
    await moderateMessageText(details);
  }
  const thread = { ...newSupportThread(uid, subject, text, new Date().toISOString(), "rider"), disputeRideId: ride.id };
  const row = required(await admin.from("contact_messages").insert({
    name: name || "Client", email: email.toLowerCase(), topic: "driver_conversation", message: JSON.stringify(thread),
  }).select("id,status,created_at").single());
  await notifyAdmins(admin, {
    type: "ride_dispute", path: "/admin/support", title: "Nouveau litige", body: subject.replace("Litige — ", ""), text, key: `dispute-${ride.id}`,
  }).catch((error) => console.error("Litige, administration", error?.message || error));
  return { dispute: { id: row.id, status: row.status, createdAt: row.created_at } };
}

/** Course terminée loin de l'arrivée prévue : on demande au client si c'est normal. */
export function askRiderAboutEnd(admin, ride, meters) {
  return pushUsers(admin, [ride.rider_id], {
    notification: {
      title: "Course terminée au bon endroit ?",
      body: `Votre course a été terminée à ${awayLabel(meters)} de l’arrivée prévue. Si c’est normal, ne faites rien. Sinon, ouvrez un litige.`,
    },
    data: { type: "ride_end_check", rideId: String(ride.id), path: `/rides/${ride.id}` },
    android: { priority: "high", notification: { channel_id: "ride_offers", tag: `ride_end_check_${ride.id}` } },
  }).catch((error) => console.error("Vérification de fin de course", error?.message || error));
}

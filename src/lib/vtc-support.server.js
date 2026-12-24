import { moderateMessageText } from "./message-moderation.server";
import { rejectInappropriateMessage } from "./message-moderation";
import { DRIVER_FEEDBACK_TOPICS, driverFeedbackLabel } from "./driver-feedback";
import { newSupportThread, parseSupportThread, supportOwnedBy, supportShape, supportHiddenForOwner } from "./vtc-support";
// Une idée ou un signalement garde son rangement dans l’admin, même après une réponse.
const THREADS = ["driver_conversation", ...Object.values(DRIVER_FEEDBACK_TOPICS)];
const topicOf = (row) => (driverFeedbackLabel(row.topic) ? row.topic : "driver_conversation");
function required(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
export async function inboxForDriver(admin, uid, email, page = 1) {
  const start = (Math.max(1, Number(page) || 1) - 1) * 50;
  const escapedEmail = String(email || "").replace(/[\\%_]/g, "\\$&");
  const [support, owned] = await Promise.all([
    email
      ? admin
          .from("contact_messages")
          .select("*")
          .ilike("email", escapedEmail)
          .order("created_at", { ascending: false })
          .range(start, start + 49)
      : { data: [] },
    admin
      .from("contact_messages")
      .select("*")
      .in("topic", THREADS)
      .like("message", '%"userId":"' + uid + '"%')
      .order("created_at", { ascending: false })
      .range(start, start + 49),
  ]);
  const rows = [
    ...new Map([...required(support), ...required(owned)].map((row) => [row.id, row])).values(),
  ].filter((row) => supportOwnedBy(row, uid, email));
  return {
    threads: rows.filter((row) => !supportHiddenForOwner(row)).map(supportShape),
    rides: [],
    hasMore:
      (support.data?.length || 0) === 50 ||
      (owned.data?.length || 0) === 50,
  };
}
async function notifyOwner(admin, thread) {
  if (!thread.userId) return;
  const driver = thread.messages.some((message) => message.from === "driver");
  const { pushUsers } = await import("./vtc-push.server");
  await pushUsers(admin, [thread.userId], {
    notification: { title: "Un responsable StrasDrive vous a répondu", body: "Votre réponse est dans vos messages." },
    data: { type: "support_reply", path: driver ? "/driver/inbox" : "/inbox" },
  }).catch((e) => console.error("Réponse, notification :", e?.message || e));
}
export async function sendSupportMessage(admin, { uid, email, name, role, body }) {
  if (!["driver", "rider", "admin"].includes(role)) throw new Error("Accès refusé");
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > 4000)
    throw new Error("Le message doit contenir entre 1 et 4 000 caractères");
  rejectInappropriateMessage(text);
  const closing = role === "admin" && body.closing === true;
  if (!body.id) {
    if (typeof body.subject === "string") rejectInappropriateMessage(body.subject.slice(0, 160));
    if (!["driver", "rider"].includes(role) || !email)
      throw new Error("Compte et adresse e-mail requis");
    await moderateMessageText(text);
    const thread = newSupportThread(uid, body.subject, text, new Date().toISOString(), role);
    const row = required(
      await admin
        .from("contact_messages")
        .insert({
          name: name || (role === "driver" ? "Chauffeur" : "Utilisateur"),
          email: email.toLowerCase(),
          topic: "driver_conversation",
          message: JSON.stringify(thread),
        })
        .select("*")
        .single(),
    );
    return { thread: supportShape(row) };
  }
  if (!/^[0-9a-f-]{36}$/i.test(body.id)) throw new Error("Conversation invalide");
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = required(
      await admin.from("contact_messages").select("*").eq("id", body.id).single(),
    );
    if (role !== "admin" && !supportOwnedBy(row, uid, email))
      throw new Error("Conversation inaccessible");
    const thread = parseSupportThread(row);
    if (thread.messages.length >= 500)
      throw new Error("Cette conversation est pleine. Ouvrez une nouvelle demande.");
    if (attempt === 0) await moderateMessageText(text);
    if (role === "admin") {
      // Vous répondez : le bot se tait jusqu’à la clôture, puis il reprend les nouvelles demandes.
      thread.escalated = closing ? undefined : thread.escalated || { at: new Date().toISOString(), reason: "repris par un responsable" };
      if (closing) thread.botFrom = thread.messages.length + 1;
    } else if (row.status === "resolved") {
      // Dossier clos rouvert par la personne : nouvelle demande, le bot répond d’abord.
      thread.escalated = undefined;
      thread.botFrom = thread.messages.length;
    }
    thread.messages.push({
      id: crypto.randomUUID(),
      from: role === "admin" ? "admin" : role,
      text,
      createdAt: new Date().toISOString(),
    });
    const updated = required(
      await admin
        .from("contact_messages")
        .update({
          topic: topicOf(row),
          message: JSON.stringify(thread),
          // Réponse de clôture (« corrigé », « c’est normal ») : la personne est prévenue et le dossier est rangé.
          status: closing ? "resolved" : "open",
          resolved_at: closing ? new Date().toISOString() : null,
        })
        .eq("id", row.id)
        .eq("message", row.message)
        .select("*"),
    );
    if (updated.length) {
      if (role === "admin") await notifyOwner(admin, thread);
      return { thread: supportShape(updated[0]), notified: role === "admin" ? Boolean(thread.userId) : undefined };
    }
  }
  throw new Error("Un autre message vient d’arriver. Réessayez l’envoi.");
}
/** Authenticated support for both clients and drivers, with ownership rechecked after lookup. */
export async function personalSupportRequests(admin, uid, email, page = 0) {
  if (!Number.isSafeInteger(page) || page < 0 || page > 100000) throw new Error("Page invalide");
  const start = page * 25;
  const escapedEmail = String(email || "").replace(/[\\%_]/g, "\\$&");
  const fields = "id,name,email,topic,message,status,created_at,resolved_at";
  const [byEmail, byUser] = await Promise.all([
    email
      ? admin
          .from("contact_messages")
          .select(fields)
          .ilike("email", escapedEmail)
          .order("created_at", { ascending: false })
          .range(start, start + 24)
      : { data: [], error: null },
    admin
      .from("contact_messages")
      .select(fields)
      .in("topic", THREADS)
      .like("message", '%"userId":"' + uid + '"%')
      .order("created_at", { ascending: false })
      .range(start, start + 24),
  ]);
  const rows = [
    ...new Map([...required(byEmail), ...required(byUser)].map((row) => [row.id, row])).values(),
  ].filter((row) => supportOwnedBy(row, uid, email));
  return {
    requests: rows
      .filter((row) => !supportHiddenForOwner(row))
      .map(supportShape)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    hasMore: byEmail.data.length === 25 || byUser.data.length === 25,
  };
}

export async function hideDriverSupportThread(admin, { uid, email, id, expectedUpdatedAt }) {
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) throw new Error('Conversation invalide');
  for (let attempt=0;attempt<3;attempt++) {
    const row=required(await admin.from('contact_messages').select('*').eq('id',id).single());
    if(!row || !supportOwnedBy(row,uid,email))throw new Error('Conversation inaccessible');
    if(expectedUpdatedAt && supportShape(row).updatedAt !== expectedUpdatedAt)
      throw new Error('Un nouveau message est arrivé. Relisez la conversation avant de la supprimer.');
    const thread=parseSupportThread(row);
    if(!thread.messages.length)throw new Error('Conversation vide');
    const value={...thread,userId:thread.userId || uid,hiddenThroughMessageId:thread.messages.at(-1).id};
    const result=required(await admin.from('contact_messages').update({topic:topicOf(row),message:JSON.stringify(value)}).eq('id',id).eq('message',row.message).select('id'));
    if(result.length)return {ok:true};
  }
  throw new Error('La conversation a changé. Réessayez.');
}

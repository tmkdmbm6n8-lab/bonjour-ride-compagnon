import { cleanText } from "./app-errors.server";
import { notifyAdmins } from "./admin-notify.server";
import { assistantChoice } from "./assistant-consent.server";
import { driverFeedbackLabel } from "./driver-feedback";
import { parseSupportThread, supportShape } from "./vtc-support";
import { BOT_INTRO, HANDOFF, MAX_BOT_REPLIES, PRIORITY_ANSWER, asksHuman, asksPriority, botInstructions, currentMessages, humanHandles, isDanger, isSensitiveSubject, parseBotAnswer } from "./support-bot";

const CLAUDE = "https://api.anthropic.com/v1/messages";
const MODEL = "claude-haiku-5-5";
const MAX_THREADS_PER_DAY = 10;
const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const frenchDate = (at) => new Date(at).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });
const euros = (value) => `${Number(value || 0).toFixed(2).replace(".", ",")} €`;

async function askClaude(system, messages) {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  // Deux essais, 20 secondes au plus : l’app attend la réponse 25 secondes.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(CLAUDE, {
        method: "POST", signal: AbortSignal.timeout(attempt ? 7000 : 13000),
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 4000, system, messages }),
      });
      if (!response.ok) {
        console.error("Assistant automatique :", response.status);
        // Clé refusée, crédit épuisé ou demande invalide : un second essai n’y changerait rien.
        if (response.status < 500 && response.status !== 429) return null;
        continue;
      }
      const text = ((await response.json())?.content || []).filter((part) => part.type === "text").map((part) => part.text).join("");
      const answer = parseBotAnswer(text);
      if (answer) return answer;
    } catch (error) { console.error("Assistant automatique :", error?.message || error); }
  }
  return null;
}

const STATUS = { completed: "terminée", cancelled: "annulée", no_drivers: "aucun chauffeur trouvé", accepted: "chauffeur en route", arrived: "chauffeur arrivé", in_progress: "en cours", searching: "recherche en cours" };
/** Dernières courses de la personne, sans nom, adresse ni identifiant. */
async function recentRides(admin, uid, role) {
  const rows = required(await admin.from("rides").select("id,status,created_at,completed_at,fare,payment,route,cancellation_v2")
    .eq(role === "driver" ? "driver_id" : "rider_id", uid).eq("is_test", false).order("created_at", { ascending: false }).limit(5));
  return rows.map((ride) => {
    const fee = Number(ride.fare?.cancellationFee || 0), actor = ride.cancellation_v2?.actor;
    return [
      `${frenchDate(ride.created_at)} : ${STATUS[ride.status] || ride.status}`,
      ride.status === "cancelled" && actor ? `annulée par ${actor === "driver" ? "le chauffeur" : actor === "rider" ? "le client" : "StrasDrive"}` : "",
      `prix ${euros(ride.fare?.total)}`,
      ride.payment?.method === "cash" ? "espèces" : "carte",
      fee > 0 ? `frais d’annulation ${euros(fee)}` : "",
      ride.route?.distanceMeters ? `${(ride.route.distanceMeters / 1000).toFixed(1).replace(".", ",")} km` : "",
    ].filter(Boolean).join(", ");
  }).join("\n");
}

function conversation(thread, rides, topic) {
  const kind = driverFeedbackLabel(topic) ? `Type : ${topic === "driver_feedback_idea" ? "idée pour améliorer l’app (remercie, et transmets-la)" : "signalement d’un problème dans l’app"}\n` : "";
  const context = `${kind}Objet : ${cleanText(thread.subject, 200)}\nCourses récentes :\n${rides || "aucune"}`;
  return [{ role: "user", content: context }, ...currentMessages(thread).slice(-14).map((m) => ({
    role: m.from === "admin" ? "assistant" : "user", content: cleanText(m.text.replace(/^(Départ|Arrivée prévue|Course) : .*\n?/gm, ""), 3000),
  }))];
}

/** E-mail et notification aux administrateurs, avec le résumé et l’avis du bot. */
function tellAdmins(admin, { row, thread, message, summary, advice, reason }) {
  const feedback = driverFeedbackLabel(row.topic);
  const path = feedback ? `/admin/driver-feedback?kind=${row.topic === "driver_feedback_report" ? "report" : "idea"}` : "/admin/support";
  return notifyAdmins(admin, {
    type: "support_escalated", path,
    title: thread.disputeRideId ? "Litige à traiter" : "Message à traiter",
    body: `${row.name || "Utilisateur"} : ${thread.subject}`.slice(0, 160),
    text: [
      `${row.name || "Utilisateur"} — ${thread.subject}`,
      `Pourquoi vous : ${reason}`,
      summary && `Résumé : ${summary}`,
      advice && `Avis du bot : ${advice}`,
      `Dernier message :\n${message.text}`,
      "Votre réponse se fait dans l’administration ; la personne est prévenue.",
    ].filter(Boolean).join("\n\n"),
    view: {
      intro: `${row.name || "Un utilisateur"} a besoin de vous.`, rows: [["Sujet", thread.subject]],
      blocks: [{ label: "Pourquoi vous", text: reason }, { label: "Résumé", text: summary }, { label: "Avis du bot", text: advice }, { label: "Dernier message", text: message.text }],
      button: { label: "Répondre", url: path }, note: "La personne est prévenue de votre réponse.",
    },
    key: `support-${row.id}-${message.id}`,
  }).catch((error) => console.error("Assistance, administration :", error?.message || error));
}

/**
 * Répond au dernier message d’un dossier d’assistance, ou le transmet à un responsable.
 * Ne fait jamais échouer l’envoi : le message de la personne est déjà enregistré. Renvoie la ligne à jour.
 */
export async function answerSupport(admin, id, { uid, role, push = false }) {
  try {
    const row = required(await admin.from("contact_messages").select("*").eq("id", id).single());
    const thread = parseSupportThread(row), message = thread.messages.at(-1);
    if (!message || message.from === "admin") return row;
    if (humanHandles(thread)) {
      await tellAdmins(admin, { row, thread, message, reason: "nouveau message dans un dossier que vous suivez" });
      return row;
    }
    const mine = currentMessages(thread), first = !mine.some((m) => m.bot);
    let reason = "", answer = null;
    if (isDanger(message.text)) reason = "sujet grave";
    else if (asksHuman(message.text)) reason = "la personne demande un humain";
    else if (isSensitiveSubject(thread.subject)) reason = "avertissement ou suspension";
    else if (mine.filter((m) => m.bot).length >= MAX_BOT_REPLIES) reason = "le bot n’a pas réglé le problème";
    else if (first) {
      const recent = await admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("email", row.email).gte("created_at", new Date(Date.now() - 86400000).toISOString());
      if ((recent.count || 0) > MAX_THREADS_PER_DAY) reason = "beaucoup de demandes en une journée";
    }
    // Sans l’accord de la personne, rien ne part chez Anthropic : un responsable répond.
    if (!reason && (await assistantChoice(admin, uid).catch(() => null)) !== "yes") reason = "la personne n’a pas choisi l’assistant automatique";
    // Une seule fois par conversation : si la personne insiste ou cite une course, le bot lit sa demande.
    if (!reason && asksPriority(message.text) && !mine.some((m) => m.bot && m.text.includes(PRIORITY_ANSWER)))
      answer = { reply: PRIORITY_ANSWER, escalate: false, solved: false };
    else if (!reason) {
      const today = new Date().toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric" });
      const rides = await recentRides(admin, uid, role).catch(() => "");
      answer = await askClaude(botInstructions({ role, dispute: Boolean(thread.disputeRideId), today }), conversation(thread, rides, row.topic));
      if (!answer) reason = "le bot n’a pas pu répondre";
      else if (answer.escalate) reason = "décision ou action humaine nécessaire";
    }
    const danger = reason === "sujet grave" ? "En cas de danger, appelez le 17, le 15 ou le 112." : "";
    const text = [first && BOT_INTRO, answer?.reply || "Votre message est bien reçu.", danger, reason && HANDOFF].filter(Boolean).join("\n\n");
    const now = new Date().toISOString();
    const next = { ...thread, messages: [...thread.messages, { id: crypto.randomUUID(), from: "admin", bot: true, text, createdAt: now }] };
    // Une première demande attend peut-être déjà le responsable : son résumé est gardé.
    const join = (key) => [thread.escalated?.[key], answer?.[key]].filter(Boolean).join("\n");
    if (reason) next.escalated = { at: now, reason, summary: join("summary"), advice: join("advice") };
    const solved = !reason && !thread.escalated && answer.solved;
    const saved = required(await admin.from("contact_messages").update({
      message: JSON.stringify(next), status: solved ? "resolved" : "open", resolved_at: solved ? now : null,
    }).eq("id", id).eq("message", row.message).select("*"));
    // Un autre message est arrivé pendant la réflexion : c’est lui qui recevra la réponse.
    if (!saved.length) return required(await admin.from("contact_messages").select("*").eq("id", id).single());
    const { pushUsers } = await import("./vtc-push.server");
    await Promise.all([
      reason && tellAdmins(admin, { row, thread, message, summary: answer?.summary, advice: answer?.advice, reason }),
      push && pushUsers(admin, [uid], {
        notification: { title: "Réponse de l’assistant automatique", body: "Elle est dans vos messages." },
        data: { type: "support_reply", path: message.from === "driver" ? "/driver/inbox" : "/inbox" },
      }).catch((error) => console.error("Réponse, notification :", error?.message || error)),
    ]);
    return saved[0];
  } catch (error) {
    console.error("Assistant automatique :", error?.message || error);
    const { recordAnomaly } = await import("./app-errors.server");
    await recordAnomaly(`Assistant automatique : ${error?.message || error}`, "assistance");
    return null;
  }
}

/** Envoi depuis l’app ou le site : la réponse du bot revient avec le message. */
export async function withBotAnswer(admin, sent, options) {
  const row = await answerSupport(admin, sent.thread.id, options);
  return row ? { ...sent, thread: supportShape(row) } : sent;
}

/** Message sans conversation dans l’app (formulaire public, signalement d’un chauffeur) : le bot ne peut pas répondre, vous êtes prévenu. */
export async function tellAdminsDirectly(admin, { name, title, text, path = "/admin/support", key, topic }) {
  try {
    if (topic) {
      // Formulaire ouvert à tous : pas plus de 10 alertes par heure, les messages restent dans l’administration.
      const recent = await admin.from("contact_messages").select("id", { count: "exact", head: true }).eq("topic", topic).gte("created_at", new Date(Date.now() - 3600000).toISOString());
      if ((recent.count || 0) > 10) return;
    }
    await notifyAdmins(admin, { type: "support_escalated", path, title, body: String(name || "Visiteur").slice(0, 100), text, key,
      view: { intro: `Message de ${String(name || "Visiteur").slice(0, 100)}.`, blocks: [{ text }], button: { label: "Ouvrir le message", url: path } } });
  } catch (error) { console.error("Assistance, administration :", error?.message || error); }
}

import { CHAT_ACTIVE_STATUSES } from "./ride-chat";
import { appendChat } from "./ride-chat.server";
import { pushCall, pushCallEnd } from "./vtc-push.server";

/** Appel vocal entre les deux participants d’une course (WebRTC). Le son ne passe pas par notre serveur et n’est pas enregistré. */
const TABLE = "ride_calls";
const RING_MS = 40_000;
const NOT_READY = "Les appels ne sont pas encore activés.";
const description = (value) => {
  if (typeof value !== "string" || !value.startsWith("v=0") || value.length > 30_000) throw new Error("Appel invalide");
  return value;
};

/** STUN seul par défaut ; relais Cloudflare si ses deux secrets existent (réseaux mobiles qui bloquent l’appel direct). */
async function iceServers() {
  const id = process.env.CLOUDFLARE_TURN_KEY_ID, token = process.env.CLOUDFLARE_TURN_API_TOKEN;
  if (id && token) {
    try {
      const response = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
        method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 7200 }), signal: AbortSignal.timeout(4000),
      });
      const servers = response.ok ? (await response.json())?.iceServers : null;
      if (servers) return [servers].flat();
      console.error("Relais d’appel indisponible :", response.status);
    } catch (e) { console.error("Relais d’appel indisponible :", e?.name); }
  }
  return [{ urls: "stun:stun.cloudflare.com:3478" }];
}

async function close(admin, call, status) {
  // Les descriptions réseau (adresses IP) sont effacées dès la fin de l’appel.
  const { error } = await admin.from(TABLE).update({ status, offer: null, answer: null, ended_at: new Date().toISOString() }).eq("id", call.id).in("status", ["ringing", "active"]);
  if (error) throw new Error("Appel indisponible, réessayez");
}

export async function rideCall(admin, ride, uid, body) {
  if (![ride.rider_id, ride.driver_id].includes(uid)) throw new Error("Accès refusé");
  const open = CHAT_ACTIVE_STATUSES.includes(ride.status) && Boolean(ride.driver_id);

  if (body.action === "start") {
    if (!open) throw new Error("Vous pouvez appeler seulement pendant la course.");
    // L’appel sonne tout de suite ; l’appelant envoie sa description réseau juste après (action « offer »).
    const offer = body.offer ? description(body.offer) : null, other = ride.rider_id === uid ? ride.driver_id : ride.rider_id;
    const { data: old, error: failure } = await admin.from(TABLE).select("id,status,created_at").eq("ride_id", ride.id).in("status", ["ringing", "active"]);
    if (failure) { console.error("Appels :", failure.message); throw new Error(NOT_READY); }
    for (const call of old) {
      const age = Date.now() - Date.parse(call.created_at);
      if (age > (call.status === "ringing" ? RING_MS : 2 * 3600_000)) await close(admin, call, call.status === "ringing" ? "missed" : "ended");
    }
    const { data, error } = await admin.from(TABLE).insert({ ride_id: ride.id, caller_id: uid, callee_id: other, status: "ringing", offer }).select("id").single();
    if (error) throw new Error(error.code === "23505" ? "Un appel est déjà en cours." : NOT_READY);
    const from = ride.rider_id === uid ? "rider" : "driver";
    // Ce message fait sonner l’appareil déjà ouvert et garde une trace dans la discussion.
    const trace = appendChat(admin, ride.id, uid, { id: data.id, from, at: new Date().toISOString(), type: "call", text: "📞 Appel vocal" })
      .then(() => null, (e) => e);
    const ring = pushCall(admin, other, {
      callId: data.id, rideId: ride.id, seconds: RING_MS / 1000, name: from === "driver" ? "Votre chauffeur" : "Passager",
      notification: { title: from === "driver" ? "Votre chauffeur vous appelle" : "Votre passager vous appelle", body: "Touchez pour répondre." },
      path: from === "driver" ? "/dashboard" : "/driver/dashboard",
    }).catch((e) => console.error("Appel, sonnerie :", e?.message || e));
    const [failed, , servers] = await Promise.all([trace, ring, offer ? null : iceServers()]);
    if (failed) { await close(admin, data, "ended"); throw failed; }
    return { callId: data.id, ...(servers ? { iceServers: servers } : {}) };
  }
  if (body.action === "ice") {
    if (!open) throw new Error("Vous pouvez appeler seulement pendant la course.");
    return { iceServers: await iceServers() };
  }

  const { data: call, error } = await admin.from(TABLE).select("*").eq("id", String(body.callId || "")).eq("ride_id", ride.id).maybeSingle();
  if (error) throw new Error("Appel indisponible, réessayez");
  if (!call || ![call.caller_id, call.callee_id].includes(uid)) throw new Error("Appel introuvable");
  const callee = call.callee_id === uid, live = ["ringing", "active"].includes(call.status);

  if (body.action === "end") {
    if (live) await close(admin, call, call.status === "active" ? "ended" : callee ? "declined" : "missed");
    if (call.status === "ringing") await pushCallEnd(admin, call.callee_id, call.id).catch(() => {});
    return { status: "ended" };
  }
  const expired = call.status === "ringing" && Date.now() - Date.parse(call.created_at) > RING_MS;
  if (live && (!open || expired)) {
    await close(admin, call, call.status === "active" ? "ended" : "missed");
    return { status: call.status === "active" ? "ended" : "missed" };
  }
  if (body.action === "offer") {
    if (callee) throw new Error("Accès refusé");
    const { data, error: failure } = await admin.from(TABLE).update({ offer: description(body.offer) }).eq("id", call.id).eq("status", "ringing").select("id");
    if (failure) throw new Error("Appel indisponible, réessayez");
    if (!data.length) throw new Error("L’appel est terminé.");
    return { status: "ringing" };
  }
  // Réponse très rapide : la description de l’appelant arrive une à deux secondes après la sonnerie.
  for (let i = 0; body.action === "state" && body.wait === true && callee && call.status === "ringing" && !call.offer && i < 10; i++) {
    await new Promise((r) => setTimeout(r, 400));
    const { data: fresh } = await admin.from(TABLE).select("status,offer").eq("id", call.id).maybeSingle();
    if (fresh) Object.assign(call, fresh);
  }
  if (body.action === "state")
    return { status: call.status, ...(callee && call.status === "ringing" ? { offer: call.offer } : {}), ...(!callee && call.status === "active" ? { answer: call.answer } : {}) };
  if (body.action === "answer") {
    if (!callee) throw new Error("Accès refusé");
    const { data, error: failure } = await admin.from(TABLE).update({ status: "active", answer: description(body.answer), answered_at: new Date().toISOString() }).eq("id", call.id).eq("status", "ringing").select("id");
    if (failure) throw new Error("Appel indisponible, réessayez");
    if (!data.length) throw new Error("L’appel est terminé.");
    return { status: "active" };
  }
  throw new Error("Action inconnue");
}

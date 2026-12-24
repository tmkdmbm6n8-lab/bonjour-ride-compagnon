import { stableId } from "./scheduled-rides.server";
import { validProfileAvatar } from "./profile-avatar";
import { smsHash } from "./phone-verification.server";
import { isLoadTestEmail } from "./load-test";
import { getSecuritySettings, hasDisposableEmail } from "./security.server";
import { IDENTITY_TOPIC, LOCKED_NAME, LOCKED_PHOTO, PHOTO_REASONS, cleanName, identityShape, isLocked, readIdentity, sameName } from "./identity";

const INTERNAL = "internal-identity@strasdrive.invalid", EMAIL_TOPIC = "email_code";
const required = (result) => { if (result.error) throw new Error(result.error.message); return result.data; };
const rowId = (uid) => stableId("identity", uid), codeId = (uid) => stableId("email-code", uid);
const table = (admin) => admin.from("contact_messages");
const CONFLICT = "Ce dossier vient de changer. Réessayez.";

async function read(admin, uid) {
  return required(await table(admin).select("id,message,status").eq("id", rowId(uid)).eq("topic", IDENTITY_TOPIC).maybeSingle());
}
/** Écrit seulement si le dossier n’a pas changé depuis sa lecture. */
async function write(admin, uid, row, state) {
  const value = { message: JSON.stringify({ ...state, v: 1, userId: uid }), status: state.request ? "open" : "resolved", resolved_at: state.request ? null : new Date().toISOString() };
  if (row) {
    if (!required(await table(admin).update(value).eq("id", row.id).eq("message", row.message).select("id")).length) throw new Error(CONFLICT);
  } else {
    const { error } = await table(admin).insert({ id: rowId(uid), name: `Identité ${uid}`, email: INTERNAL, topic: IDENTITY_TOPIC, ...value });
    if (error) throw new Error(error.code === "23505" ? CONFLICT : error.message);
  }
}
async function tell(admin, uid, title, body) {
  const { pushUsers } = await import("./vtc-push.server");
  await pushUsers(admin, [uid], { notification: { title, body }, data: { type: "identity", path: "/profile" } }).catch(() => {});
}

/** À appeler avant d’enregistrer un nom : refuse si le compte est validé. */
export async function assertNameFree(admin, uid, current, next) {
  const row = await read(admin, uid), state = readIdentity(row);
  if (isLocked(state)) { if (!sameName(current, next)) throw new Error(LOCKED_NAME); }
  else if (state.refused && !sameName(current, next)) await write(admin, uid, row, { ...state, refused: null });
}

/** Photo : enregistrée tout de suite avant la validation ; après, elle devient une demande pour l’administration. */
export async function changePhoto(admin, { uid, name, avatar, reason }) {
  if (!validProfileAvatar(avatar)) throw new Error("Photo invalide. Choisissez une image JPEG, PNG ou WebP.");
  const row = await read(admin, uid), state = readIdentity(row);
  if (!isLocked(state)) {
    required(await admin.from("profiles").update({ avatar }).eq("id", uid));
    if (state.refused) await write(admin, uid, row, { ...state, refused: null });
    return { avatar };
  }
  if (!PHOTO_REASONS.includes(reason)) throw new Error(LOCKED_PHOTO);
  if (state.request) throw new Error("Votre demande est déjà en cours de vérification.");
  const at = new Date().toISOString();
  await write(admin, uid, row, { ...state, refused: null, request: { at, reason, avatar } });
  const { notifyAdmins } = await import("./admin-notify.server");
  await notifyAdmins(admin, { type: "identity_photo", path: "/admin/identities", title: "Changement de photo à vérifier", body: name || "Un utilisateur", text: `${name || "Un utilisateur"} demande à changer sa photo.\nRaison : ${reason}`,
    view: { title: "Nouvelle photo à vérifier", intro: `${name || "Un utilisateur"} demande à changer sa photo de profil.`, blocks: [{ label: "Raison", text: reason }], button: { label: "Comparer les photos", url: "/admin/identities" }, note: "L’ancienne photo reste affichée en attendant." }, key: `identity-photo-${uid}-${at}` })
    .catch((e) => console.error("Photo à vérifier :", e?.message || e));
  return { pending: true };
}

export async function myIdentity(admin, uid) {
  const [row, account, rides, profile] = await Promise.all([
    read(admin, uid),
    admin.auth.admin.getUserById(uid),
    admin.from("rides").select("id", { count: "exact", head: true }).eq("rider_id", uid).eq("status", "completed").eq("is_test", false),
    admin.from("profiles").select("phone,phone_verified_at").eq("id", uid).maybeSingle().then(required),
  ]);
  const user = account.data?.user;
  return { ...identityShape(readIdentity(row)), email: user?.email || "", emailVerified: Boolean(user?.email_confirmed_at), phoneVerified: Boolean(profile?.phone && profile.phone_verified_at), rides: rides.count || 0 };
}

export async function clearIdentity(admin, uid) {
  required(await table(admin).delete().in("id", [rowId(uid), codeId(uid)]));
}

/** Photo, vérifications et changement d’e-mail du compte connecté : mêmes règles pour le site et les apps. */
export async function accountRequest(admin, { p, method, body, uid, name }) {
  if (p === "/api/users/me/avatar" && method === "POST") return changePhoto(admin, { uid, name, avatar: body.avatar, reason: body.reason });
  if (p === "/api/users/me/identity" && method === "GET") return myIdentity(admin, uid);
  if ((p === "/api/users/me/email/send" || p === "/api/users/me/email/verify") && method === "POST") {
    const { data: account, error } = await admin.auth.admin.getUserById(uid);
    if (error || !account?.user) throw new Error("Compte indisponible, réessayez.");
    const current = account.user.email || "";
    if (p.endsWith("/verify")) return verifyEmailCode(admin, { uid, current, id: body.id, code: body.code });
    const { financialSafety } = await getSecuritySettings(admin);
    return sendEmailCode(admin, { uid, current, email: body.email, allowed: (next) => !financialSafety.enabled || !financialSafety.blockDisposableEmails || !hasDisposableEmail(next) });
  }
  throw new Error("Méthode non autorisée");
}

// — Administration —

const PAGE = 20;
export async function listIdentities(admin) {
  const requests = required(await table(admin).select("message").eq("topic", IDENTITY_TOPIC).eq("status", "open").order("created_at").limit(100)).map(readIdentity).filter((s) => s.request && s.userId);
  // Comptes avec une photo, du plus récent au plus ancien, qui n’ont pas encore de décision.
  const waiting = [];
  let more = false;
  for (let from = 0; from < 5000 && !more; from += 100) {
    const ids = required(await admin.from("profiles").select("id").neq("avatar", "").order("created_at", { ascending: false }).range(from, from + 99)).map((p) => p.id);
    if (!ids.length) break;
    const known = new Map(required(await table(admin).select("message").eq("topic", IDENTITY_TOPIC).in("id", ids.map(rowId))).map(readIdentity).map((s) => [s.userId, s]));
    waiting.push(...ids.filter((id) => !known.get(id)?.approved && !known.get(id)?.refused));
    if (waiting.length > PAGE) more = true;
    if (ids.length < 100) break;
  }
  const shown = waiting.slice(0, PAGE), all = [...new Set([...shown, ...requests.map((s) => s.userId)])];
  const [people, roles] = all.length ? await Promise.all([
    admin.from("profiles").select("id,name,avatar,created_at").in("id", all).then(required),
    admin.from("user_roles").select("user_id,role").in("user_id", all).then(required),
  ]) : [[], []];
  const byId = new Map(people.map((p) => [p.id, p])), drivers = new Set(roles.filter((r) => r.role === "driver").map((r) => r.user_id));
  const card = (id) => ({ id, name: byId.get(id).name, avatar: byId.get(id).avatar, createdAt: byId.get(id).created_at, role: drivers.has(id) ? "driver" : "rider" });
  return {
    accounts: shown.filter((id) => byId.has(id)).map(card), more,
    photos: requests.filter((s) => byId.has(s.userId)).map((s) => ({ ...card(s.userId), newAvatar: s.request.avatar, reason: s.request.reason, at: s.request.at })),
  };
}

/** Compte validé retrouvé par son nom : seul l’administrateur peut corriger le nom ou débloquer. */
export async function searchIdentities(admin, term) {
  const text = String(term || "").trim().slice(0, 60).replace(/[\\%_,()]/g, "");
  if (text.length < 2) return { found: [] };
  const people = required(await admin.from("profiles").select("id,name,avatar,created_at").ilike("name", `%${text}%`).limit(10));
  if (!people.length) return { found: [] };
  const known = new Map(required(await table(admin).select("message").eq("topic", IDENTITY_TOPIC).in("id", people.map((p) => rowId(p.id)))).map(readIdentity).map((s) => [s.userId, s]));
  return { found: people.map((p) => ({ id: p.id, name: p.name, avatar: p.avatar, createdAt: p.created_at, locked: isLocked(known.get(p.id)) })) };
}

export async function decideIdentity(admin, adminId, body) {
  const uid = String(body.id || "");
  if (!/^[0-9a-f-]{36}$/i.test(uid)) throw new Error("Compte invalide");
  const profile = required(await admin.from("profiles").select("name,avatar").eq("id", uid).maybeSingle());
  if (!profile) throw new Error("Compte introuvable");
  const row = await read(admin, uid), state = readIdentity(row), at = new Date().toISOString();
  const note = String(body.note || "").trim().slice(0, 300);
  if (body.action === "approve") {
    // L’administrateur valide ce qu’il a vu, pas une photo ou un nom changés entre-temps.
    if (!profile.avatar || profile.avatar !== body.avatar || !sameName(profile.name, body.name)) throw new Error("Le nom ou la photo a changé. Actualisez la page.");
    await write(admin, uid, row, { ...state, refused: null, request: null, approved: { at, by: adminId } });
    await tell(admin, uid, "Profil validé", "Votre nom et votre photo sont validés.");
  } else if (body.action === "refuse") {
    if (isLocked(state)) throw new Error("Ce compte est déjà validé.");
    if (note.length < 3) throw new Error("Indiquez pourquoi le profil est refusé.");
    await write(admin, uid, row, { ...state, refused: { at, kind: "profile", note } });
    await tell(admin, uid, "Profil à corriger", note);
  } else if (body.action === "accept_photo" || body.action === "refuse_photo") {
    if (!state.request || state.request.at !== body.at) throw new Error("Cette demande a déjà été traitée.");
    const accepted = body.action === "accept_photo";
    if (!accepted && note.length < 3) throw new Error("Indiquez pourquoi la photo est refusée.");
    if (accepted) required(await admin.from("profiles").update({ avatar: state.request.avatar }).eq("id", uid));
    await write(admin, uid, row, { ...state, request: null, refused: accepted ? null : { at, kind: "photo", note } });
    await tell(admin, uid, accepted ? "Nouvelle photo acceptée" : "Nouvelle photo refusée", accepted ? "Votre nouvelle photo est en ligne." : note);
  } else if (body.action === "rename") {
    required(await admin.from("profiles").update({ name: cleanName(body.name) }).eq("id", uid));
    await tell(admin, uid, "Nom corrigé", "Votre nom a été corrigé par l’assistance.");
  } else if (body.action === "unlock") {
    await write(admin, uid, row, { ...state, approved: null, request: null, refused: { at, kind: "profile", note: "Votre profil est de nouveau modifiable. Corrigez votre nom ou votre photo." } });
    await tell(admin, uid, "Profil modifiable", "Vous pouvez corriger votre nom ou votre photo.");
  } else throw new Error("Action inconnue");
  return { ok: true };
}

// — Changement d’adresse e-mail : code à 6 chiffres envoyé à la nouvelle adresse —

const CODE_MS = 10 * 60000, HOUR = 3600000;
const readCode = async (admin, uid) => {
  const row = required(await table(admin).select("id,message").eq("id", codeId(uid)).eq("topic", EMAIL_TOPIC).maybeSingle());
  return [row, readIdentity(row)];
};
async function saveCode(admin, uid, row, value) {
  const message = JSON.stringify(value);
  if (row) return required(await table(admin).update({ message }).eq("id", row.id).eq("message", row.message).select("id")).length === 1;
  const { error } = await table(admin).insert({ id: codeId(uid), name: "Code e-mail", email: INTERNAL, topic: EMAIL_TOPIC, status: "resolved", resolved_at: new Date().toISOString(), message });
  if (error && error.code !== "23505") throw new Error("La vérification est momentanément indisponible.");
  return !error;
}

export async function sendEmailCode(admin, { uid, current, email, allowed }) {
  const next = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next) || next.length > 254 || next.endsWith(".invalid")) throw new Error("Indiquez une adresse e-mail valide.");
  if (next === String(current || "").toLowerCase()) throw new Error("C’est déjà votre adresse e-mail.");
  // Les comptes de test sont reconnus à leur adresse : personne ne peut y entrer ni en sortir.
  if (isLoadTestEmail(next) || isLoadTestEmail(current) || !allowed(next)) throw new Error("Cette adresse e-mail n’est pas acceptée.");
  const now = Date.now(), [row, old] = await readCode(admin, uid);
  if (old.sentAt && now - old.sentAt < 60000) throw new Error("Patientez une minute avant de demander un nouveau code.");
  const recent = old.hour && now - old.hour < HOUR ? { hour: old.hour, sends: old.sends } : { hour: now, sends: 0 };
  if (recent.sends >= 5) throw new Error("Trop de codes demandés. Réessayez dans une heure.");
  let random;
  do { random = crypto.getRandomValues(new Uint32Array(1))[0]; } while (random >= 4294000000);
  const code = String(random % 1000000).padStart(6, "0"), id = crypto.randomUUID();
  if (!(await saveCode(admin, uid, row, { v: 1, userId: uid, id, email: next, hash: await smsHash(`${id}:${code}`), attempts: 0, sentAt: now, hour: recent.hour, sends: recent.sends + 1 }))) throw new Error("Patientez une minute avant de demander un nouveau code.");
  const { sendMail } = await import("./mail.server");
  const sent = await sendMail({ to: [next], subject: `StrasDrive — code ${code}`, text: `Votre code de confirmation StrasDrive : ${code}\n\nIl est valable 10 minutes. Si vous n’avez rien demandé, ignorez ce message.`,
    view: { title: "Votre code", intro: "Saisissez-le dans StrasDrive pour confirmer votre adresse e-mail.", code: `${String(code).slice(0, 3)} ${String(code).slice(3)}`, codeNote: "Valable 10 minutes", note: "Vous n’avez rien demandé ? Ignorez ce message." }, key: `email-code-${id}` }).catch(() => false);
  if (!sent) throw new Error("L’e-mail n’a pas pu être envoyé. Réessayez dans une minute.");
  return { id, email: next, expiresIn: 600, retryAfter: 60 };
}

export async function verifyEmailCode(admin, { uid, current, id, code }) {
  if (!/^\d{6}$/.test(String(code))) throw new Error("Saisissez les six chiffres du code reçu par e-mail.");
  const [row, state] = await readCode(admin, uid);
  if (!row || !state.hash || state.id !== id || Date.now() - state.sentAt > CODE_MS || state.attempts >= 5) throw new Error("Code expiré. Demandez un nouveau code.");
  const good = state.hash === (await smsHash(`${id}:${code}`));
  // L’essai est compté avant la réponse : plusieurs essais en même temps ne dépassent jamais la limite.
  if (!(await saveCode(admin, uid, row, good ? { ...state, hash: "" } : { ...state, attempts: state.attempts + 1 }))) throw new Error("Réessayez.");
  if (!good) throw new Error("Code incorrect.");
  const { error } = await admin.auth.admin.updateUserById(uid, { email: state.email, email_confirm: true });
  if (error) throw new Error(/already|exist|registered/i.test(error.message) ? "Cette adresse est déjà utilisée par un autre compte." : "Le changement d’adresse a échoué. Réessayez.");
  if (current) {
    // Ses anciennes conversations le suivent, et l’ancienne adresse est prévenue.
    await table(admin).update({ email: state.email }).eq("email", String(current).toLowerCase()).then((r) => r.error && console.error("Adresse des messages :", r.error.message));
    const { sendMail } = await import("./mail.server");
    await sendMail({ to: [current], subject: "StrasDrive — votre adresse e-mail a changé", text: "L’adresse e-mail de votre compte StrasDrive vient d’être changée.\n\nSi ce n’est pas vous, écrivez tout de suite à l’assistance depuis https://strasdrive.fr/contact.",
      view: { title: "Votre adresse a changé", intro: "L’adresse e-mail de votre compte StrasDrive vient d’être modifiée.", rows: [["Date", new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })]], button: { label: "Contacter l’assistance", url: "/contact" }, note: "Ce n’est pas vous ? Écrivez-nous tout de suite." }, key: `email-changed-${id}` }).catch(() => {});
  }
  return { ok: true, email: state.email };
}
